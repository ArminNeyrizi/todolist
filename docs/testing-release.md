# Testing and release checklist

## Local development

See [repository setup](README.md) for environment variables and commands. Never commit secrets; use a local/test database. To regenerate the schema without opening a network connection:

```bash
cd fastapi_backend
uv sync --frozen
uv run python scripts/export_openapi.py
```

The exporter supplies dummy backend configuration **only for schema generation**; it does not connect to a DB. Commit the updated `docs/openapi.json` with every API contract change.

Backend: from `fastapi_backend`, set `TEST_DATABASE_URL=sqlite+aiosqlite:///:memory:` and the required test settings, then run `uv run pytest -q`. Validate Alembic on real staging PostgreSQL before deployment. Web: from `nextjs-frontend`, `pnpm install --frozen-lockfile`, `pnpm exec jest --runInBand`, `pnpm exec tsc --noEmit`, `pnpm build`.

## Cross-platform acceptance cases

- Personal tags survive create/edit/reload, are searchable across task, project, organizer, focus and time records; test Persian, spaces, duplicates, tag cap and empty list.
- Team group/project/task/work tags survive reload; personal and team results cannot leak into each other.
- Create date-only task, time without alarm, alarm at task time, 15 minutes before, one day before, and cross-midnight case; invalid alarm rejected by API. Test spring-forward/fall-back DST and travel.
- Complete, trash, delete, reschedule, revoke membership and logout: stale alarm cancelled. Editing an offset changes its alarm key. Test blocked permission and disabled sound.
- Test recurrence, linked timed entries and preserved tags. Team reminders only for current assignees; unauthorized access fails.
- Test 401 reauthentication, 403, 404, 409 version conflict, 422 validation, network interruption, app restart, cache isolation, safe retry.
- Android/Windows: real device notifications with app minimized/closed, restart, permission revocation, offline behavior, accessibility, RTL, and deep links. These native tests become mandatory only once native apps exist.

## Deployment sequence

1. Review schema diff and compatibility. Use additive fields with defaults; regenerate contract.
2. Run tests, apply Alembic revision on staging Neon, verify role privileges and health. Back up or branch production before migration.
3. Apply production migration using a migration role, then deploy API, then web/client updates. Verify `GET /` and `GET /health` (200), API docs and expected new fields; smoke-test guest and test-account operations.
4. Keep old clients functional where possible. If frontend fails, roll back frontend only; leave additive DB columns in place. Do not downgrade/drop columns automatically after users have written data.
5. Native binaries should check service availability and handle additive unknown JSON fields. There is no enforced minimum client version today.
