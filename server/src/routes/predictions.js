import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { requireAuth } from '../middleware/auth.js';
import { VALID_BUCKETS } from '../utils/predictions.js';
import { getLeaderboard } from '../services/predictions.js';
import { withMatchLock } from '../services/simulator.js';

export function createPredictionRoutes() {
  const router = Router();
  router.post('/:id/predictions', requireAuth, async (req, res) => {
    try {
      const matchId = req.params.id;
      return await withMatchLock(matchId, async () => {
      const { innings, over, bucket } = req.body || {};

      const inningsNum = Number(innings);
      const overNum = Number(over);

      if (!Number.isInteger(inningsNum) || inningsNum < 1 || inningsNum > 2) {
        return res.status(400).json({ error: 'innings must be 1 or 2' });
      }
      if (!Number.isInteger(overNum) || overNum < 1) {
        return res.status(400).json({ error: 'over must be a positive integer (1-based)' });
      }
      if (!VALID_BUCKETS.includes(bucket)) {
        return res.status(400).json({ error: `bucket must be one of: ${VALID_BUCKETS.join(', ')}` });
      }

      const match = await Match.findOne({ matchId }).lean();
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const loop = match.loopCount || 1;

      if (overNum > match.maxOvers) {
        return res.status(400).json({ error: `over cannot exceed ${match.maxOvers} for this match` });
      }

      // Lock if the target innings has already passed.
      if (inningsNum < match.innings) {
        return res.status(409).json({ error: 'Innings already completed; predictions are locked' });
      }

      // Lock once the first ball of that over has been bowled.
      const existingBall = await Ball.exists({
        matchId,
        loop,
        innings: inningsNum,
        over: overNum,
      });
      if (existingBall) {
        return res.status(409).json({ error: 'Over has already started; predictions are locked' });
      }

      const prediction = await Prediction.create({
        matchId,
        loop,
        innings: inningsNum,
        over: overNum,
        userId: req.user.id,
        userName: req.user.name,
        bucket,
      });

      // Guard against the race window where the over started between check and insert.
      const racedBall = await Ball.exists({
        matchId,
        loop,
        innings: inningsNum,
        over: overNum,
      });
      if (racedBall) {
        await Prediction.deleteOne({ _id: prediction._id });
        return res.status(409).json({ error: 'Over started during submission; prediction locked' });
      }

      return res.status(201).json({ prediction });
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: 'You have already predicted for this over' });
      }
      console.error('Create prediction error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id/predictions/me', requireAuth, async (req, res) => {
    try {
      const predictions = await Prediction.find({
        matchId: req.params.id,
        userId: req.user.id,
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      return res.json({ predictions });
    } catch (err) {
      console.error('Get my predictions error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id/leaderboard', async (req, res) => {
    try {
      const leaderboard = await getLeaderboard(req.params.id);
      return res.json({ leaderboard });
    } catch (err) {
      console.error('Leaderboard error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
