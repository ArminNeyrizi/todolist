"""GitHub OAuth authorization-code login with PKCE and explicit account linking."""
import base64
import hashlib
import secrets
from datetime import timedelta
from typing import Annotated, Literal
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi_users.password import PasswordHelper
from pydantic import BaseModel, ConfigDict, EmailStr, StringConstraints, TypeAdapter, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.models import User
from app.routes.github import request as github_request
from app.routes.integrations import Actor, Db, digest, encryption, issue, lookup, provider_link
from app.team_models import IntegrationRecord, now
from app.users import fastapi_users, get_jwt_strategy

router = APIRouter(prefix="/auth/github", tags=["github auth"])
OptionalActor = Annotated[User | None, Depends(fastapi_users.current_user(active=True, optional=True))]
State = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
ScopeMode = Literal["identity", "repositories"]


class Start(BaseModel):
    model_config = ConfigDict(extra="forbid")
    access: ScopeMode = "repositories"


class StartResponse(BaseModel):
    url: str
    state: str


class Exchange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: State
    code: Annotated[str, StringConstraints(min_length=1, max_length=512)]


class LoginResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    linked: bool
    repositories: bool


def configured():
    return bool(settings.GITHUB_CLIENT_ID and settings.GITHUB_CLIENT_SECRET)


def callback_url():
    return settings.FRONTEND_URL.rstrip("/") + "/api/auth/github/callback"


def ensure_configured():
    if not configured():
        raise HTTPException(503, "GitHub OAuth has not been configured")


@router.get("/status")
async def auth_status():
    return {"configured": configured()}


async def begin(data: Start, db, user=None):
    ensure_configured()
    # Remove expired grants, and bound pending authenticated grants per account.
    await db.execute(delete(IntegrationRecord).where(
        IntegrationRecord.kind == "github_state", IntegrationRecord.expires_at < now()))
    if user is not None:
        await db.execute(delete(IntegrationRecord).where(
            IntegrationRecord.kind == "github_state", IntegrationRecord.user_id == user.id))
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = await issue(db, "github_state", {"verifier": verifier, "access": data.access,
                    "mode": "link" if user is not None else "login"},
                    user.id if user is not None else None, timedelta(minutes=10))
    await db.commit()
    scope = "read:user user:email" + (" repo" if data.access == "repositories" else "")
    return {"state": state, "url": "https://github.com/login/oauth/authorize?" + urlencode({
        "client_id": settings.GITHUB_CLIENT_ID, "redirect_uri": callback_url(), "scope": scope,
        "state": state, "code_challenge": challenge, "code_challenge_method": "S256",
        "prompt": "select_account",
    })}


@router.post("/start", response_model=StartResponse)
async def login_start(data: Start, db: Db):
    return await begin(data, db)


@router.post("/link", response_model=StartResponse)
async def link_start(data: Start, db: Db, user: Actor):
    return await begin(data, db, user)


async def exchange_code(code, verifier):
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            response = await client.post("https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={"client_id": settings.GITHUB_CLIENT_ID, "client_secret": settings.GITHUB_CLIENT_SECRET,
                      "code": code, "redirect_uri": callback_url(), "code_verifier": verifier})
        result = response.json()
        if response.status_code != 200 or not isinstance(result.get("access_token"), str):
            raise HTTPException(400, "GitHub authorization was not completed")
        return result
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "GitHub authorization unavailable") from None


async def verified_email(token):
    rows, _ = await github_request(token, "GET", "/user/emails", params={"per_page": 100})
    verified = [r for r in rows if r.get("verified") and r.get("email")]
    chosen = next((r for r in verified if r.get("primary")), verified[0] if verified else None)
    if not chosen:
        raise HTTPException(422, "A verified GitHub email is required")
    try:
        return TypeAdapter(EmailStr).validate_python(chosen["email"]).lower()
    except ValidationError:
        raise HTTPException(422, "A valid verified GitHub email is required") from None


@router.post("/exchange", response_model=LoginResponse)
async def exchange(data: Exchange, db: Db, actor: OptionalActor):
    ensure_configured()
    state = await lookup(db, data.state, "github_state", True)
    mode = state.data["mode"]
    if mode == "link" and (actor is None or actor.id != state.user_id):
        raise HTTPException(403, "Sign in to the original Daymark account before linking")
    # Consume state before talking to GitHub; replay and parallel callback attempts fail.
    verifier, requested_access = state.data["verifier"], state.data["access"]
    await db.delete(state)
    await db.commit()
    tokens = await exchange_code(data.code, verifier)
    token = tokens["access_token"]
    profile, _ = await github_request(token, "GET", "/user")
    if not isinstance(profile.get("id"), int) or not isinstance(profile.get("login"), str):
        raise HTTPException(502, "GitHub identity unavailable")
    identity_id = digest("github-identity:" + str(profile["id"]))
    identity = await db.get(IntegrationRecord, identity_id)
    if mode == "link":
        user = actor
        if identity and identity.user_id != user.id:
            raise HTTPException(409, "This GitHub account is already linked to another Daymark account")
    elif identity:
        user = await db.get(User, identity.user_id)
        if not user or not user.is_active:
            raise HTTPException(403, "Daymark account unavailable")
    else:
        email = await verified_email(token)
        if await db.scalar(select(User.id).where(func.lower(User.email) == email)):
            raise HTTPException(409, "Email already registered. Sign in with email, then link GitHub in GitHub Issues.")
        user = User(email=email, hashed_password=PasswordHelper().hash(secrets.token_urlsafe(64)),
                    is_active=True, is_superuser=False, is_verified=True)
        db.add(user)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, "Account already exists; sign in and link GitHub") from None
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    # One GitHub login identity per Daymark account; never silently replace it.
    other_identity = await db.scalar(select(IntegrationRecord).where(
        IntegrationRecord.user_id == user.id, IntegrationRecord.kind == "github_identity"))
    if other_identity and other_identity.id != identity_id:
        raise HTTPException(409, "A different GitHub login is already linked to this account")
    if identity is None:
        db.add(IntegrationRecord(id=identity_id, kind="github_identity", user_id=user.id,
                                 data={"github_user_id": profile["id"], "login": profile["login"]}))
    else:
        identity.data = {"github_user_id": profile["id"], "login": profile["login"]}
    scopes = {s.strip() for s in tokens.get("scope", "").replace(" ", ",").split(",") if s.strip()}
    repositories = requested_access == "repositories" and "repo" in scopes
    # A sign-in-only consent does not replace an existing repo integration.
    if repositories:
        link = await provider_link(db, user, "github")
        payload = {"provider": "github", "token": encryption().encrypt(token.encode()).decode(),
                   "login": profile["login"], "method": "oauth", "scopes": sorted(scopes)}
        if isinstance(tokens.get("expires_in"), int):
            payload["expires_at"] = (now()+timedelta(seconds=tokens["expires_in"])).isoformat()
        if link:
            link.data = payload
        else:
            db.add(IntegrationRecord(id=digest("github:"+str(user.id)), kind="provider",
                                     user_id=user.id, data=payload))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "GitHub account already linked; sign in again") from None
    return {"access_token": await get_jwt_strategy().write_token(user), "linked": mode == "link",
            "repositories": repositories}
