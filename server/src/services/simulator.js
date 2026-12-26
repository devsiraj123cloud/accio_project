
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { formatOvers, computeRunRate } from '../utils/scoreboard.js';

const TEAMS = {
  India: {
    batters: [
      'Rohit Sharma',
      'Shubman Gill',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'KL Rahul',
      'Jasprit Bumrah',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Mohammed Siraj',
      'Arshdeep Singh',
      'Kuldeep Yadav',
      'Hardik Pandya',
    ],
  },
  Australia: {
    batters: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Alex Carey',
      'Pat Cummins',
    ],
    bowlers: [
      'Mitchell Starc',
      'Pat Cummins',
      'Josh Hazlewood',
      'Adam Zampa',
      'Glenn Maxwell',
    ],
  },
};

const matchLocks = new Map();

/**
 * Serialize simulator and prediction operations for one match
 * within this Node.js process.
 */
export async function withMatchLock(matchId, operation) {
  const previous = matchLocks.get(matchId) || Promise.resolve();

  let release;

  const current = new Promise((resolve) => {
    release = resolve;
  });

  const queued = previous.then(() => current);
  matchLocks.set(matchId, queued);

  await previous;

  try {
    return await operation();
  } finally {
    release();

    if (matchLocks.get(matchId) === queued) {
      matchLocks.delete(matchId);
    }
  }
}

function pickWeightedOutcome() {
  const r = Math.random();

  if (r < 0.05) {
    return {
      extraType: 'wide',
      legal: false,
      runs: 1,
      batsmanRuns: 0,
      extras: 1,
      wicket: false,
    };
  }

  if (r < 0.08) {
    return {
      extraType: 'no-ball',
      legal: false,
      runs: 1,
      batsmanRuns: 0,
      extras: 1,
      wicket: false,
    };
  }

  if (r < 0.16) {
    const types = ['bowled', 'caught', 'lbw', 'run-out'];

    return {
      extraType: null,
      legal: true,
      runs: 0,
      batsmanRuns: 0,
      extras: 0,
      wicket: true,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }

  if (r < 0.38) {
    return {
      extraType: null,
      legal: true,
      runs: 0,
      batsmanRuns: 0,
      extras: 0,
      wicket: false,
    };
  }

  if (r < 0.66) {
    return {
      extraType: null,
      legal: true,
      runs: 1,
      batsmanRuns: 1,
      extras: 0,
      wicket: false,
    };
  }

  if (r < 0.78) {
    return {
      extraType: null,
      legal: true,
      runs: 2,
      batsmanRuns: 2,
      extras: 0,
      wicket: false,
    };
  }

  if (r < 0.91) {
    return {
      extraType: null,
      legal: true,
      runs: 4,
      batsmanRuns: 4,
      extras: 0,
      wicket: false,
    };
  }

  return {
    extraType: null,
    legal: true,
    runs: 6,
    batsmanRuns: 6,
    extras: 0,
    wicket: false,
  };
}

/**
 * Ensures the always-live demo match exists in MongoDB.
 */
export async function ensureDemoMatch() {
  let match = await Match.findOne({ matchId: 'demo' });

  if (!match) {
    try {
      match = await Match.create({
        matchId: 'demo',
        title: 'India vs Australia (Live Demo)',
        teams: {
          home: 'India',
          away: 'Australia',
        },
        maxOvers: 5,
        status: 'live',
        innings: 1,
        lastSeq: 0,
        loopCount: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        score: {
          innings: 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          overs: '0.0',
          runRate: 0,
          target: null,
        },
      });
    } catch (error) {
      // Multiple server instances can initialize at the same time.
      if (error.code !== 11000) throw error;
      match = await Match.findOne({ matchId: 'demo' });
      if (!match) throw error;
    }

    console.log('Ensured demo match: demo (India vs Australia)');
  }

  return match;
}

/**
 * Generates and persists the next ball for a match.
 *
 * Sequence generation and match updates are serialized within
 * this process. If saving the match fails after creating a ball,
 * the newly created ball is removed as a compensating rollback.
 */
export async function generateNextBall(matchId, hub, hooks = {}) {
  return withMatchLock(matchId, async () => {
    const match = await Match.findOne({ matchId });

    if (!match) {
      throw new Error(`Match "${matchId}" not found`);
    }

    const maxLegalBalls = match.maxOvers * 6;

    let currentInnings = match.innings;
    let currentLoop = match.loopCount || 1;

    let battingTeam = match.battingTeam;
    let bowlingTeam = match.bowlingTeam;

    let runs = match.score?.runs || 0;
    let wickets = match.score?.wickets || 0;
    let legalBalls = match.score?.legalBalls || 0;
    let target = match.score?.target ?? null;

    // Transition to the next innings or demo loop when required.
    const inningsEnded =
      legalBalls >= maxLegalBalls ||
      wickets >= 10 ||
      (target !== null && runs >= target);

    if (inningsEnded) {
      if (currentInnings === 1) {
        currentInnings = 2;
        target = runs + 1;

        battingTeam = match.teams.away;
        bowlingTeam = match.teams.home;
      } else {
        currentLoop += 1;
        currentInnings = 1;
        target = null;

        battingTeam = match.teams.home;
        bowlingTeam = match.teams.away;
      }

      runs = 0;
      wickets = 0;
      legalBalls = 0;
    }

    // Reconcile the counter with persisted balls, then reserve the next
    // sequence atomically so separate Node.js instances cannot collide.
    const latestBall = await Ball.findOne({ matchId })
      .sort({ seq: -1 })
      .select('seq')
      .lean();

    const latestSeq = Math.max(
      match.lastSeq || 0,
      latestBall?.seq || 0
    );

    await Match.updateOne(
      { matchId },
      { $max: { lastSeq: latestSeq } }
    );

    const reservedMatch = await Match.findOneAndUpdate(
      { matchId },
      { $inc: { lastSeq: 1 } },
      { new: true, projection: { lastSeq: 1 } }
    ).lean();

    if (!reservedMatch) {
      throw new Error(`Match "${matchId}" not found`);
    }

    const nextSeq = reservedMatch.lastSeq;

    const outcome = pickWeightedOutcome();

    const overBeforeBall = Math.floor(legalBalls / 6) + 1;
    const ballInOver = (legalBalls % 6) + 1;

    const battingRoster =
      TEAMS[battingTeam]?.batters || TEAMS.India.batters;

    const bowlingRoster =
      TEAMS[bowlingTeam]?.bowlers || TEAMS.Australia.bowlers;

    const batter = battingRoster[
      Math.min(wickets, battingRoster.length - 1)
    ];

    const bowler =
      bowlingRoster[(overBeforeBall - 1) % bowlingRoster.length];

    // Calculate the updated score.
    runs += outcome.runs;

    if (outcome.wicket) {
      wickets += 1;
    }

    if (outcome.legal) {
      legalBalls += 1;
    }

    const overs = formatOvers(legalBalls);
    const runRate = computeRunRate(runs, legalBalls);

    const scoreSnapshot = {
      innings: currentInnings,
      runs,
      wickets,
      legalBalls,
      overs,
      runRate,
      target,
    };

    const ballData = {
      matchId,
      seq: nextSeq,
      loop: currentLoop,
      innings: currentInnings,
      over: overBeforeBall,
      ballInOver,
      displayOver: outcome.legal
        ? overs
        : formatOvers(legalBalls),
      legal: outcome.legal,
      extraType: outcome.extraType,
      runs: outcome.runs,
      batsmanRuns: outcome.batsmanRuns,
      extras: outcome.extras,
      wicket: outcome.wicket,
      wicketType: outcome.wicketType || null,
      batter,
      bowler,
      battingTeam,
      bowlingTeam,
      commentary: '',
      score: scoreSnapshot,
      timestamp: new Date(),
    };

    let ballDoc;
    let ballJustEndedInnings;

    try {
      // Create the ball first.
      ballDoc = await Ball.create(ballData);

      // Update match state and sequence together in one document save.
      match.lastSeq = nextSeq;
      match.loopCount = currentLoop;
      match.innings = currentInnings;
      match.battingTeam = battingTeam;
      match.bowlingTeam = bowlingTeam;
      match.score = scoreSnapshot;

      ballJustEndedInnings =
        legalBalls >= maxLegalBalls ||
        wickets >= 10 ||
        (target !== null && runs >= target);

      if (ballJustEndedInnings) {
        match.inningsHistory.push({
          loop: currentLoop,
          innings: currentInnings,
          battingTeam,
          bowlingTeam,
          runs,
          wickets,
          legalBalls,
          overs,
          runRate,
          summary: '',
          highlights: [],
        });
      }

      await match.save();
    } catch (error) {
      // Remove the newly created ball if the match save failed.
      if (ballDoc) {
        try {
          await Ball.deleteOne({ _id: ballDoc._id });
        } catch (rollbackError) {
          console.error(
            `Failed to roll back ball ${nextSeq}:`,
            rollbackError.message
          );
        }
      }

      throw error;
    }

    // Broadcast only after both database writes succeed.
    if (hub) {
      hub.broadcastBall(matchId, ballDoc.toObject());
    }

    // Run commentary and prediction hooks asynchronously.
    if (hooks.onBall) {
      Promise.resolve(
        hooks.onBall(ballDoc, match, { ballJustEndedInnings })
      ).catch((err) => {
        console.error('onBall hook error:', err.message);
      });
    }

    return {
      ball: ballDoc.toObject(),
      score: scoreSnapshot,
    };
  });
}

/**
 * Starts the background ball simulator for the demo match.
 */
export function startDemoSimulator(hub, hooks = {}) {
  const intervalMs = Math.min(
    3000,
    Math.max(500, Number(process.env.DEMO_INTERVAL_MS || 2500))
  );

  let timer = null;
  let stopped = false;

  ensureDemoMatch()
    .then(() => {
      if (stopped) return;
      console.log(
        `Starting demo ball simulator every ${intervalMs}ms`
      );
      timer = setInterval(() => {
        generateNextBall('demo', hub, hooks).catch((err) => {
          console.error('Simulator tick error:', err.message);
        });
      }, intervalMs);
    })
    .catch((err) => {
      console.error(
        'Failed to ensure demo match:',
        err.message
      );
    });

  return {
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
    },
  };
}
