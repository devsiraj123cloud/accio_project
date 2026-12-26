import { Router } from 'express';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../utils/rateLimit.js';
import { moderateMessage } from '../services/moderation.js';

export function createChatRoutes(hub = null) {
  const router = Router();
  const limiter = createRateLimiter({ maxEvents: 5, windowMs: 10_000 });

  router.get('/:id/chat', async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
      const docs = await ChatMessage.find({ matchId: req.params.id })
        .sort({ timestamp: -1 })
        .limit(limit)
        .lean();

      return res.json({ messages: docs.reverse() });
    } catch (err) {
      console.error('Get chat error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/:id/chat', requireAuth, async (req, res) => {
    try {
      const matchId = req.params.id;
      const { text } = req.body || {};

      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Chat message text is required' });
      }
      const cleanText = text.trim();
      if (cleanText.length > 300) {
        return res.status(400).json({ error: 'Message must be 300 characters or fewer' });
      }

      const rateKey = `${matchId}:${req.user.id}`;
      const rateResult = limiter.check(rateKey);
      if (!rateResult.allowed) {
        return res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds',
          retryAfterMs: rateResult.retryAfterMs,
        });
      }

      const mod = await moderateMessage(cleanText);

// Moderation provider unavailable or returned an invalid response.
      if (mod.allowed === null) {
         res.set('Retry-After', '5');
         return res.status(503).json({
          error: 'Chat moderation is temporarily unavailable. Please try again.',
          reason: mod.reason,
         });
       }
      
      if (mod.allowed === false) {
        return res.status(422).json({
          error: 'Message blocked by moderation',
          reason: mod.reason,
       });
     }
      const message = await ChatMessage.create({
        matchId,
        userId: req.user.id,
        userName: req.user.name,
        text: cleanText,
        timestamp: new Date(),
      });

      const payload = message.toObject();
      if (hub) {
        hub.broadcast(matchId, {
          type: 'chat',
          matchId,
          message: payload,
        });
      }

      return res.status(201).json({ message: payload });
    } catch (err) {
      console.error('Post chat error:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
