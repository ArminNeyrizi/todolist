# Daymark 5 — integrations and time capture

## Connect agents and automations

In the signed-in workspace, open **Integrations & AI**. Create a 30-day API key (read-only by default), copy it once and store it in your client secret manager. Revoke it from the same page. Do not send tokens in chat or commit them.

- MCP Streamable HTTP: `https://todolist-api-phi.vercel.app/mcp`
- REST tool discovery: `GET https://todolist-api-phi.vercel.app/connect/v1/tools`
- Invoke: `POST /connect/v1/tools/{name}` with JSON arguments and `Authorization: Bearer <token>`.
- Tools: `list_tasks`, `list_time`, `create_task`, `complete_task`, `create_time_block`, `log_time`. Only personal data is exposed; team data remains behind existing membership boundaries.
- ChatGPT custom app: enter the MCP URL, use OAuth discovery and grant read or write access on Daymark's consent page. Support for ChatGPT HTTPS redirect URIs, dynamic client registration, S256 PKCE, one-use codes and rotating refresh credentials. Workspace settings must allow custom apps. Connector authorization has been integration-tested locally; actual ChatGPT app registration is a separate step.
- For n8n, use HTTP Request nodes with the bearer credential and REST tool paths. Other MCP clients can use an Authorization header. An empty JSON object is accepted by read tools.

## Optional providers

Configure the following secret environment variables **on the FastAPI Vercel project**, then redeploy. Never paste secrets into the app or source control. `PUBLIC_API_URL` should match the externally accessible backend origin. `FRONTEND_URL` must point to the deployed workspace.

| Service | Settings | Action |
| --- | --- | --- |
| Google Calendar | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Add authorized callback `https://todolist-api-phi.vercel.app/oauth/google/callback` to an OAuth web client with Calendar API enabled. In Daymark, connect and consent. Import timed events in next 7 days and explicitly export selected blocks. No automatic two-way sync. |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Register a Telegram bot, set its webhook to `https://todolist-api-phi.vercel.app/webhooks/telegram` with the matching secret token. Link from Daymark; send `/today`, `/add task` or `/log 25 task`. Private chats only. |
| AI coach | `OPENAI_API_KEY`, optional `OPENAI_MODEL` | The coach sends the prompt, plus open task titles/due dates/estimates only if the user opts in. Suggestions are text and never apply changes automatically. |

Service cards truthfully indicate whether provider configuration is present. Google stores an encrypted refresh credential; disconnect deletes Daymark's local credential, and users can revoke Google permission in their Google account. Telegram link code expires after ten minutes. Telegram /today uses UTC for due-date filtering. The AI model key may incur API charges.

## Tap grid and alarms

Open **Time planner → Tap grid**. Switch between actual tracking and future planning, choose a 15/30/60-minute grid, category, custom tags and optional linked task. Select open cells; Save groups contiguous selected cells, and Undo removes the records from the most recent save. Create task opens a prefilled task form. Existing occupied cells are not overwritten. Time blocks use the selected local day; logs store ISO timestamps.

Set block alarms in the time block editor, with an optional lead of 0–60 minutes; task reminders use their due date/time. The alarm center supports dismissal, snooze, notification permission and opt-in sound. In-app alarms require the page open and awake (not background push or OS exact alarms). Browser audio may require re-enabling it after reload.

## UX audience priorities

- Individual planning: Today and quick capture first; preserve existing inbox, projects, and focus timer.
- Students: fast category/tag capture, visual planning and focus sessions.
- Freelancers: actual time vs plan, audit and export; keyboard-friendly input.
- Teams: keep team workspace, access roles, workload and timesheets; no implicit sharing to AI.
- Mobile/Persian: bottom navigation, large grid targets, RTL and locally bundled open-source Noto Sans Arabic, reduced-motion support.

## Tests and schema

Alembic revision `d5c8e90124a1` adds a single integration table; no existing data is removed. Verify migrations on a separate branch. Tests cover token scope and revocation, OAuth PKCE and refresh rotation, personal ownership and time metadata. Provider credentials and real account consent are needed for live external-service testing.
