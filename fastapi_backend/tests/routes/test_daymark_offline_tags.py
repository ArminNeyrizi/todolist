from hashlib import sha256
from uuid import uuid4

import pytest

from app.routes.todos import OfflineOperation


@pytest.mark.asyncio(loop_scope="function")
async def test_offline_tag_operations_scope_merge_and_replay(
    test_client, authenticated_user
):
    owner = str(authenticated_user["user"].id)
    headers = authenticated_user["headers"]
    task = (await test_client.post("/todos/tasks", headers=headers, json={
        "title": "Synthetic tag task", "description": "Unrelated content",
        "details": {"tags": ["legacy"], "starred": True},
    })).json()
    task_id = task["id"]
    tags = "/todos/tags"
    endpoint = "/todos/offline/task-operations"

    async def create_tag(name):
        response = await test_client.post(tags, headers=headers, json={"name": name})
        assert response.status_code == 201
        return response.json()["id"]

    async def put(op, **kwargs):
        return await test_client.post(endpoint, json={**op, **kwargs}, headers=headers)

    async def current():
        workspace = (await test_client.get("/todos/workspace", headers=headers)).json()
        return next(t for t in workspace["tasks"] if t["id"] == task_id)

    def toggle(tag_id, tagged=True):
        return {
            "owner_id": owner, "operation_id": str(uuid4()), "task_id": task_id,
            "action": "tag", "tag_id": tag_id, "tagged": tagged,
            "expected_tagged": not tagged,
        }

    first, second, third = [await create_tag(name) for name in ("work", "study", "capacity")]
    a, b = toggle(first), toggle(second)
    assert (await put(a, owner_id=str(uuid4()))).status_code == 403
    assert (await put(a, task_id=str(uuid4()))).status_code == 404
    assert (await put(a, tagged=1)).status_code == 422
    assert (await put(a, tagged=False)).status_code == 422
    assert (await put(a, title=None)).status_code == 422
    assert (await put(a)).json() == {"applied": True, "replayed": False}
    assert (await put(b)).json() == {"applied": True, "replayed": False}
    assert (await put(a)).json() == {"applied": True, "replayed": True}
    assert (await put(a, tag_id=second)).status_code == 409
    assert (await put(toggle(first))).json()["detail"]["code"] == "task_tag_changed"
    row = await current()
    assert row["details"]["tags"] == ["legacy", "work", "study"]
    assert row["details"]["starred"] and row["description"] == "Unrelated content"

    remove = toggle(first, False)
    assert (await put(remove)).json() == {"applied": True, "replayed": False}
    assert (await put(a)).json() == {"applied": True, "replayed": True}
    assert (await current())["details"]["tags"] == ["legacy", "study"]

    assert (await test_client.delete(f"{tags}/{second}", headers=headers)).status_code == 204
    replacement = await create_tag("study")
    assert replacement != second
    assert (await put(toggle(second, False))).json()["detail"]["code"] == "tag_unavailable"
    assert (await put(toggle(str(uuid4())))).json()["detail"]["code"] == "tag_unavailable"

    full = [f"synthetic-{i}" for i in range(12)]
    assert (await test_client.put(f"/todos/tasks/{task_id}", headers=headers, json={
        "title": "Synthetic tag task", "details": {"tags": full},
    })).status_code == 200
    assert (await put(toggle(third))).json()["detail"]["code"] == "task_tag_limit"
    assert (await current())["details"]["tags"] == full
    assert (await test_client.delete(f"/todos/tasks/{task_id}", headers=headers)).status_code == 204
    assert (await put(a)).json() == {"applied": True, "replayed": True}
    assert (await put(toggle(third))).status_code == 404


def test_pre_tag_operation_fingerprints_are_exactly_unchanged():
    owner, op, task = (str(uuid4()) for _ in range(3))
    model = OfflineOperation(owner_id=owner, operation_id=op, task_id=task,
                             action="create", title="Legacy receipt")
    before = (
        f'{{"owner_id":"{owner}","operation_id":"{op}","task_id":"{task}",'
        '"action":"create","title":"Legacy receipt","expected_title":null,'
        '"base_revision":null}'
    )
    assert model.fingerprint() == sha256(before.encode()).hexdigest()
