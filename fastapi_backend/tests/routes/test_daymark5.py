import base64
import hashlib
from urllib.parse import parse_qs, urlsplit

import pytest

from tests.routes.test_daymark3 import make_user


@pytest.mark.asyncio(loop_scope="function")
async def test_scoped_mcp_rest_and_revoke(test_client, authenticated_user, db_session):
    h = authenticated_user["headers"]
    _, other = await make_user(db_session, "external@example.com")
    await test_client.post("/todos/tasks", json={"title":"Foreign"}, headers=other)
    read = (await test_client.post("/integrations/keys", json={"name":"Reader"}, headers=h)).json()
    rh = {"Authorization":"Bearer "+read["token"]}
    assert (await test_client.post("/connect/v1/tools/create_task", json={"title":"No"}, headers=rh)).status_code == 403
    assert (await test_client.post("/mcp", json={"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}})).status_code == 401
    r = await test_client.post("/mcp", json={"jsonrpc":"2.0","id":1,"method":"tools/list"}, headers=rh)
    assert {x["name"] for x in r.json()["result"]["tools"]} == {"list_tasks","list_time"}
    result = await test_client.post("/connect/v1/tools/list_tasks", json={}, headers=rh)
    assert "Foreign" not in result.text
    data = (await test_client.post("/integrations/keys", json={"name":"Agent","scopes":["read","write"]}, headers=h)).json()
    auth = {"Authorization":"Bearer "+data["token"]}
    r = await test_client.post("/connect/v1/tools/create_task", json={"title":"Agent task"}, headers=auth)
    assert r.status_code == 200, r.text
    r = await test_client.post("/connect/v1/tools/complete_task", json={"task_id": r.json()["id"]}, headers=auth)
    assert r.status_code == 200 and r.json()["completed"]
    r = await test_client.post("/connect/v1/tools/create_time_block", json={"title":"Study","date":"2026-12-16","start":540,"duration":30,"tags":["exam"],"remind":True,"alarm_minutes":0}, headers=auth)
    assert r.status_code == 200 and r.json()["data"]["tags"] == ["exam"], r.text
    assert data["token"] not in (await test_client.get("/integrations",headers=h)).text
    assert (await test_client.delete("/integrations/keys/"+data["id"],headers=other)).status_code==404
    assert (await test_client.delete("/integrations/keys/"+data["id"],headers=h)).status_code==204
    assert (await test_client.get("/connect/v1/tools",headers=auth)).status_code==401


@pytest.mark.asyncio(loop_scope="function")
async def test_oauth_pkce_consent_and_rotation(test_client,authenticated_user):
    h=authenticated_user["headers"]
    callback="https://chatgpt.com/connector_platform_oauth_redirect"
    denied=await test_client.post("/oauth/register",json={"redirect_uris":["https://evil.example/"]})
    assert denied.status_code==400
    client=(await test_client.post("/oauth/register",json={"redirect_uris":[callback]})).json()["client_id"]
    verifier="a"*43
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    r=await test_client.get("/oauth/authorize",params={"client_id":client,"redirect_uri":callback,"state":"state","code_challenge":challenge,"scope":"read write"},follow_redirects=False)
    assert r.status_code==307,r.text
    ticket=parse_qs(urlsplit(r.headers["location"]).query)["ticket"][0]
    assert (await test_client.get("/integrations/oauth/request/"+ticket,headers=h)).status_code==200
    consent=await test_client.post("/integrations/oauth/approve",headers=h,json={"ticket":ticket,"approve":True})
    assert consent.status_code==200,consent.text
    code=parse_qs(urlsplit(consent.json()["redirect"]).query)["code"][0]
    args={"grant_type":"authorization_code","client_id":client,"redirect_uri":callback,"code":code,"code_verifier":verifier}
    assert (await test_client.post("/oauth/token",data={**args,"code_verifier":"b"*43})).status_code==400
    r=await test_client.post("/oauth/token",data=args)
    assert r.status_code==200,r.text
    token=r.json()
    assert (await test_client.post("/oauth/token",data=args)).status_code==400
    args={"grant_type":"refresh_token","client_id":client,"refresh_token":token["refresh_token"]}
    r=await test_client.post("/oauth/token",data=args)
    assert r.status_code==200,r.text
    assert (await test_client.post("/oauth/token",data=args)).status_code==400
    assert (await test_client.get("/connect/v1/tools",headers={"Authorization":"Bearer "+token["access_token"]})).status_code==401
