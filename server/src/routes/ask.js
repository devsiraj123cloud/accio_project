import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { askTheMatch } from '../services/ai.js';

export function createAskRoutes() {
  const router = Router();

  router.post('/:id/ask', async (req, res) => {
    try {
      const { question } = req.body || {};
      if (!question || typeof question !== 'string' || !question.trim()) {
        return res.status(400).json({ error: 'question is required' });
      }

      const match = await Match.findOne({ matchId: req.params.id }).lean();
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const balls = await Ball.find({
        matchId: match.matchId,
        loop: match.loopCount || 1,
        innings: match.innings,
      })
        .sort({ seq: 1 })
        .lean();

      const result = await askTheMatch(match, balls, question.trim());
      console.info(`[Ask AI] Response source: ${result.source}`);
      return res.json(result);
    } catch (err) {
      console.error('Ask match error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
