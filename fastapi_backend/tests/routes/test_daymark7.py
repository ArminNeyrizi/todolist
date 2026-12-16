from urllib.parse import parse_qs, urlsplit

import pytest

from app.config import settings
from app.routes import github, github_auth
from tests.routes.test_daymark3 import make_user


@pytest.mark.asyncio(loop_scope="function")
async def test_standalone_tags_and_older_organizer_writes(test_client, authenticated_user, db_session):
    h = authenticated_user["headers"]
    _, other = await make_user(db_session, "tag-other@example.com")
    r = await test_client.post("/todos/tags", json={"name":"#پژوهش","color":"violet"},headers=h)
    assert r.status_code == 201, r.text
    tag = r.json()
    assert tag["name"] == "پژوهش"
    assert (await test_client.post("/todos/tags",json={"name":"پژوهش"},headers=h)).status_code == 409
    assert (await test_client.get("/todos/tags",headers=other)).json() == []
    assert (await test_client.put("/todos/organizer",json={"dailyGoal":8},headers=h)).status_code == 200
    assert (await test_client.get("/todos/workspace",headers=h)).json()["organizer"]["tag_catalog"] == [tag]
    assert (await test_client.put("/todos/tags/"+tag["id"],json={"name":"پژوهش","color":"green"},headers=h)).json()["color"] == "green"
    assert (await test_client.delete("/todos/tags/"+tag["id"],headers=other)).status_code == 404
    assert (await test_client.delete("/todos/tags/"+tag["id"],headers=h)).status_code == 204
    assert (await test_client.get("/todos/tags",headers=h)).json() == []


@pytest.mark.asyncio(loop_scope="function")
async def test_github_issue_management_and_idempotent_import(test_client, authenticated_user, db_session, monkeypatch):
    h = authenticated_user["headers"]
    _, other = await make_user(db_session,"github-other@example.com")
    token = "github_pat_" + "a"*40
    issue = {"id": 123456, "number": 7, "title":"Fix parser", "body":"Description", "state":"open",
             "labels":[{"name":"bug","color":"abcdef"}],"assignees":[{"login":"dev"}],"user":{"login":"dev"},"comments":0}
    calls = []
    async def fake_request(secret,method,path,**kwargs):
        assert secret == token
        calls.append((method,path,kwargs))
        if path == "/user":return {"id":1,"login":"dev"},False
        if path == "/user/repos": return [{"owner":{"login":"dev"},"name":"repo","private":True}],False
        if path.endswith("/issues") and method == "GET": return [issue,{**issue,"pull_request":{}}],False
        if path.endswith("/comments"):return ({"id":11,"body":"Note","user":{"login":"dev"}} if method=="POST" else []),False
        if method=="PATCH": return {**issue,**kwargs["json"]},False
        return issue,False
    monkeypatch.setattr(github,"request",fake_request)
    r = await test_client.post("/integrations/github/connect", json={"token":token},headers=h)
    assert r.status_code == 200 and token not in r.text
    assert (await test_client.get("/integrations/github/repositories",headers=other)).status_code == 409
    assert (await test_client.get("/integrations/github/repositories",headers=h)).json()["repositories"][0]["private"]
    route="/integrations/github/issues"
    query="?owner=dev&repo=repo"
    assert len((await test_client.get(route+query,headers=h)).json()["issues"]) == 1
    assert (await test_client.get(route+"?owner=../&repo=repo",headers=h)).status_code == 422
    ref={"owner":"dev","repo":"repo","number":7}
    for _ in range(2):
        r=await test_client.post("/integrations/github/import",json=ref,headers=h)
        assert r.status_code == 200,r.text
        assert r.json()["details"]["github_issue"]["number"] == 7
    ws=(await test_client.get("/todos/workspace",headers=h)).json()
    assert len(ws["tasks"]) == 1 and ws["tasks"][0]["details"]["tags"]==["github","bug"]
    r=await test_client.put(route,json={**ref,"state":"closed"},headers=h)
    assert r.status_code==200 and r.json()["state"]=="closed"
    assert (await test_client.post("/integrations/github/comments",json={**ref,"body":"Note"},headers=h)).status_code==201
    assert (await test_client.delete("/integrations/providers/github",headers=h)).status_code == 204
    assert (await test_client.get(route+query,headers=h)).status_code == 409


@pytest.mark.asyncio(loop_scope="function")
async def test_github_oauth_identity_pkce_replay_and_account_link(test_client, authenticated_user, db_session, monkeypatch):
    monkeypatch.setattr(settings,"GITHUB_CLIENT_ID","test-client")
    monkeypatch.setattr(settings,"GITHUB_CLIENT_SECRET","test-secret")
    token = "gho_fake_test_token"
    identity = {"id":324,"login":"octocat"}
    email = "new-gh@example.com"
    async def fake_exchange(code, verifier):
        assert code=="test-code" and len(verifier)>=43
        return {"access_token":token,"scope":"read:user,user:email,repo"}
    async def fake_request(secret, method, path, **kwargs):
        assert secret==token
        return (identity if path=="/user" else [{"email":email,"primary":True,"verified":True}]),False
    monkeypatch.setattr(github_auth,"exchange_code",fake_exchange)
    monkeypatch.setattr(github_auth,"github_request",fake_request)
    h=authenticated_user["headers"]
    start=(await test_client.post("/auth/github/start",json={})).json()
    params=parse_qs(urlsplit(start["url"]).query)
    assert params["scope"]==["read:user user:email repo"] and params["code_challenge_method"]==["S256"] and params["state"]==[start["state"]]
    data={"state":start["state"],"code":"test-code"}
    r=await test_client.post("/auth/github/exchange",json=data)
    assert r.status_code==200,r.text
    assert r.json()["repositories"] and token not in r.text
    gh_headers={"Authorization":"Bearer "+r.json()["access_token"]}
    me=(await test_client.get("/users/me",headers=gh_headers)).json()
    assert me["email"]==email and not me["is_superuser"]
    assert (await test_client.get("/integrations/github/account",headers=gh_headers)).json()["connected"]
    assert (await test_client.post("/auth/github/exchange",json=data)).status_code==400
    assert not (await test_client.get("/integrations/github/account",headers=h)).json()["connected"]
    # Existing identity sign-in returns the same account and prevents linking elsewhere.
    start=(await test_client.post("/auth/github/start",json={"access":"identity"})).json()
    r=await test_client.post("/auth/github/exchange",json={"state":start["state"],"code":"test-code"})
    assert r.status_code==200 and not r.json()["repositories"]
    assert (await test_client.get("/users/me",headers={"Authorization":"Bearer "+r.json()["access_token"]})).json()["id"]==me["id"]
    start=(await test_client.post("/auth/github/link",json={},headers=h)).json()
    assert (await test_client.post("/auth/github/exchange",json={"state":start["state"],"code":"test-code"})).status_code==403
    assert (await test_client.post("/auth/github/exchange",json={"state":start["state"],"code":"test-code"},headers=h)).status_code==409
    # Verified email match cannot silently take over an existing Daymark account.
    identity={"id":999,"login":"another"}
    email=authenticated_user["user"].email
    start=(await test_client.post("/auth/github/start",json={})).json()
    assert (await test_client.post("/auth/github/exchange",json={"state":start["state"],"code":"test-code"})).status_code==409
    start=(await test_client.post("/auth/github/link",json={},headers=h)).json()
    r=await test_client.post("/auth/github/exchange",json={"state":start["state"],"code":"test-code"},headers=h)
    assert r.status_code==200 and r.json()["linked"],r.text
