import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { generateNextBall } from '../services/simulator.js';

export function createMatchRoutes(hub, hooks = {}) {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const matches = await Match.find({}).sort({ updatedAt: -1 }).lean();
      return res.json({ matches });
    } catch (err) {
      console.error('List matches error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const match = await Match.findOne({ matchId: req.params.id }).lean();
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }
      return res.json({ match });
    } catch (err) {
      console.error('Get match error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id/replay/overs', async (req, res) => {
    try {
      const overs = await Ball.aggregate([
        { $match: { matchId: req.params.id } },
        {
          $group: {
            _id: { loop: { $ifNull: ['$loop', 1] }, innings: '$innings', over: '$over' },
            battingTeam: { $first: '$battingTeam' },
            bowlingTeam: { $first: '$bowlingTeam' },
            firstSeq: { $min: '$seq' },
          },
        },
        { $sort: { firstSeq: -1 } },
        { $limit: 100 },
        {
          $project: {
            _id: 0,
            loop: '$_id.loop',
            innings: '$_id.innings',
            over: '$_id.over',
            battingTeam: 1,
            bowlingTeam: 1,
          },
        },
      ]);
      return res.json({ overs });
    } catch (err) {
      console.error('List replay overs error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id/replay/balls', async (req, res) => {
    try {
      const loop = Number(req.query.loop);
      const innings = Number(req.query.innings);
      const over = Number(req.query.over);
      if (![loop, innings, over].every(Number.isInteger) || loop < 1 || innings < 1 || over < 1) {
        return res.status(400).json({ error: 'loop, innings, and over must be positive integers' });
      }

      const balls = await Ball.find({ matchId: req.params.id, loop, innings, over })
        .sort({ seq: 1 })
        .lean();
      return res.json({ balls });
    } catch (err) {
      console.error('Get replay balls error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.get('/:id/balls', async (req, res) => {
    try {
      const sinceRaw = req.query.since;
      const since = sinceRaw !== undefined && sinceRaw !== '' ? Number(sinceRaw) : 0;
      const safeSince = Number.isFinite(since) ? Math.floor(since) : 0;

      const balls = await Ball.find({
        matchId: req.params.id,
        seq: { $gt: safeSince },
      })
        .sort({ seq: 1 })
        .lean();

      return res.json({ balls });
    } catch (err) {
      console.error('Get balls error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Admin-only endpoint to manually advance a match by one ball.
  router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
    try {
      const result = await generateNextBall(req.params.id, hub, hooks);
      if (!result) {
        return res.status(409).json({ error: 'Simulation already in progress for this match' });
      }
      return res.status(201).json(result);
    } catch (err) {
      if (err.message?.includes('not found')) {
        return res.status(404).json({ error: err.message });
      }
      console.error('Simulate ball error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
