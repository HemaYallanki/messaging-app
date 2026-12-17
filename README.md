# Messager — Cross-Platform Messaging App (Web + Mobile)

Full-stack real-time messaging monorepo built with **Python FastAPI + WebSockets**, **React (Vite) Web**, **Expo (React Native) Mobile**, **Docker Compose**, and **GitHub Actions CI/CD (GHCR)** with strong password policy and login brute-force protection.

## Supported Messaging Operations (1–18)

1. **Send message** — Real-time text messages with optimistic/server persistence
2. **Receive message** — Live WebSocket delivery (`message.created`) & history loading
3. **Edit message** — Edit sent text messages with `(edited)` indicator
4. **Delete message for me** — Per-user hidden messages (`DELETE /api/messages/{id}/for-me`)
5. **Delete message for everyone** — Sender revokes message & attachments globally
6. **Reply to message** — Quoted replies with click-to-jump navigation
7. **Forward message** — Forward messages/media to one or multiple conversations
8. **Copy message** — One-click clipboard copy on Web and Mobile
9. **React to message** — Toggle emoji reactions with live counts
10. **Star message** — Bookmark messages and browse the Starred Messages list
11. **Pin message** — Pin/unpin messages to the conversation banner
12. **Search message** — Search across all chats or within the active conversation
13. **Mark message as unread** — Mark a chat unread starting from any message
14. **View message information** — Sender, timestamps, flags, and per-recipient delivery/read receipts
15. **Share media and documents** — Upload & preview images, videos, and downloadable documents
16. **Send voice messages** — Record and play audio voice notes (Web `MediaRecorder`, Mobile `expo-av`)
17. **Manage disappearing messages** — Per-conversation expiry timers (`30s`, `5m`, `24h`, `7d`) with background cleanup
18. **Manage message delivery and read status** — `sent` (`✓`), `delivered` (`✓✓`), `read` (blue `✓✓`) + user read-receipts privacy toggle

## Architecture

- `backend/` — FastAPI + SQLAlchemy (SQLite locally, PostgreSQL in Docker Compose) + WebSockets + `pytest`
- `packages/shared/` — Shared TypeScript types, formatting helpers, and `PulseChatClient`
- `web/` — React + TypeScript + Vite SPA (served behind Nginx in Docker)
- `mobile/` — Expo (React Native + TypeScript) app for iOS, Android, and Expo Web
- `.github/workflows/ci.yml` — Runs backend Ruff + Pytest, web build, mobile typecheck, and builds/pushes Docker images to `ghcr.io`

## Quick Start (Local)

### 1. Backend
```bash
cd backend
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Demo accounts seeded automatically: `alice`, `bob`, `charlie` (password: `password123`).

### 2. Web App
```bash
cd web
npm install
npm run dev
```
Open `http://localhost:5173`.

### 3. Mobile App (Expo)
```bash
cd mobile
npm install
npx expo start
```
On Android emulator, use the default `http://10.0.2.2:8000` API URL; on a physical device, enter your machine's LAN IP (`http://<LAN-IP>:8000`) on the Sign In screen.

## Quick Start (Docker Compose)

```bash
docker compose up --build
```
- Web UI: `http://localhost:3000`
- Backend API: `http://localhost:8000/api/health`
