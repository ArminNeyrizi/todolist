import pytest
from uuid import uuid4


@pytest.mark.asyncio(loop_scope="function")
async def test_workspace_lifecycle(test_client, authenticated_user):
    headers = authenticated_user["headers"]
    project = await test_client.post(
        "/todos/projects", json={"name": "Study", "color": "blue"}, headers=headers
    )
    assert project.status_code == 201
    project_id = project.json()["id"]
    task_input = {"title": "Read chapter", "project_id": project_id, "priority": 2}
    task = await test_client.post("/todos/tasks", json=task_input, headers=headers)
    assert task.status_code == 201
    task_id = task.json()["id"]
    updated = await test_client.put(
        f"/todos/tasks/{task_id}",
        json={**task_input, "completed": True},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["completed_at"] is not None
    state = (await test_client.get("/todos/workspace", headers=headers)).json()
    assert len(state["tasks"]) == 1
    assert state["projects"][0]["id"] == project_id
    assert (
        await test_client.delete(f"/todos/projects/{project_id}", headers=headers)
    ).status_code == 204
    state = (await test_client.get("/todos/workspace", headers=headers)).json()
    assert state["tasks"][0]["project_id"] is None
    assert (
        await test_client.delete(f"/todos/tasks/{task_id}", headers=headers)
    ).status_code == 204


@pytest.mark.asyncio(loop_scope="function")
async def test_invalid_and_unauthorized(test_client, authenticated_user):
    headers = authenticated_user["headers"]
    assert (await test_client.get("/todos/workspace")).status_code == 401
    assert (
        await test_client.post("/todos/tasks", json={"title": "  "}, headers=headers)
    ).status_code == 422
    assert (
        await test_client.post(
            "/todos/tasks",
            json={"title": "Task", "project_id": str(uuid4())},
            headers=headers,
        )
    ).status_code == 404
    assert (
        await test_client.post(
            "/todos/tasks", json={"title": "Task", "priority": 9}, headers=headers
        )
    ).status_code == 422


@pytest.mark.asyncio(loop_scope="function")
async def test_other_users_cannot_access_tasks_or_projects(
    test_client, authenticated_user, db_session
):
    from app.models import User
    from app.users import get_jwt_strategy

    headers = authenticated_user["headers"]
    project = (
        await test_client.post(
            "/todos/projects", json={"name": "Private"}, headers=headers
        )
    ).json()
    task = (
        await test_client.post(
            "/todos/tasks",
            json={"title": "Private task", "project_id": project["id"]},
            headers=headers,
        )
    ).json()
    assert (
        await test_client.put(
            "/todos/organizer",
            json={
                "notes": [
                    {
                        "id": "private-note",
                        "title": "Private",
                        "body": "Private text",
                        "updated": "2026-12-16T00:00:00Z",
                        "pinned": True,
                    }
                ]
            },
            headers=headers,
        )
    ).status_code == 200
    other = User(
        id=uuid4(),
        email="other@example.com",
        hashed_password="unused",
        is_active=True,
        is_superuser=False,
        is_verified=True,
    )
    db_session.add(other)
    await db_session.commit()
    token = await get_jwt_strategy().write_token(other)
    other_headers = {"Authorization": f"Bearer {token}"}
    state = (await test_client.get("/todos/workspace", headers=other_headers)).json()
    assert state["tasks"] == [] and state["projects"] == []
    assert state["organizer"]["notes"] == []
    assert (
        await test_client.delete(f"/todos/tasks/{task['id']}", headers=other_headers)
    ).status_code == 404
    assert (
        await test_client.delete(
            f"/todos/projects/{project['id']}", headers=other_headers
        )
    ).status_code == 404
    assert (
        await test_client.post(
            "/todos/tasks",
            json={"title": "Bad link", "project_id": project["id"]},
            headers=other_headers,
        )
    ).status_code == 404


@pytest.mark.asyncio(loop_scope="function")
async def test_repeat_and_rich_details(test_client, authenticated_user):
    headers = authenticated_user["headers"]
    payload = {
        "title": "Study",
        "due_date": "2026-12-16",
        "details": {
            "repeat": "daily",
            "time": "09:00",
            "estimate": 30,
            "tags": ["study"],
            "starred": True,
            "checklist": [{"id": "sub-1", "title": "Read", "done": True}],
        },
    }
    task = (
        await test_client.post("/todos/tasks", json=payload, headers=headers)
    ).json()
    assert task["details"]["starred"] is True
    path = f"/todos/tasks/{task['id']}"
    result = await test_client.put(
        path, json={**payload, "completed": True}, headers=headers
    )
    assert result.status_code == 200
    state = (await test_client.get("/todos/workspace", headers=headers)).json()
    assert len(state["tasks"]) == 2
    next_task = next(t for t in state["tasks"] if t["id"] != task["id"])
    assert next_task["due_date"] == "2026-12-17"
    assert next_task["details"]["checklist"][0]["done"] is False
    assert next_task["details"]["source_task_id"] == task["id"]
    await test_client.put(path, json=payload, headers=headers)
    await test_client.put(path, json={**payload, "completed": True}, headers=headers)
    assert (
        len(
            (await test_client.get("/todos/workspace", headers=headers)).json()["tasks"]
        )
        == 2
    )
    assert (
        await test_client.post(
            "/todos/tasks",
            json={"title": "Bad", "details": {"estimate": -1}},
            headers=headers,
        )
    ).status_code == 422


@pytest.mark.asyncio(loop_scope="function")
async def test_organizer_roundtrip(test_client, authenticated_user):
    headers = authenticated_user["headers"]
    data = {
        "dailyGoal": 7,
        "habits": [
            {"id": "habit", "title": "Study", "color": "violet", "days": ["2026-12-16"]}
        ],
        "notes": [
            {
                "id": "note",
                "title": "Ideas",
                "body": "Remember",
                "updated": "2026-12-16T10:00:00Z",
            }
        ],
    }
    assert (
        await test_client.put("/todos/organizer", json=data, headers=headers)
    ).status_code == 200
    state = (await test_client.get("/todos/workspace", headers=headers)).json()
    assert state["organizer"]["dailyGoal"] == 7
    assert state["organizer"]["habits"][0]["days"] == ["2026-12-16"]
    assert state["organizer"]["notes"][0]["body"] == "Remember"
    assert (
        await test_client.put(
            "/todos/organizer", json={"dailyGoal": 0}, headers=headers
        )
    ).status_code == 422


@pytest.mark.asyncio(loop_scope="function")
async def test_completion_outbox_preserves_edits_and_rejects_replay_after_undo(test_client, authenticated_user):
    headers = authenticated_user["headers"]
    owner = str(authenticated_user["user"].id)
    task = (await test_client.post("/todos/tasks", json={"title": "Original"}, headers=headers)).json()
    path = "/todos/tasks/" + task["id"]
    assert (await test_client.put(path, json={"title": "Renamed elsewhere"}, headers=headers)).status_code == 200
    op = {"owner_id": owner, "completed": True, "base_version": None, "mutation_id": str(uuid4())}
    assert (await test_client.patch(path + "/completion", json={**op, "owner_id": str(uuid4())}, headers=headers)).status_code == 403
    result = await test_client.patch(path + "/completion", json=op, headers=headers)
    assert result.status_code == 200
    assert result.json()["title"] == "Renamed elsewhere"
    assert result.json()["completed"] is True
    replay = await test_client.patch(path + "/completion", json=op, headers=headers)
    assert replay.status_code == 200
    assert replay.json()["completed_at"] == result.json()["completed_at"]
    undo = {**op, "completed": False, "base_version": op["mutation_id"], "mutation_id": str(uuid4())}
    assert (await test_client.patch(path + "/completion", json=undo, headers=headers)).status_code == 200
    assert (await test_client.patch(path + "/completion", json=op, headers=headers)).status_code == 409
    updated = (await test_client.get("/todos/workspace", headers=headers)).json()
    assert updated["owner_id"] == owner
    assert updated["tasks"][0]["completed"] is False


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_task_receipts_conflicts_and_restore_safe_trash(test_client, authenticated_user):
    user = authenticated_user["user"]
    headers = authenticated_user["headers"]
    task_id = str(uuid4())
    path = "/todos/offline/task-operations"
    new = {"owner_id": str(user.id), "operation_id": str(uuid4()), "task_id": task_id, "action": "create", "title": "Offline draft"}
    assert (await test_client.post(path, json={**new,"owner_id":str(uuid4())}, headers=headers)).status_code == 403
    response = await test_client.post(path,json=new,headers=headers)
    assert response.json() == {"applied": True, "replayed": False}
    assert (await test_client.post(path,json=new,headers=headers)).json()["replayed"] is True
    assert (await test_client.post(path,json={**new,"title":"Different"},headers=headers)).status_code == 409
    state = (await test_client.get("/todos/workspace",headers=headers)).json()
    assert len(state["tasks"]) == 1
    old_version = state["task_revisions"][task_id]
    assert (await test_client.put(f"/todos/tasks/{task_id}",json={"title":"Offline draft","priority":2},headers=headers)).status_code == 200
    rename = {**new,"operation_id":str(uuid4()),"action":"rename","expected_title":"Offline draft","title":"Updated offline"}
    assert (await test_client.post(path,json=rename,headers=headers)).status_code == 200
    stale = {**rename,"operation_id":str(uuid4()),"title":"Stale title"}
    assert (await test_client.post(path,json=stale,headers=headers)).status_code == 409
    state = (await test_client.get("/todos/workspace",headers=headers)).json()
    assert state["tasks"][0]["priority"] == 2 and state["tasks"][0]["title"] == "Updated offline"
    move = {"owner_id":str(user.id),"operation_id":str(uuid4()),"task_id":task_id,"action":"trash","base_revision":old_version}
    assert (await test_client.post(path,json=move,headers=headers)).status_code == 409
    move["base_revision"]=state["task_revisions"][task_id]
    assert (await test_client.post(path,json=move,headers=headers)).status_code == 200
    assert (await test_client.post(path,json=move,headers=headers)).json()["replayed"] is True
    assert (await test_client.delete(f"/todos/tasks/{task_id}",headers=headers)).status_code == 204
    assert (await test_client.post(path,json=new,headers=headers)).json()["replayed"] is True
    assert (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"] == []


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_field_edit_merge_atomic_conflicts_and_replay(test_client, authenticated_user):
    user, headers = authenticated_user["user"], authenticated_user["headers"]
    endpoint = "/todos/offline/task-operations"
    project = (await test_client.post("/todos/projects", json={"name":"Synthetic Project"}, headers=headers)).json()
    task = (await test_client.post("/todos/tasks", json={"title":"Field edit fixture","due_date":"2026-12-20","description":"Draft"}, headers=headers)).json()
    task_url = f"/todos/tasks/{task['id']}"
    updated = (await test_client.put(task_url, json={"title":"Online title","description":"Draft","due_date":"2026-12-20"}, headers=headers)).json()
    assert updated["title"] == "Online title"

    def op(changes, expected):
        return {"owner_id":str(user.id),"operation_id":str(uuid4()),"task_id":task["id"],"action":"edit","expected":expected,"changes":changes}

    edit = op(
        {"priority":2,"description":"Edited offline","due_date":None,"project_id":project["id"]},
        {"priority":4,"description":"Draft","due_date":"2026-12-20","project_id":None},
    )
    assert (await test_client.post(endpoint,json=edit,headers=headers)).json() == {"applied":True,"replayed":False}
    reversed_payload = {**edit,"changes":dict(reversed(list(edit["changes"].items())))}
    assert (await test_client.post(endpoint,json=reversed_payload,headers=headers)).json() == {"applied":True,"replayed":True}
    assert (await test_client.post(endpoint,json={**edit,"changes":{**edit["changes"],"priority":1}},headers=headers)).status_code == 409
    workspace = (await test_client.get("/todos/workspace",headers=headers)).json()
    current = workspace["tasks"][0]
    assert [current[key] for key in ["title","priority","due_date","project_id","description"]] == [
        "Online title",2,None,project["id"],"Edited offline",
    ]

    stale = op({"priority":1,"description":"Would clobber"},{"priority":2,"description":"stale snapshot"})
    result = await test_client.post(endpoint,json=stale,headers=headers)
    assert result.status_code == 409 and result.json()["detail"]["fields"] == ["description"]
    assert (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"][0] == current

    for bad in [
        op({"description":None},{"description":"Edited offline"}),
        op({"priority":True},{"priority":2}),
        op({"title":"Other title"},{"description":"Edited offline"}),
        op({"completed":True},{"completed":False}),
        op({"priority":2},{"priority":2}),
        op({},{}),
    ]:
        assert (await test_client.post(endpoint,json=bad,headers=headers)).status_code == 422

    missing = op({"project_id":str(uuid4())},{"project_id":project["id"]})
    assert (await test_client.post(endpoint,json=missing,headers=headers)).status_code == 404
    blocked_account = {**op({"priority":1},{"priority":2}),"owner_id":str(uuid4())}
    assert (await test_client.post(endpoint,json=blocked_account,headers=headers)).status_code == 403
    assert (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"][0] == current

    clear = op({"project_id":None,"description":""},{"project_id":project["id"],"description":"Edited offline"})
    assert (await test_client.post(endpoint,json=clear,headers=headers)).status_code == 200
    updated = (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"][0]
    assert updated["project_id"] is None and updated["description"] == ""


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_field_edit_preserves_dependent_online_metadata(test_client, authenticated_user):
    user, headers = authenticated_user["user"], authenticated_user["headers"]
    project = (await test_client.post("/todos/projects",json={"name":"Synthetic Project"},headers=headers)).json()
    task = (await test_client.post("/todos/tasks",json={
        "title":"Reminded task","project_id":project["id"],"due_date":"2026-12-20",
        "details":{"reminder":True,"time":"10:00","section":"Synthetic section","tags":["preserved"]},
    },headers=headers)).json()

    async def patch_field(field, new, old):
        return await test_client.post("/todos/offline/task-operations",json={
            "owner_id":str(user.id),"operation_id":str(uuid4()),"task_id":task["id"],"action":"edit",
            "expected":{field:old},"changes":{field:new},
        },headers=headers)

    assert (await patch_field("due_date",None,"2026-12-20")).status_code == 409
    assert (await patch_field("project_id",None,project["id"])).status_code == 409
    assert (await patch_field("due_date","2026-12-21","2026-12-20")).status_code == 200
    updated = (await test_client.get("/todos/workspace",headers=headers)).json()["tasks"][0]
    assert updated["details"] == task["details"] and updated["due_date"] == "2026-12-21"
