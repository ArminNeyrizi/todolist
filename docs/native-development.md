# Native client development

## Target architecture

| Platform | Recommended native stack | System integrations |
|---|---|---|
| Android | Kotlin, Jetpack Compose, Room, Coroutines/Flow, HTTP client | Notification channels, AlarmManager/WorkManager, widgets, share sheet |
| Windows | C#, .NET, WinUI 3, SQLite, HttpClient | Windows app notifications, tray, shortcuts, activation/deep links |
| iOS (future) | Swift, SwiftUI, URLSession, SwiftData/SQLite | UserNotifications, widgets, App Intents |

These are recommended starting points, not already-built clients. Use supported stable SDK versions at implementation time.

Each application should have domain entities/use cases, generated or handwritten transport DTOs, repository interfaces, local scoped cache, FastAPI transport, OS notification adapter, and native UI. Suggested modules: Auth, Inbox/Today, Tasks, Projects, Tags, Time Planner, Focus, Reports, Teams, Settings, Integrations. Do not share platform-specific storage or UI code. Share the contract, fixtures and behavioral tests.

## Contract-driven implementation

1. Pin a commit containing [openapi.json](openapi.json). Generate transport DTOs with OpenAPI Generator or a platform-specific generator (e.g. Swift OpenAPI Generator); wrap methods inside a repository layer. Some team/time responses need manual typed DTOs until the backend exposes complete response schemas.
2. Build login and current-user selection first. Store bearer tokens securely and isolate caches by account ID. Use a separate guest database; explicit import only.
3. Render cached reads immediately; refresh on resume and foreground periodically. Queue only operations with safe replay semantics. For uncertain writes, reconcile with upstream data before asking the user to retry; implement conflict UX for 409. Do not advertise fully offline cloud editing until outbox and conflict policies are implemented.
4. Implement tasks, projects, tags and scheduling using [domain semantics](data-model.md); then timeline/Pomodoro, team work and integrations.
5. Establish bidirectional API compatibility tests against a staging deployment. Use only a test account; production is not an integration test environment.

## Native alarms: first-class adapter

Ask notification permission when an alarm is enabled; show permission/accuracy status and a fallback if denied. Android exact-alarm policy/permissions and battery restrictions must be handled; use inexact delivery if exact permission is unavailable. Windows and iOS notification scheduling also has OS-specific limits. Check SDK documentation before shipping. Persist scheduled request IDs per account and maintain a limited rolling horizon. Reconcile after every sync, edit, timezone change, reboot where supported, and app resume. Use deterministic keys to avoid duplicate deliveries. Provide snooze and open-task actions with a validated deep link; cancel all notifications on account sign-out.

No server push, device registration or reliable background sync exists yet. Native local scheduling can alert after the app closes for already-synced tasks; alerting on remote edits before the next sync is not guaranteed. To add server push later, design authenticated device registrations, delivery queue, retry/deduplication, quiet hours, privacy-safe payloads, and timezone-aware schedule ownership.

## UI parity and accessibility

Use native navigation and input controls; never rely on desktop hover. Keep Tags, date, time and alarm visible in the task editor. Provide a searchable personal tag library, team-scoped tags, task/time list and calendar alternatives, quick capture and large tap targets. Persian RTL mirrors the UI but time values and IDs keep their logical ordering. Use accessible dynamic type, contrast, screen-reader labels, reduced-motion settings and opt-in sound. Locale changes must not modify stored dates or schedules.

## Suggested repository additions

When building native clients, add `android/`, `windows/`, and optionally `ios/` at the repository root, each with its own build/test pipeline. Retain existing `fastapi_backend/`, `nextjs-frontend/`, and `docs/`. One backend contract, independent client release cadence; additive API changes first, destructive changes require explicit migration/versioning.
