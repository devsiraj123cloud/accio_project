# Krikbuzz — Beginner-Friendly Backend

This folder contains a small learning version of the original backend. The original application remains unchanged.

## Why is this version simpler?

The original backend uses multiple files, MongoDB, WebSockets, authentication, background jobs, and several services.

This version starts with:
- One Express server file.
- JavaScript arrays for demo match and ball data.
- Simple API routes.
- A small cricket simulator.
- Clear comments and beginner-friendly variable names.

**Limitations:** This is a learning version, not yet a complete replacement. It does not include login, MongoDB persistence, WebSockets, predictions, chat, AI commentary, extras such as wides/no-balls, or a complete multi-innings match. Data resets when the server restarts.

## 1. Install

Open a terminal in this folder:

```bash
cd simple-backend
npm install
```

## 2. Start the server

```bash
npm run dev
```

The server runs at `http://localhost:4000`.

## 3. Try the APIs

Use a browser for GET requests, or Postman/Thunder Client for all requests.

| Method | URL | What it does |
|---|---|---|
| GET | `/api/health` | Checks whether the server is running |
| GET | `/api/matches` | Returns all matches |
| GET | `/api/matches/demo` | Returns the demo match |
| GET | `/api/matches/demo/balls` | Returns all generated deliveries |
| POST | `/api/matches/demo/simulate` | Generates one delivery and updates the score |

The POST request does not need a request body. Send it repeatedly to simulate more deliveries.

## 4. What happens when we simulate a delivery?

For `POST /api/matches/demo/simulate`:

1. Express receives the request.
2. The code finds the match with id `demo`.
3. It checks whether the innings has finished.
4. It randomly selects runs or a wicket.
5. It updates the match score.
6. It saves a delivery record in the `balls` array.
7. It sends the new delivery and updated score as JSON.

This simple simulator counts only legal balls. It does not yet simulate wides or no-balls.

## 5. Understand the code in this order

1. `express()` creates the server application.
2. Middleware prepares incoming requests.
3. `matches` and `balls` store our demo data.
4. `getOvers()` converts legal balls into cricket overs.
5. GET routes return match information.
6. The POST simulate route generates a delivery.
7. `app.listen()` starts the server.

The goal is to understand how a request enters the backend, how the code processes it, and how a response is returned.
