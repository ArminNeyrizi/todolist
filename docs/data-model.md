# Domain data and scheduling semantics

## Identifier and tag contract

Personal tasks/projects and all team resources use server UUIDs. Personal organizer records use client IDs; time entries use client-generated UUIDs. All JSON strings are UTF-8. Date-only values use Gregorian `YYYY-MM-DD` even in the Persian interface.

A tag is a string (up to 40 characters). Up to 12 tags per record; trim whitespace, discard empty values, remove duplicates. The web UI also strips a leading # and normalizes Unicode to NFC. Matching is exact and case-sensitive. Native clients should use the same presentation normalization. Tags are metadata, not global database entities; rename/delete across multiple resources is a series of resource updates. Tags do not grant permissions.

| Resource | Field |
|---|---|
| Personal task, personal project | `details.tags` |
| Habit, goal, note, focus session | `tags` within organizer record |
| Personal time block/log | `data.tags` |
| Team task, project, group, work log | `tags` |

Missing tags on historic records mean `[]`. A linked task's tags can be copied into new block/focus/log records; subsequent edits are independent. The personal tag center aggregates active personal workspace resources; shared workspace tags belong to their team and do not enter personal search.

## Date and alarm rules

| Resource | Local schedule | Alarm |
|---|---|---|
| Personal task | `due_date` + `details.time` (HH:mm) | `details.reminder` boolean, `details.reminder_minutes` 0–1440 (default 0) |
| Team task | `due_date` + `due_time` (HH:mm) | `alarm_minutes` nullable, 0–1440; null disables |
| Time block | `data.date` + `data.start` (0–1439 minutes) | `remind`, optional `alarm_minutes` (0–60) else settings default |

Alarm instant = scheduled local date/time converted to instant minus offset in minutes; 0 means at task time. Offset can cross midnight, month or year. A task may have date alone or date and time without an alarm. Alarm requires both. Current web form auto-selects today when a time is entered without date, and defaults to 09:00 when enabling an alarm without a time; it visibly displays both values. Clear a date/time to disable alarm. On DST gaps, web Date resolves forward through the gap; on overlaps it selects the earlier instant. Match this deliberately in native code; do not concatenate a UTC suffix. The current model is **floating device-local time**, including shared due dates. Fixed UTC meeting times/time zone ownership need new schema/UX before they can be supported correctly.

In contrast, log `started`, creation/update/completion timestamps, and team timer `running_since` are absolute ISO-8601 instants; persist UTC, present in chosen locale. Durations are minutes except team timers (seconds). Blocks must fit one calendar day, minimum five minutes. Recurrence should honor completed/skipped occurrence date arrays and optional end date.

Do not schedule alarms for completed, trashed, archived or unassigned shared tasks. On edit, completion, deletion, archived state, revocation or account switch, cancel obsolete notification requests. For recurring blocks schedule each occurrence, not just its template. Stable alarm keys include account, resource ID, occurrence date/time and offset. Device snooze/dismiss/preferences are local; cross-device deduplication and background push currently do not exist. Web schedules only while app runs and browser permits; catch-up window is 24h for task alarms, 1h for block alarms.

## Storage and concurrency

PostgreSQL tables include `todo_tasks`, `todo_projects`, `todo_organizers`, `dm_time_entries`, `dm_teams`, `dm_team_*`, and integration tables. Personal metadata and time payloads use JSON; team tags and time/alarm fields use additive columns from revision `d6f8c90124b2`.

Personal workspace and personal organizer are owner-only. Team memberships govern shared access; team time sheets additionally restrict unapproved records to worker/admin. Time entry/task/worklog versions are optimistic concurrency tokens; not timestamps. Personal edits, group/project updates and organizer do not currently have independent version checks. Never store another account's data in the same local cache namespace.

## Independent tag library (v7)

`organizer.tag_catalog` contains saved `{id,name,color}` records, including tags not yet attached to any resource. `GET/POST /todos/tags`, `PUT/DELETE /todos/tags/{id}` manage the catalog. Tag names are normalized and stable; update changes color. Removing a saved tag does not strip labels from existing records. Inferred labels remain visible. Catalog changes are independently serialized and ordinary organizer PUT preserves the stored catalog even if an older client submits a stale snapshot. Guest mode saves the same model locally. Limit: 300 catalog records.
