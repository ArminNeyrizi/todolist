"""Personal GitHub issue integration. The token never leaves the backend after linking."""
from typing import Annotated, Literal
from datetime import datetime
from app.config import settings
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints
from sqlalchemy import select

from app.models import TodoTask, User
from app.routes import todos
from app.routes.integrations import Actor, Db, digest, encryption, provider_link
from app.team_models import IntegrationRecord, now

router = APIRouter(prefix="/integrations/github", tags=["github"])
RepoPart = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$")]
IssueNumber = Annotated[int, Field(ge=1, le=2147483647)]
IssueState = Literal["open", "closed", "all"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Connect(Strict):
    token: SecretStr


class Repo(Strict):
    owner: RepoPart
    repo: RepoPart


class IssueRef(Repo):
    number: IssueNumber


class IssueCreate(Repo):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    body: str = Field(default="", max_length=20000)
    labels: list[Annotated[str, StringConstraints(min_length=1, max_length=50)]] = Field(default_factory=list, max_length=30)
    assignees: list[RepoPart] = Field(default_factory=list, max_length=10)


class IssueEdit(IssueRef):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)] | None = None
    body: str | None = Field(default=None, max_length=20000)
    state: Literal["open", "closed"] | None = None
    labels: list[Annotated[str, StringConstraints(min_length=1, max_length=50)]] | None = Field(default=None, max_length=30)
    assignees: list[RepoPart] | None = Field(default=None, max_length=10)


class Comment(IssueRef):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10000)]


class GitHubAccount(BaseModel):
    connected: bool
    login: str | None
    oauth_configured: bool
    method: str | None


class RepositoryRead(BaseModel):
    owner: str
    name: str
    private: bool
    has_issues: bool


class RepositoryPage(BaseModel):
    repositories: list[RepositoryRead]
    has_more: bool


class LabelRead(BaseModel):
    name: str
    color: str


class IssueRead(BaseModel):
    id: str
    number: int
    repository: str
    title: str
    body: str
    state: Literal["open","closed"]
    url: str
    labels: list[LabelRead]
    assignees: list[str]
    author: str
    comments: int
    updated_at: str | None


class IssuePage(BaseModel):
    issues: list[IssueRead]
    has_more: bool


class CommentRead(BaseModel):
    id: str
    body: str
    author: str
    created_at: str | None


class CommentPage(BaseModel):
    comments: list[CommentRead]
    has_more: bool


class IssueImport(IssueRef):
    project_id: UUID | None = None


def repo_path(owner, repo):
    return f"/repos/{owner}/{repo}"


async def request(token, method, path, **kwargs):
    # All callers construct fixed API paths from validated repo names and numbers.
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            response = await client.request(method, "https://api.github.com" + path, headers={
                "Authorization": "Bearer " + token,
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "Daymark",
            }, **kwargs)
        if response.status_code == 401:
            raise HTTPException(401, "GitHub token is invalid or expired; reconnect")
        if response.status_code in (403, 429):
            if response.headers.get("x-ratelimit-remaining") == "0" or response.status_code == 429:
                raise HTTPException(429, "GitHub API rate limit reached; try later")
            raise HTTPException(403, "GitHub denied access; check repository and Issues permissions")
        if response.status_code == 404:
            raise HTTPException(404, "GitHub repository or issue unavailable")
        if response.status_code in (409, 410, 422):
            raise HTTPException(response.status_code, "GitHub rejected the operation; check issue fields or repository settings")
        if not 200 <= response.status_code < 300:
            raise HTTPException(502, "GitHub request failed")
        return response.json(), "next" in response.links
    except (httpx.HTTPError, ValueError):
        # Do not log request headers, tokens, private issue bodies, or untrusted upstream errors.
        raise HTTPException(502, "GitHub service unavailable") from None


async def credentials(db, user):
    link = await provider_link(db, user, "github")
    if link is None:
        raise HTTPException(409, "Connect GitHub first")
    if link.data.get("expires_at") and datetime.fromisoformat(link.data["expires_at"]) <= now():
        raise HTTPException(401, "GitHub authorization expired; reconnect")
    try:
        token = encryption().decrypt(link.data["token"].encode()).decode()
    except Exception:
        raise HTTPException(409, "Reconnect GitHub") from None
    return token, link


def issue_read(v, owner, repo):
    if "pull_request" in v:
        raise HTTPException(422, "This item is a pull request, not an issue")
    return {"id": str(v["id"]), "number": v["number"], "repository": f"{owner}/{repo}",
            "title": v["title"], "body": v.get("body") or "", "state": v["state"],
            "url": f"https://github.com/{owner}/{repo}/issues/{v['number']}",
            "labels": [{"name": l["name"], "color": l.get("color", "")} for l in v.get("labels", [])],
            "assignees": [a["login"] for a in v.get("assignees", [])],
            "author": (v.get("user") or {}).get("login", ""), "comments": v.get("comments", 0),
            "updated_at": v.get("updated_at")}


async def fetch_issue(token, owner, repo, number):
    v, _ = await request(token, "GET", repo_path(owner, repo)+f"/issues/{number}")
    return issue_read(v, owner, repo)


@router.post("/connect")
async def connect(data: Connect, db: Db, user: Actor):
    token = data.token.get_secret_value().strip()
    # Restrict to fine-grained PATs, never accept passwords/classic broad-scope tokens.
    if not token.startswith("github_pat_") or not 30 <= len(token) <= 300 or not token.isascii() or any(c.isspace() for c in token):
        raise HTTPException(422, "Use a GitHub fine-grained personal access token")
    identity, _ = await request(token, "GET", "/user")
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    old = await provider_link(db, user, "github")
    payload = {"provider": "github", "token": encryption().encrypt(token.encode()).decode(), "login": identity["login"]}
    if old:
        old.data = payload
    else:
        db.add(IntegrationRecord(id=digest("github:"+str(user.id)), kind="provider", user_id=user.id, data=payload))
    await db.commit()
    return {"login": identity["login"]}


@router.get("/account", response_model=GitHubAccount)
async def account(db: Db, user: Actor):
    row = await provider_link(db, user, "github")
    return {"connected": bool(row), "login": row.data["login"] if row else None, "oauth_configured": bool(settings.GITHUB_CLIENT_ID and settings.GITHUB_CLIENT_SECRET), "method": row.data.get("method", "pat") if row else None}


@router.get("/repositories", response_model=RepositoryPage)
async def repositories(db: Db, user: Actor, page: int = Query(1, ge=1, le=100)):
    token, _ = await credentials(db, user)
    rows, more = await request(token, "GET", "/user/repos", params={"per_page": 50, "page": page, "sort": "updated", "affiliation": "owner,collaborator,organization_member"})
    return {"repositories": [{"owner": r["owner"]["login"], "name": r["name"], "private": r["private"], "has_issues": r.get("has_issues", True)} for r in rows], "has_more": more}


@router.get("/issues", response_model=IssuePage)
async def issues(db: Db, user: Actor, owner: RepoPart, repo: RepoPart, state: IssueState = "open", page: int = Query(1, ge=1, le=100)):
    token, _ = await credentials(db, user)
    rows, more = await request(token, "GET", repo_path(owner, repo)+"/issues", params={"state": state, "per_page": 50, "page": page, "sort": "updated", "direction":"desc"})
    return {"issues": [issue_read(r, owner, repo) for r in rows if "pull_request" not in r], "has_more": more}


@router.post("/issues", status_code=201, response_model=IssueRead)
async def create_issue(data: IssueCreate, db: Db, user: Actor):
    token, _ = await credentials(db, user)
    v, _ = await request(token, "POST", repo_path(data.owner, data.repo)+"/issues",
                         json=data.model_dump(exclude={"owner","repo"}))
    return issue_read(v, data.owner, data.repo)


@router.put("/issues", response_model=IssueRead)
async def edit_issue(data: IssueEdit, db: Db, user: Actor):
    token, _ = await credentials(db, user)
    await fetch_issue(token, data.owner, data.repo, data.number)
    payload = data.model_dump(exclude={"owner","repo","number"}, exclude_none=True)
    if not payload:
        raise HTTPException(422, "No changes supplied")
    v, _ = await request(token, "PATCH", repo_path(data.owner, data.repo)+f"/issues/{data.number}", json=payload)
    return issue_read(v, data.owner, data.repo)


def comment_read(v):
    return {"id": str(v["id"]), "body": v.get("body") or "", "author": (v.get("user") or {}).get("login",""), "created_at": v.get("created_at")}


@router.get("/comments", response_model=CommentPage)
async def comments(db: Db, user: Actor, owner: RepoPart, repo: RepoPart, number: IssueNumber,
                   page: int = Query(1, ge=1, le=100)):
    token, _ = await credentials(db, user)
    await fetch_issue(token, owner, repo, number)
    rows, more = await request(token, "GET", repo_path(owner, repo)+f"/issues/{number}/comments", params={"per_page":50,"page":page})
    return {"comments": [comment_read(v) for v in rows], "has_more": more}


@router.post("/comments", status_code=201, response_model=CommentRead)
async def create_comment(data: Comment, db: Db, user: Actor):
    token, _ = await credentials(db, user)
    await fetch_issue(token, data.owner, data.repo, data.number)
    v, _ = await request(token, "POST", repo_path(data.owner,data.repo)+f"/issues/{data.number}/comments", json={"body":data.body})
    return comment_read(v)


@router.post("/import", response_model=todos.TaskRead)
async def import_issue(data: IssueImport, db: Db, user: Actor):
    token, _ = await credentials(db, user)
    issue = await fetch_issue(token, data.owner, data.repo, data.number)
    # Serialize duplicate imports for this user; never change an existing task.
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    existing = await db.scalar(select(TodoTask).where(TodoTask.user_id == user.id,
        TodoTask.details["github_issue"]["id"].as_string() == issue["id"]).limit(1))
    if existing is not None:
        return existing
    tags = list(dict.fromkeys(["github", *[l["name"].strip().replace(",", " ").replace("،", " ").lstrip("#")[:40].strip() for l in issue["labels"] if l["name"].strip().strip("#,، ")]]))[:12]
    ref = todos.GitHubIssueRef(id=issue["id"], repository=issue["repository"], number=issue["number"], url=issue["url"])
    task = todos.TaskInput(title=issue["title"][:240], description=(issue["url"]+"\n\n"+issue["body"])[:4000],
        project_id=data.project_id, completed=issue["state"] == "closed", details=todos.TaskDetails(tags=tags, github_issue=ref))
    return await todos.create_task(task, db, user)
