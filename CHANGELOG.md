# Changelog

This changelog references changes made both to the FastAPI backend, `fastapi_backend`, and the
frontend TypeScript client, `nextjs-frontend`.

!!! note
    The backend and the frontend are versioned together, that is, they have the same version number.
    When you update the backend, you should also update the frontend to the same version.

## Daymark 7.0 — December 16, 2026

- Independent personal tag library with color metadata and dedicated CRUD.
- GitHub OAuth login, explicit account linking and scoped GitHub issue management.
- Import GitHub issues as personal tasks by stable source ID; no duplicate imports.
- Additive JSON model changes; no database migration required.

## Daymark 6.0 — December 16, 2026

- Resource-wide tags and a personal tag center.
- Visible task scheduling, configurable early alarms and assigned team reminders.
- Additive team schema migration `d6f8c90124b2`.
- Native architecture, domain and API documentation with machine-readable schema.

## 0.0.8 <small>December 17, 2025</small> {id="0.0.8"}

- Upgrade Next.js version to latest version

## 0.0.7 <small>October 24, 2025</small> {id="0.0.7"}

- Upgrade @hey-api/openapi-ts version to ^0.83.1

## 0.0.6 <small>September 1, 2025</small> {id="0.0.6"}

- Upgrade Next.js version to 15.5.0

## 0.0.5 <small>July 9, 2025</small> {id="0.0.5"}

- Items Pagination

## 0.0.4 <small>July 9, 2025</small> {id="0.0.4"}

- Fix ESlint missing for pre-commit

## 0.0.3 <small>April 23, 2025</small> {id="0.0.3"}

- Created docs

## 0.0.2 <small>March 12, 2025</small> {id="0.0.2"}

- Generate release draft using github actions

## 0.0.1 <small>March 12, 2025</small> {id="0.0.1"}

- Initial release

## Daymark 5 — Connected workspace

- Scoped REST API and MCP tools with expiring, hashed, revocable keys.
- OAuth authorization and consent for ChatGPT custom apps.
- Configurable Google Calendar, Telegram bot, and AI planning coach.
- Tap-to-track grid with 15/30/60-minute slots, tags, grouping and undo.
- In-app alarms, snooze, notification/sound controls.
- Persian font, RTL, mobile navigation, accessibility and reduced motion.
