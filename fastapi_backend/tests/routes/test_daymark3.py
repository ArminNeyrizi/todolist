import pytest
from uuid import uuid4
from app.models import User
from app.users import get_jwt_strategy


async def make_user(db,email):
    user=User(id=uuid4(),email=email,hashed_password="unused",is_active=True,is_superuser=False,is_verified=True)
    db.add(user)
    await db.commit()
    return user,{"Authorization":"Bearer "+await get_jwt_strategy().write_token(user)}


@pytest.mark.asyncio(loop_scope="function")
async def test_team_permissions_invite_and_collaboration(test_client,authenticated_user,db_session):
    owner=authenticated_user["headers"]
    u,member=await make_user(db_session,"member@example.com")
    v,viewer=await make_user(db_session,"viewer@example.com")
    other,outsider=await make_user(db_session,"outsider@example.com")
    team=(await test_client.post("/teams",json={"name":"Studio"},headers=owner)).json()
    path="/teams/"+team["id"]
    assert team["role"]=="owner"
    assert (await test_client.get(path,headers=outsider)).status_code==404
    assert (await test_client.get(path)).status_code==401
    for user,headers,role in [(u,member,"member"),(v,viewer,"viewer")]:
        inv=await test_client.post(path+"/invites",json={"email":user.email,"role":role},headers=owner)
        assert inv.status_code==201
        token=inv.json()["token"]
        assert (await test_client.post("/teams/join",json={"token":token},headers=outsider)).status_code==404
        assert (await test_client.post("/teams/join",json={"token":token},headers=headers)).status_code==200
        assert (await test_client.post("/teams/join",json={"token":token},headers=headers)).status_code==404
    assert len((await test_client.get(path,headers=member)).json()["members"])==3
    assert (await test_client.post(path+"/groups",json={"name":"QA","members":[str(u.id)]},headers=member)).status_code==403
    group=(await test_client.post(path+"/groups",json={"name":"QA","members":[str(u.id)]},headers=owner)).json()
    assert group["members"]==[str(u.id)]
    project=(await test_client.post(path+"/projects",json={"name":"Release","group_id":group["id"]},headers=owner)).json()
    assert (await test_client.post(path+"/tasks",json={"title":"Not allowed"},headers=viewer)).status_code==403
    assert (await test_client.post(path+"/tasks",json={"title":"Wrong member","assignees":[str(other.id)]},headers=member)).status_code==422
    task_data={"title":"Ship release","project_id":project["id"],"assignees":[str(u.id),str(v.id)],"estimate":45,"checklist":[{"id":"a","title":"Test","done":False}]}
    r=await test_client.post(path+"/tasks",json=task_data,headers=member)
    assert r.status_code==201
    task=r.json()
    update={**task_data,"version":task["version"],"status":"done"}
    r=await test_client.put(path+"/tasks/"+task["id"],json=update,headers=owner)
    assert r.status_code==200 and r.json()["version"]==2 and r.json()["completed_at"]
    assert (await test_client.put(path+"/tasks/"+task["id"],json=update,headers=member)).status_code==409
    c=path+"/tasks/"+task["id"]+"/comments"
    assert (await test_client.post(c,json={"body":"Looks great!"},headers=member)).status_code==201
    assert (await test_client.get(c,headers=viewer)).json()[0]["body"]=="Looks great!"
    assert (await test_client.post(c,json={"body":"No"},headers=viewer)).status_code==403
    assert (await test_client.get(c,headers=outsider)).status_code==404
    assert "comment_added" in [a["action"] for a in (await test_client.get(path,headers=owner)).json()["activity"]]
    # Removal cleans group membership and assignments; owner remains safe.
    assert (await test_client.delete(path+"/members/"+str(u.id),headers=owner)).status_code==204
    assert (await test_client.get(path,headers=member)).status_code==404
    state=(await test_client.get(path,headers=owner)).json()
    assert state["groups"][0]["members"]==[]
    assert state["tasks"][0]["assignees"]==[str(v.id)]
    assert (await test_client.delete(path+"/members/"+str(authenticated_user["user"].id),headers=owner)).status_code==403
    assert (await test_client.post(path+"/archive",headers=owner)).status_code==204
    assert (await test_client.get(path,headers=owner)).status_code==404
    assert (await test_client.post(path+"/restore",headers=owner)).status_code==204
    assert (await test_client.get(path,headers=owner)).status_code==200


@pytest.mark.asyncio(loop_scope="function")
async def test_team_cross_tenant_links_and_roles(test_client,authenticated_user,db_session):
    owner=authenticated_user["headers"]
    u,other=await make_user(db_session,"other-owner@example.com")
    a=(await test_client.post("/teams",json={"name":"A"},headers=owner)).json()
    b=(await test_client.post("/teams",json={"name":"B"},headers=other)).json()
    ap,bp="/teams/"+a["id"],"/teams/"+b["id"]
    g=(await test_client.post(bp+"/groups",json={"name":"Secret"},headers=other)).json()
    p=(await test_client.post(bp+"/projects",json={"name":"Secret Project"},headers=other)).json()
    assert (await test_client.post(ap+"/projects",json={"name":"Bad","group_id":g["id"]},headers=owner)).status_code==404
    assert (await test_client.post(ap+"/tasks",json={"title":"Bad","project_id":p["id"]},headers=owner)).status_code==404
    inv=(await test_client.post(ap+"/invites",json={"email":u.email,"role":"admin"},headers=owner)).json()
    assert (await test_client.post("/teams/join",json={"token":inv["token"]},headers=other)).status_code==200
    assert (await test_client.post(ap+"/invites",json={"email":"bad@example.com","role":"admin"},headers=other)).status_code==403
    assert (await test_client.put(ap+"/members/"+str(authenticated_user["user"].id),json={"role":"member"},headers=other)).status_code==403
    assert (await test_client.post(ap+"/transfer/"+str(u.id),headers=owner)).status_code==200
    assert (await test_client.get(ap,headers=owner)).json()["team"]["role"]=="admin"
    assert (await test_client.get(ap,headers=other)).json()["team"]["role"]=="owner"


@pytest.mark.asyncio(loop_scope="function")
async def test_time_records_version_and_isolation(test_client,authenticated_user,db_session):
    owner=authenticated_user["headers"]
    _,other=await make_user(db_session,"time-other@example.com")
    ident=str(uuid4())
    data={"kind":"block","date":"2026-12-16","start":540,"duration":30,"title":"Deep work","repeat":"weekly"}
    entry=(await test_client.post("/time",json={"id":ident,"data":data},headers=owner))
    assert entry.status_code==201,entry.text
    assert entry.json()["version"]==1
    assert (await test_client.get("/time",headers=other)).json()["entries"]==[]
    assert (await test_client.put("/time/"+ident,json={"version":1,"data":data},headers=other)).status_code==404
    assert (await test_client.post("/time",json={"id":str(uuid4()),"data":{**data,"start":1430,"duration":30}},headers=owner)).status_code==422
    updated=await test_client.put("/time/"+ident,json={"version":1,"data":{**data,"completed":["2026-12-16"]}},headers=owner)
    assert updated.status_code==200 and updated.json()["version"]==2
    assert (await test_client.put("/time/"+ident,json={"version":1,"data":data},headers=owner)).status_code==409
    assert (await test_client.post("/time",json={"id":str(uuid4()),"data":{"kind":"settings","workStart":1000,"workEnd":300}},headers=owner)).status_code==422
    assert (await test_client.post("/time",json={"id":str(uuid4()),"data":{"kind":"settings","focusGoal":180}},headers=owner)).status_code==201
    assert (await test_client.post("/time",json={"id":str(uuid4()),"data":{"kind":"settings"}},headers=owner)).status_code==409
    assert (await test_client.delete("/time/"+ident,headers=other)).status_code==404
    assert (await test_client.delete("/time/"+ident,headers=owner)).status_code==204
