from datetime import date
from uuid import uuid4

import pytest

from tests.routes.test_daymark3 import make_user


@pytest.mark.asyncio(loop_scope="function")
async def test_personal_tags_and_alarms(test_client, authenticated_user):
    h = authenticated_user["headers"]
    task = {"title": "Scheduled", "due_date": "2027-01-15",
            "details": {"tags": ["university", "university", "درس"],
                        "time": "00:10", "reminder": True, "reminder_minutes": 30}}
    r = await test_client.post("/todos/tasks", json=task, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["details"]["tags"] == ["university", "درس"]
    assert r.json()["details"]["reminder_minutes"] == 30
    assert (await test_client.post("/todos/tasks", json={"title": "Invalid", "details": {"reminder": True}}, headers=h)).status_code == 422
    assert (await test_client.post("/todos/tasks", json={"title": "Invalid", "details": {"tags": ["x" * 41]}}, headers=h)).status_code == 422
    r = await test_client.post("/todos/projects", json={"name": "Study", "details": {"tags": ["university"]}}, headers=h)
    assert r.status_code == 201 and r.json()["details"]["tags"] == ["university"]
    r = await test_client.put("/todos/organizer", json={"notes": [{"id": "note1", "title": "Notes", "body": "Body", "updated": "2026-12-16T12:00:00Z", "tags": ["درس"]}]}, headers=h)
    assert r.status_code == 200 and r.json()["notes"][0]["tags"] == ["درس"]
    r = await test_client.post("/time", json={"id": str(uuid4()), "data": {"kind": "block", "title": "Plan", "date": "2027-01-15", "start": 540, "duration": 30, "tags": ["درس"]}}, headers=h)
    assert r.status_code == 201 and r.json()["data"]["tags"] == ["درس"]
    ws = (await test_client.get("/todos/workspace", headers=h)).json()
    assert ws["tasks"][0]["details"]["reminder_minutes"] == 30
    assert ws["projects"][0]["details"]["tags"] == ["university"]
    assert ws["organizer"]["notes"][0]["tags"] == ["درس"]


@pytest.mark.asyncio(loop_scope="function")
async def test_shared_tags_and_assignment_reminders(test_client, authenticated_user, db_session):
    h = authenticated_user["headers"]
    member, mh = await make_user(db_session, "reminder-member@example.com")
    _, outsider = await make_user(db_session, "reminder-outsider@example.com")
    team = (await test_client.post("/teams", json={"name": "Studio"}, headers=h)).json()
    path = "/teams/" + team["id"]
    invite = (await test_client.post(path + "/invites", json={"email": member.email}, headers=h)).json()
    assert (await test_client.post("/teams/join", json={"token": invite["token"]}, headers=mh)).status_code == 200
    group = await test_client.post(path + "/groups", json={"name": "Design", "tags": ["design"]}, headers=h)
    assert group.status_code == 201 and group.json()["tags"] == ["design"]
    project = await test_client.post(path + "/projects", json={"name": "Release", "tags": ["design"], "group_id": group.json()["id"]}, headers=h)
    assert project.status_code == 201 and project.json()["tags"] == ["design"]
    body = {"title": "Review", "due_date": date.today().isoformat(), "due_time": "00:30", "alarm_minutes": 60, "tags": ["design"], "assignees": [str(member.id)]}
    r = await test_client.post(path + "/tasks", json=body, headers=h)
    assert r.status_code == 201, r.text
    task = r.json()
    assert task["due_time"] == "00:30" and task["alarm_minutes"] == 60 and task["tags"] == ["design"]
    for headers in (h, outsider):
        assert (await test_client.get("/teams/my-reminders", headers=headers)).json() == {"reminders": []}
    reminders = (await test_client.get("/teams/my-reminders", headers=mh)).json()["reminders"]
    assert len(reminders) == 1 and reminders[0]["id"] == task["id"]
    assert (await test_client.post(path + "/tasks", json={**body, "due_time": ""}, headers=h)).status_code == 422
    r = await test_client.put(path + "/tasks/" + task["id"], json={**body, "version": task["version"], "status": "done"}, headers=mh)
    assert r.status_code == 200
    assert (await test_client.get("/teams/my-reminders", headers=mh)).json() == {"reminders": []}
    work = await test_client.post(path + "/work", json={"title": "Design", "work_date": date.today().isoformat(), "minutes": 30, "tags": ["design"], "task_id": task["id"]}, headers=mh)
    assert work.status_code == 201 and work.json()["tags"] == ["design"]
    ws = (await test_client.get(path, headers=mh)).json()
    assert ws["groups"][0]["tags"] == ["design"] and ws["projects"][0]["tags"] == ["design"]
    assert (await test_client.get(path, headers=outsider)).status_code == 404
