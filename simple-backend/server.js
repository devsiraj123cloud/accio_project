// --------------------------------------------------
// SIMPLE KRIKBUZZ BACKEND
// This version is written for learning.
// It keeps data in arrays instead of using MongoDB.
// When you restart the server, the demo data resets.
// --------------------------------------------------

import express from "express";
import cors from "cors";

const app = express();
const PORT = 4000;

// Middleware: allow frontend requests and read JSON request bodies.
app.use(cors());
app.use(express.json());

// Demo match data.
// In the original project, this information is stored in MongoDB.
const matches = [
  {
    id: "demo",
    teamA: "India",
    teamB: "Australia",
    status: "live",
    runs: 0,
    wickets: 0,
    ballsBowled: 0
  }
];

// Store every generated delivery here.
const balls = [];

// 1. Health check: tells us whether the server is running.
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "Simple Krikbuzz backend is running"
  });
});

// 2. Get all matches.
app.get("/api/matches", (req, res) => {
  res.json(matches);
});

// 3. Get one match using its id.
app.get("/api/matches/:matchId", (req, res) => {
  const match = matches.find(
    (item) => item.id === req.params.matchId
  );

  if (!match) {
    return res.status(404).json({ error: "Match not found" });
  }

  res.json(match);
});

// 4. Get all ball-by-ball records for a match.
app.get("/api/matches/:matchId/balls", (req, res) => {
  const matchBalls = balls.filter(
    (ball) => ball.matchId === req.params.matchId
  );

  res.json(matchBalls);
});

// 5. Generate one demo delivery.
// This is a deliberately small version of the original simulator.
app.post("/api/matches/:matchId/simulate", (req, res) => {
  const match = matches.find(
    (item) => item.id === req.params.matchId
  );

  if (!match) {
    return res.status(404).json({ error: "Match not found" });
  }

  if (match.wickets >= 10 || match.ballsBowled >= 120) {
    return res.status(400).json({ error: "Innings has finished" });
  }

  // Pick a simple random outcome: 0, 1, 2, 3, 4, or 6 runs.
  const possibleRuns = [0, 1, 2, 3, 4, 6];
  const runsScored = possibleRuns[
    Math.floor(Math.random() * possibleRuns.length)
  ];

  // Update the match score.
  match.runs += runsScored;
  match.ballsBowled += 1;

  // Create a record for this delivery.
  const newBall = {
    matchId: match.id,
    ballNumber: match.ballsBowled,
    runs: runsScored,
    message: runsScored === 0
      ? "Dot ball"
      : runsScored === 4
        ? "FOUR!"
        : runsScored === 6
          ? "SIX!"
          : `${runsScored} run(s)`
  };

  // Save the delivery in our array.
  balls.push(newBall);

  // Send the updated delivery and score to the client.
  res.status(201).json({
    ball: newBall,
    score: {
      runs: match.runs,
      wickets: match.wickets,
      ballsBowled: match.ballsBowled
    }
  });
});

// Start listening for requests.
app.listen(PORT, () => {
  console.log(`Simple Krikbuzz backend running at http://localhost:${PORT}`);
});
