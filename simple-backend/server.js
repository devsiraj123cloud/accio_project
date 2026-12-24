// --------------------------------------------------
// SIMPLE KRIKBUZZ BACKEND
// A beginner-friendly version for learning Express.
// Data is stored in arrays, so it resets when the server restarts.
// --------------------------------------------------

import express from "express";
import cors from "cors";

const app = express();
const PORT = 4000;

// Middleware runs before the route handlers.
app.use(cors());
app.use(express.json());

// Our demo match. Later, we can replace this array with MongoDB.
const matches = [
  {
    id: "demo",
    teamA: "India",
    teamB: "Australia",
    status: "live",
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    maxOvers: 20
  }
];

// Every delivery is stored here.
const balls = [];

// Convert legal balls into cricket overs.
// Example: 13 legal balls becomes 2.1 overs.
function getOvers(legalBalls) {
  const completeOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;

  return `${completeOvers}.${ballsInCurrentOver}`;
}

// 1. Check whether the server is running.
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "Simple Krikbuzz backend is running"
  });
});

// 2. Get every match.
app.get("/api/matches", (req, res) => {
  res.json(matches);
});

// 3. Get one match by its id.
app.get("/api/matches/:matchId", (req, res) => {
  const match = matches.find(
    (item) => item.id === req.params.matchId
  );

  if (!match) {
    return res.status(404).json({ error: "Match not found" });
  }

  res.json(match);
});

// 4. Get all deliveries for one match.
app.get("/api/matches/:matchId/balls", (req, res) => {
  const matchBalls = balls.filter(
    (ball) => ball.matchId === req.params.matchId
  );

  res.json(matchBalls);
});

// 5. Generate one delivery and update the score.
app.post("/api/matches/:matchId/simulate", (req, res) => {
  const match = matches.find(
    (item) => item.id === req.params.matchId
  );

  if (!match) {
    return res.status(404).json({ error: "Match not found" });
  }

  const maximumLegalBalls = match.maxOvers * 6;
  const inningsFinished =
    match.wickets >= 10 || match.legalBalls >= maximumLegalBalls;

  if (inningsFinished) {
    match.status = "finished";
    return res.status(400).json({ error: "Innings has finished" });
  }

  // Repeated values make some outcomes more likely than others.
  // "W" means wicket.
  const possibleOutcomes = [0, 0, 0, 1, 1, 2, 2, 4, 4, 6, "W"];
  const outcome = possibleOutcomes[
    Math.floor(Math.random() * possibleOutcomes.length)
  ];

  const isWicket = outcome === "W";
  const runsScored = isWicket ? 0 : outcome;

  // Update the match totals.
  match.runs += runsScored;

  if (isWicket) {
    match.wickets += 1;
  }

  // This simple version generates only legal deliveries.
  match.legalBalls += 1;

  if (match.wickets >= 10 || match.legalBalls >= maximumLegalBalls) {
    match.status = "finished";
  }

  // Save details about this delivery.
  const newBall = {
    matchId: match.id,
    ballNumber: match.legalBalls,
    runs: runsScored,
    wicket: isWicket,
    message: isWicket
      ? "WICKET!"
      : runsScored === 0
        ? "Dot ball"
        : runsScored === 4
          ? "FOUR!"
          : runsScored === 6
            ? "SIX!"
            : `${runsScored} run(s)`
  };

  balls.push(newBall);

  // Return the delivery and the latest scoreboard.
  res.status(201).json({
    ball: newBall,
    score: {
      runs: match.runs,
      wickets: match.wickets,
      legalBalls: match.legalBalls,
      overs: getOvers(match.legalBalls),
      status: match.status
    }
  });
});

// Start the server and wait for incoming requests.
app.listen(PORT, () => {
  console.log(`Simple Krikbuzz backend running at http://localhost:${PORT}`);
});
