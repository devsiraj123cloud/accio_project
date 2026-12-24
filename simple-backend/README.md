# Krikbuzz — Beginner-Friendly Backend

This folder is a small learning version of the backend in the main project. The original backend is not changed.

## Why is this version simpler?

The original backend uses several separate files, MongoDB, WebSockets, authentication, background jobs, and other services.

This learning version starts with the basic ideas:
- One Express server file.
- A small array containing one demo match.
- A second array containing ball-by-ball records.
- Simple API routes.
- A simple endpoint that generates one delivery.

**Important:** This is an educational version, not a complete replacement for the original application. It does not include login, MongoDB persistence, WebSockets, predictions, chat, AI commentary, or the full cricket rules. Data resets when the server restarts.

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

The server runs at:

```
http://localhost:4000
```

## 3. Try the APIs

You can use a browser for GET requests, or Postman/Thunder Client for all requests.

| Method | URL | What it does |
|---|---|---|
| GET | `/api/health` | Checks whether the server is running |
| GET | `/api/matches` | Returns all matches |
| GET | `/api/matches/demo` | Returns the demo match |
| GET | `/api/matches/demo/balls` | Returns deliveries recorded so far |
| POST | `/api/matches/demo/simulate` | Generates one delivery and updates the score |

For the POST request, no request body is required.

## 4. Understand the request flow

For example, when you send:

`POST /api/matches/demo/simulate`

1. Express receives the request.
2. The code finds the match whose id is `demo`.
3. It randomly chooses the runs for this delivery.
4. It updates the match score.
5. It creates a ball record and stores it in the `balls` array.
6. It sends the new ball and updated score back as JSON.

## 5. Read the code in this order

1. Create the Express app.
2. Read the middleware lines.
3. Understand the `matches` and `balls` arrays.
4. Read the health-check route.
5. Read the GET match routes.
6. Read the POST simulate route.
7. Finally, understand `app.listen()`.

The goal is to understand how a request enters the backend, how the code processes it, and how a response is returned.
