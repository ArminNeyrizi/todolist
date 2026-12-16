from datetime import date
from uuid import uuid4

import pytest

from tests.routes.test_daymark3 import make_user


@pytest.mark.asyncio(loop_scope="function")
async def test_timesheet_review_and_visibility(test_client, authenticated_user, db_session):
    owner = authenticated_user["headers"]
    u, member = await make_user(db_session, "worker@example.com")
    v, viewer = await make_user(db_session, "reader@example.com")
    _, outsider = await make_user(db_session, "outside@example.com")
    team = (await test_client.post("/teams", json={"name":"Studio"}, headers=owner)).json()
    path = "/teams/"+team["id"]
    for user, auth, role in [(u,member,"member"), (v,viewer,"viewer")]:
        inv = (await test_client.post(path+"/invites",json={"email":user.email,"role":role},headers=owner)).json()
        assert (await test_client.post("/teams/join",json={"token":inv["token"]},headers=auth)).status_code==200
    task = (await test_client.post(path+"/tasks",json={"title":"Build"},headers=owner)).json()
    body = {"title":"Implementation","task_id":task["id"],"work_date":str(date.today()),"minutes":90,"billable":True}
    r=await test_client.post(path+"/work",json=body,headers=member)
    assert r.status_code==201,r.text
    log=r.json()
    endpoint=path+"/work/"+log["id"]
    assert log["seconds"]==5400
    assert (await test_client.get(path+"/work",headers=viewer)).json()["logs"]==[]
    assert (await test_client.get(path+"/work",headers=outsider)).status_code==404
    assert (await test_client.post(path+"/work",json=body,headers=viewer)).status_code==403
    assert (await test_client.put(endpoint,json={**body,"version":1},headers=owner)).status_code==403
    async def action(auth, verb, version, note=""):
        return await test_client.post(endpoint+"/action",json={"action":verb,"version":version,"note":note},headers=auth)
    assert (await action(member,"submit",1)).status_code==200
    assert (await action(member,"approve",2)).status_code==403
    assert (await action(owner,"reject",2)).status_code==422
    returned=await action(owner,"reject",2,"Please add detail")
    assert returned.json()["status"]=="rejected"
    assert (await test_client.put(endpoint,json={**body,"minutes":100,"version":3},headers=member)).status_code==200
    assert (await action(member,"submit",4)).status_code==200
    assert (await action(owner,"approve",5)).json()["status"]=="approved"
    assert (await test_client.get(path+"/work",headers=viewer)).json()["logs"][0]["seconds"]==6000
    assert (await test_client.delete(endpoint,headers=member)).status_code==403
    assert (await action(owner,"reject",5,"old")).status_code==409
    assert (await test_client.put(path+"/capacity/"+str(v.id),json={"minutes":900},headers=member)).status_code==403
    assert (await test_client.put(path+"/capacity/"+str(u.id),json={"minutes":1200},headers=member)).status_code==200
    assert (await test_client.get(path+"/work",headers=viewer)).json()["capacity"][str(u.id)]==1200


@pytest.mark.asyncio(loop_scope="function")
async def test_team_timer_and_channels(test_client, authenticated_user, db_session):
    owner=authenticated_user["headers"]
    _, outsider=await make_user(db_session,"otherteam@example.com")
    a=(await test_client.post("/teams",json={"name":"A"},headers=owner)).json()
    b=(await test_client.post("/teams",json={"name":"B"},headers=owner)).json()
    c=(await test_client.post("/teams",json={"name":"C"},headers=outsider)).json()
    ap,bp,cp=("/teams/"+x["id"] for x in [a,b,c])
    body={"title":"Timer","work_date":str(date.today()),"start_timer":True}
    r=await test_client.post(ap+"/work",json=body,headers=owner)
    assert r.status_code==201,r.text
    x=r.json()
    endpoint=ap+"/work/"+x["id"]+"/action"
    assert x["status"]=="active" and x["running_since"]
    assert (await test_client.post(bp+"/work",json=body,headers=owner)).status_code==409
    assert (await test_client.post(endpoint,json={"action":"pause","version":1},headers=owner)).json()["status"]=="paused"
    assert (await test_client.post(endpoint,json={"action":"resume","version":2},headers=owner)).json()["status"]=="active"
    assert (await test_client.post(ap+"/archive",headers=owner)).status_code==204
    assert (await test_client.post(bp+"/work",json=body,headers=owner)).status_code==201
    foreign=(await test_client.post(cp+"/projects",json={"name":"Foreign"},headers=outsider)).json()
    assert (await test_client.post(bp+"/messages",json={"body":"wrong","project_id":foreign["id"]},headers=owner)).status_code==404
    msg=(await test_client.post(bp+"/messages",json={"body":"Release update"},headers=owner)).json()
    assert (await test_client.get(bp+"/messages",headers=outsider)).status_code==404
    assert (await test_client.put(bp+"/messages/"+msg["id"],json={"pinned":True},headers=owner)).json()["pinned"]
    assert (await test_client.get(bp+"/messages",headers=owner)).json()[0]["body"]=="Release update"


@pytest.mark.asyncio(loop_scope="function")
async def test_private_time_metadata_and_workdays(test_client,authenticated_user):
    h=authenticated_user["headers"]
    log={"kind":"log","title":"Study","started":"2026-12-16T08:00:00Z","minutes":45,"category":"learning","billable":True,"energy":4,"distractions":2}
    r=await test_client.post("/time",json={"id":str(uuid4()),"data":log},headers=h)
    assert r.status_code==201,r.text
    assert r.json()["data"]["energy"]==4
    invalid=await test_client.post("/time",json={"id":str(uuid4()),"data":{"kind":"settings","workDays":[7]}},headers=h)
    assert invalid.status_code==422
    valid=await test_client.post("/time",json={"id":str(uuid4()),"data":{"kind":"settings","workDays":[0,1,2,3,6],"bufferMinutes":10,"dailyPlanLimit":360}},headers=h)
    assert valid.status_code==201,valid.text


@pytest.mark.asyncio(loop_scope="function")
async def test_dependency_validation(test_client,authenticated_user):
    h=authenticated_user["headers"]
    team=(await test_client.post("/teams",json={"name":"Dependency test"},headers=h)).json()
    path="/teams/"+team["id"]+"/tasks"
    a=(await test_client.post(path,json={"title":"First"},headers=h)).json()
    b=(await test_client.post(path,json={"title":"Second","dependencies":[a["id"]]},headers=h)).json()
    assert b["dependencies"]==[a["id"]]
    assert (await test_client.put(path+"/"+a["id"],json={"title":"First","version":1,"dependencies":[b["id"]]},headers=h)).status_code==422
    assert (await test_client.post(path,json={"title":"Invalid","dependencies":[str(uuid4())]},headers=h)).status_code==422
