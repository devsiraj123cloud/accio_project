import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { getBucketForRuns, scorePrediction } from '../utils/predictions.js';

/**
 * Computes the aggregated leaderboard for a match sorted by points descending.
 */
export async function getLeaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: '$userId',
        name: { $first: '$userName' },
        points: { $sum: '$pointsAwarded' },
        correct: {
          $sum: {
            $cond: [{ $eq: ['$pointsAwarded', 10] }, 1, 0],
          },
        },
        predictions: { $sum: 1 },
        scoredCount: {
          $sum: {
            $cond: ['$scored', 1, 0],
          },
        },
      },
    },
    { $sort: { points: -1, correct: -1, name: 1 } },
    {
      $project: {
        _id: 0,
        userId: { $toString: '$_id' },
        name: 1,
        points: 1,
        correct: 1,
        predictions: 1,
        scoredCount: 1,
      },
    },
  ]);

  return rows;
}

/**
 * Scores all pending predictions for an over once that over finishes
 * (either its 6th legal ball is bowled or the innings ends early).
 */
export async function scoreOverIfCompleted(ballDoc, hub, { ballJustEndedInnings = false } = {}) {
  const isEndOfOver =
    (ballDoc.legal && ballDoc.score?.legalBalls > 0 && ballDoc.score.legalBalls % 6 === 0) ||
    ballJustEndedInnings;

  if (!isEndOfOver) return null;

  const { matchId, loop, innings, over } = ballDoc;

  const overBalls = await Ball.find({ matchId, loop, innings, over }).lean();
  const actualRuns = overBalls.reduce((sum, b) => sum + (b.runs || 0), 0);
  const actualBucket = getBucketForRuns(actualRuns);

  const pending = await Prediction.find({ matchId, loop, innings, over, scored: false });
  if (pending.length === 0) {
    return { actualRuns, actualBucket, scoredCount: 0 };
  }

  for (const pred of pending) {
    const { points } = scorePrediction(pred.bucket, actualRuns);
    pred.scored = true;
    pred.actualRuns = actualRuns;
    pred.actualBucket = actualBucket;
    pred.pointsAwarded = points;
    await pred.save();
  }

  const leaderboard = await getLeaderboard(matchId);

  if (hub) {
    hub.broadcast(matchId, {
      type: 'leaderboard',
      matchId,
      innings,
      over,
      actualRuns,
      actualBucket,
      leaderboard,
    });
  }

  return { actualRuns, actualBucket, scoredCount: pending.length, leaderboard };
}
