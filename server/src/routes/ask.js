
import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { askTheMatch } from '../services/ai.js';
import { createRateLimiter } from '../utils/rateLimit.js';

export function createAskRoutes() {
  const router = Router();

  // Maximum 10 questions per IP address per minute.
  const limiter = createRateLimiter({
    maxEvents: 10,
    windowMs: 60_000,
  });

  router.post('/:id/ask', async (req, res) => {
    try {
      const { question } = req.body || {};

      if (
        typeof question !== 'string' ||
        !question.trim()
      ) {
        return res.status(400).json({
          error: 'A valid question is required',
        });
      }

      const cleanQuestion = question.trim();

      // Prevent excessively large AI requests.
      if (cleanQuestion.length > 500) {
        return res.status(400).json({
          error: 'Question must be 500 characters or fewer',
        });
      }

      // Limit repeated AI requests from the same IP.
      const rateKey = req.ip || req.socket.remoteAddress || 'unknown';
      const rateResult = limiter.check(rateKey);

      if (!rateResult.allowed) {
        const retryAfterSeconds = Math.ceil(
          rateResult.retryAfterMs / 1000
        );

        res.set('Retry-After', String(retryAfterSeconds));

        return res.status(429).json({
          error: 'Too many questions. Please try again later.',
          retryAfterSeconds,
        });
      }

      const match = await Match.findOne({
        matchId: req.params.id,
      }).lean();

      if (!match) {
        return res.status(404).json({
          error: 'Match not found',
        });
      }

      const balls = await Ball.find({
        matchId: match.matchId,
        loop: match.loopCount || 1,
        innings: match.innings,
      })
        .sort({ seq: 1 })
        .lean();

      const result = await askTheMatch(
        match,
        balls,
        cleanQuestion
      );

      console.info(
        `[Ask AI] Response source: ${result.source}`
      );

      return res.json(result);
    } catch (err) {
      console.error('Ask match error:', err);

      return res.status(500).json({
        error: 'Internal server error',
      });
    }
  });

  return router;
}
