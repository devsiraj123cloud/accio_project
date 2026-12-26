# Krikbuzz Live

A real-time cricket match centre for following the action ball by ball. Krikbuzz Live combines a live scoreboard, AI commentary, over predictions, fan chat, match Q&A, and replay in a mobile-first web app.

## Features

- Live score, innings summary, and ball-by-ball feed
- Reconnecting WebSocket stream that replays missed deliveries
- Over-run predictions with a leaderboard
- Moderated, rate-limited fan chat
- Match Q&A grounded in recorded match data
- Over replay with playback controls
- Demo match simulator for a continuously updating local match

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | Next.js 15, React 19 |
| Backend | Node.js, Express, WebSocket (`ws`) |
| Database | MongoDB 7, Mongoose |
| AI | Groq with deterministic fallbacks |

## Run locally

### Requirements

- Node.js and npm
- Docker (for the included MongoDB service), or a MongoDB instance
- Optional: an API key for AI-generated commentary and answers

### 1. Start MongoDB

From the project root:

```bash
docker compose up -d
```

### 2. Configure and start the backend

In PowerShell:

```powershell
cd server
Copy-Item .env.example .env
npm install
npm run dev
```

The API runs at `http://localhost:4000`. Edit `server/.env` to add an AI provider key if you want AI-generated responses. The app also has deterministic fallbacks when no provider is configured.

### 3. Configure and start the frontend

Open a second terminal at the project root:

```powershell
cd web
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

## Deploy

See [DEPLOYMENT.md](DEPLOYMENT.md) for the Vercel, Render, MongoDB Atlas, and Upstash setup.

## Demo admin account

The server creates the admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env`. Set a unique password with at least 12 characters before starting the backend. Do not use development credentials in a hosted deployment.

## Useful commands

Run backend unit tests:

```bash
cd server
npm test
```

Run the 50-client WebSocket fan-out check against a running backend:

```bash
cd server
node tests/realtime50.js
```

## API overview

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Check API and database status |
| `POST /api/auth/signup` | Create a fan account |
| `POST /api/auth/login` | Sign in |
| `GET /api/matches` | List matches and scoreboards |
| `GET /api/matches/:id/balls?since=<seq>` | Fetch deliveries after a sequence number |
| `GET /api/matches/:id/replay/overs` | List recorded overs for replay |
| `GET /api/matches/:id/leaderboard` | Get the prediction leaderboard |
| `POST /api/matches/:id/predictions` | Submit an over-run prediction (requires a bearer token) |
| `POST /api/matches/:id/chat` | Send a moderated chat message (requires a bearer token) |
| `POST /api/matches/:id/ask` | Ask a question grounded in match data |
| `POST /api/matches/:id/simulate` | Bowl the next delivery (admin only) |
| `WS /ws?matchId=<id>&since=<seq>` | Receive live balls and replay missed ones |

## Project layout

```text
server/             Express API, WebSocket hub, simulator, and tests
web/                Next.js frontend
docker-compose.yml   Local MongoDB service
```
