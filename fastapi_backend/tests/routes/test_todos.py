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
    assert state == {"tasks": [], "projects": []}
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
