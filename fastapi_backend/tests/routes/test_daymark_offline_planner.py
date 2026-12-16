from uuid import uuid4

import pytest

from app.models import User
from app.users import get_jwt_strategy


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_planner_chain_idempotent_and_preserves_task_and_log(test_client, authenticated_user):
    user, headers = authenticated_user["user"], authenticated_user["headers"]
    task = (await test_client.post("/todos/tasks", json={"title":"Synthetic task","due_date":"2027-01-30"}, headers=headers)).json()
    log = (await test_client.post("/time", json={"id":str(uuid4()),"data":{
        "kind":"log","title":"Actual work","started":"2027-01-15T10:00:00Z","minutes":22,"task_id":task["id"]
    }}, headers=headers)).json()
    # SQLite drops the UTC suffix on a persisted DateTime, so compare GET to GET.
    log_id=log["id"]
    log=next(entry for entry in (await test_client.get("/time",headers=headers)).json()["entries"] if entry["id"]==log_id)
    create = {"owner_id":str(user.id),"action":"block_create","operation_id":str(uuid4()),"entry_id":str(uuid4()),
              "schedule":{"title":"Private schedule","day":"2027-01-10","start":540,"end":600},"task_id":task["id"]}
    edit = {"owner_id":str(user.id),"action":"block_edit","operation_id":str(uuid4()),"entry_id":create["entry_id"],
            "schedule":{"title":"Earlier schedule","day":"2027-01-08","start":1410,"end":1440},"version":1,"depends_on":create["operation_id"]}
    endpoint = "/time/offline-operations"
    assert (await test_client.post(endpoint,json=edit,headers=headers)).status_code == 409
    assert (await test_client.post(endpoint,json=create,headers=headers)).json() == {"applied":True,"replayed":False}
    assert (await test_client.post(endpoint,json=edit,headers=headers)).json() == {"applied":True,"replayed":False}
    assert (await test_client.post(endpoint,json=edit,headers=headers)).json() == {"applied":True,"replayed":True}
    assert (await test_client.post(endpoint,json={**edit,"schedule":create["schedule"]},headers=headers)).status_code == 409
    blocks = (await test_client.get("/time/offline-blocks",headers=headers)).json()
    assert blocks == {"owner_id": str(user.id), "blocks":[{
        **edit["schedule"],"task_id":task["id"],"id":create["entry_id"],"version":2,
    }]}
    actual = (await test_client.get("/time",headers=headers)).json()["entries"]
    assert next(item for item in actual if item["id"]==log["id"]) == log
    assert (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"][0]["due_date"] == "2027-01-30"
    remove = {"owner_id":str(user.id),"action":"block_remove","operation_id":str(uuid4()),"entry_id":create["entry_id"],
              "version":2,"depends_on":edit["operation_id"]}
    assert (await test_client.post(endpoint,json={**remove,"version":1},headers=headers)).status_code == 409
    assert (await test_client.post(endpoint,json=remove,headers=headers)).json() == {"applied":True,"replayed":False}
    assert (await test_client.post(endpoint,json=remove,headers=headers)).json() == {"applied":True,"replayed":True}
    assert (await test_client.post(endpoint,json=create,headers=headers)).json() == {"applied":True,"replayed":True}
    assert (await test_client.get("/time/offline-blocks",headers=headers)).json()["blocks"] == []


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_planner_owner_and_conflict_isolation(test_client, authenticated_user, db_session):
    user, headers = authenticated_user["user"], authenticated_user["headers"]
    other = User(email="daymark-second@example.com", hashed_password="unused", is_active=True, is_verified=True)
    db_session.add(other)
    await db_session.commit()
    other_headers={"Authorization":"Bearer "+await get_jwt_strategy().write_token(other)}
    foreign_task = (await test_client.post("/todos/tasks",json={"title":"Other account task"},headers=other_headers)).json()
    foreign_block = (await test_client.post("/time",json={"id":str(uuid4()),"data":{
        "kind":"block","title":"Other account block","date":"2027-02-01","start":540,"duration":60,
    }},headers=other_headers)).json()
    recurring = (await test_client.post("/time",json={"id":str(uuid4()),"data":{
        "kind":"block","title":"Private recurring","date":"2027-02-01","start":540,"duration":60,"repeat":"daily",
    }},headers=headers)).json()
    current = (await test_client.post("/time",json={"id":str(uuid4()),"data":{
        "kind":"block","title":"My block","date":"2027-02-01","start":540,"duration":30,"notes":"Private, not projected",
    }},headers=headers)).json()
    visible=(await test_client.get("/time/offline-blocks",headers=headers)).json()
    assert [row["id"] for row in visible["blocks"]] == [current["id"]] and "notes" not in visible["blocks"][0]
    endpoint="/time/offline-operations"
    remove={"owner_id":str(user.id),"action":"block_remove","operation_id":str(uuid4()),"entry_id":foreign_block["id"],"version":1}
    assert (await test_client.post(endpoint,json=remove,headers=headers)).status_code == 404
    assert (await test_client.post(endpoint,json={**remove,"owner_id":str(other.id)},headers=headers)).status_code == 403
    assert (await test_client.post(endpoint,json={**remove,"entry_id":recurring["id"]},headers=headers)).status_code == 409
    make={"owner_id":str(user.id),"action":"block_create","operation_id":str(uuid4()),"entry_id":str(uuid4()),
          "schedule":{"title":"Foreign task link","day":"2027-02-01","start":600,"end":660},"task_id":foreign_task["id"]}
    assert (await test_client.post(endpoint,json=make,headers=headers)).status_code == 404
    assert (await test_client.post(endpoint,json={**make,"schedule":{**make["schedule"],"end":603}},headers=headers)).status_code == 422
    updated = (await test_client.put("/time/"+current["id"],json={
        "version":1,"data":{**current["data"],"title":"Edited elsewhere"},
    },headers=headers)).json()
    assert updated["version"] == 2
    stale={"owner_id":str(user.id),"action":"block_edit","operation_id":str(uuid4()),"entry_id":current["id"],
           "schedule":{"title":"Stale","day":"2027-02-02","start":600,"end":660},"version":1}
    assert (await test_client.post(endpoint,json=stale,headers=headers)).status_code == 409
    dependent={**stale,"operation_id":str(uuid4()),"depends_on":stale["operation_id"],"version":2}
    assert (await test_client.post(endpoint,json=dependent,headers=headers)).status_code == 409
    assert (await test_client.get("/time/offline-blocks",headers=headers)).json()["blocks"][0]["title"] == "Edited elsewhere"
    await test_client.put("/time/"+current["id"],json={"version":2,"data":{**updated["data"],"title":"Edited again"}},headers=headers)
    synced={**stale,"operation_id":str(uuid4()),"version":3}
    assert (await test_client.post(endpoint,json=synced,headers=headers)).status_code == 200
    own=(await test_client.get("/time",headers=headers)).json()["entries"]
    assert next(item for item in own if item["id"]==current["id"])["data"]["notes"] == "Private, not projected"
