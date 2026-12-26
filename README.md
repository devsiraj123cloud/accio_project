# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre with live scoring, ball-by-ball commentary, predictions, leaderboard, fan chat, match Q&A, and innings summaries.

## Features

- Live scoreboard and persisted ball-by-ball feed
- WebSocket updates with reconnect replay
- Over-run predictions and leaderboard
- Authenticated, rate-limited fan chat with AI moderation
- Match Q&A grounded in recorded match data
- Ball-by-ball AI commentary and innings summaries with exactly three highlights
- Over replay and demo match simulator

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | Next.js 15, React 19 |
| Backend | Node.js, Express, WebSocket (ws) |
| Database | MongoDB, Mongoose |
| Cross-instance events | Redis Pub/Sub with ioredis |
| AI | Gemini for commentary, summaries, and chat moderation; Groq for Ask the Match |
| Hosting | Vercel (frontend), Render (backend) |

## Run locally

Requirements: Node.js, npm, and MongoDB (local or hosted). Redis is required when testing cross-instance WebSocket fanout.

From the project root:

```bash
docker compose up -d
```

Configure the backend:

```powershell
cd server
Copy-Item .env.example .env
npm install
npm run dev
```

Configure the frontend in a second terminal:

```powershell
cd web
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Set real credentials and provider model IDs in server/.env; never commit that file. The backend uses deterministic, match-fact-based fallbacks for commentary and summaries when Gemini is unavailable. Chat moderation fails closed when Gemini moderation is unavailable.

## Environment variables

See server/.env.example for the variable names. Production secrets belong in the hosting provider's environment settings, not in Git.

- GEMINI_API_KEY: Gemini API key.
- GEMINI_COMMENTARY_MODEL: model ID used for batched ball commentary.
- GEMINI_SUMMARY_MODEL: model ID used for innings summaries.
- MODERATION_MODEL: Gemini model ID used for chat moderation.
- GROQ_API_KEY and LLM_ASK_MODEL: Groq credentials/model for Ask the Match.
- MONGODB_URI, REDIS_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, CORS_ORIGIN: backend configuration.
- START_DEMO_SIMULATOR: enable or disable the demo simulator.

## Tests

Run backend tests:

```bash
cd server
npm test
```

Run the 50-client WebSocket fanout check against a running backend:

```bash
node tests/realtime50.js
```

Run the Redis two-instance check with Redis configured:

```bash
node tests/redis-two-instance.js
```

## API overview

| Endpoint | Purpose |
| --- | --- |
| GET /api/health | API and database health |
| POST /api/auth/signup | Create a fan account |
| POST /api/auth/login | Sign in |
| GET /api/matches | List matches |
| GET /api/matches/:id/balls?since=seq | Fetch balls after a sequence |
| GET /api/matches/:id/replay/overs | List replayable overs |
| GET /api/matches/:id/leaderboard | Prediction leaderboard |
| POST /api/matches/:id/predictions | Submit a prediction (bearer token required) |
| POST /api/matches/:id/chat | Send moderated chat (bearer token required) |
| POST /api/matches/:id/ask | Ask a match-grounded question |
| POST /api/matches/:id/simulate | Bowl the next delivery (admin only) |
| WS /ws?matchId=id&since=seq | Live updates and missed-ball replay |

## Project layout

```text
server/             Express API, MongoDB models, AI services, WebSocket hub
web/                Next.js frontend
docker-compose.yml  Local service configuration
README.md           Setup, features, tests, and API overview
ARCHITECTURE.md     System design, data flow, and trade-offs
```
