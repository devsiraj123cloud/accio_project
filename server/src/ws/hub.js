
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { Ball } from '../models/Ball.js';

const REDIS_CHANNEL = 'krikbuzz:websocket:events';

export function createWebSocketHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientsByMatch = new Map();

  // Each backend instance has a unique ID to prevent receiving its own events.
  const instanceId = randomUUID();

  let publisher = null;
  let subscriber = null;

  const redisUrl = process.env.REDIS_URL;

  if (redisUrl) {
    publisher = new Redis(redisUrl);
    subscriber = new Redis(redisUrl);

    publisher.on('error', (err) => {
      console.error('Redis publisher error:', err.message);
    });

    subscriber.on('error', (err) => {
      console.error('Redis subscriber error:', err.message);
    });

    subscriber.subscribe(REDIS_CHANNEL).catch((err) => {
      console.error('Redis subscription error:', err.message);
    });

    subscriber.on('message', (channel, rawMessage) => {
      if (channel !== REDIS_CHANNEL) return;

      try {
        const event = JSON.parse(rawMessage);

        // Ignore events published by this same backend instance.
        if (event.origin === instanceId) return;

        if (
          typeof event.matchId !== 'string' ||
          !event.payload ||
          typeof event.payload !== 'object'
        ) {
          return;
        }

        // Forward remote events locally without publishing them again.
        broadcastLocal(event.matchId, event.payload);
      } catch (err) {
        console.error('Invalid Redis WebSocket event:', err.message);
      }
    });

    console.log('Redis Pub/Sub enabled for WebSocket hub');
  } else {
    console.warn(
      'REDIS_URL is missing. WebSocket events will remain local to this instance.'
    );
  }

  function addClient(matchId, clientState) {
    if (!clientsByMatch.has(matchId)) {
      clientsByMatch.set(matchId, new Set());
    }

    clientsByMatch.get(matchId).add(clientState);
  }

  function removeClient(matchId, clientState) {
    const clients = clientsByMatch.get(matchId);

    if (!clients) return;

    clients.delete(clientState);

    if (clients.size === 0) {
      clientsByMatch.delete(matchId);
    }
  }

  function safeSend(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return;

    try {
      ws.send(JSON.stringify(payload));
    } catch (err) {
      console.error('WebSocket send error:', err.message);
    }
  }

  /**
   * Sends an event only to clients connected to this instance.
   * This function never publishes to Redis.
   */
  function broadcastLocal(matchId, payload) {
    const clients = clientsByMatch.get(matchId);

    if (!clients || clients.size === 0) return;

    for (const clientState of clients) {
      if (!clientState.ready) {
        clientState.buffer.push(payload);
        continue;
      }

      if (payload.type === 'ball') {
        if (payload.seq > clientState.lastSentSeq) {
          safeSend(clientState.ws, payload);
          clientState.lastSentSeq = payload.seq;
        }
      } else {
        safeSend(clientState.ws, payload);
      }
    }
  }

  /**
   * Publishes to Redis and broadcasts locally.
   */
  function broadcast(matchId, payload) {
    // Always broadcast locally, even if Redis is unavailable.
    broadcastLocal(matchId, payload);

    if (!publisher) return;

    const event = {
      origin: instanceId,
      matchId,
      payload,
    };

    publisher.publish(
      REDIS_CHANNEL,
      JSON.stringify(event)
    ).catch((err) => {
      console.error('Redis publish error:', err.message);
    });
  }

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');

    const matchId = url.searchParams.get('matchId') || 'demo';

    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';

    const parsedSince = hasSince ? Number(sinceParam) : null;

    const sinceSeq =
      Number.isSafeInteger(parsedSince) && parsedSince >= 0
        ? parsedSince
        : null;

    const clientState = {
      ws,
      matchId,
      ready: !hasSince || sinceSeq === null,
      lastSentSeq: sinceSeq !== null ? sinceSeq : -1,
      buffer: [],
    };

    // Register before replay so live events are buffered during the DB query.
    addClient(matchId, clientState);

    ws.on('close', () => {
      removeClient(matchId, clientState);
    });

    ws.on('error', () => {
      removeClient(matchId, clientState);
    });

    if (!clientState.ready) {
      try {
        const missedBalls = await Ball.find({
          matchId,
          seq: { $gt: sinceSeq },
        })
          .sort({ seq: 1 })
          .lean();

        for (const ball of missedBalls) {
          if (
            ws.readyState === WebSocket.OPEN &&
            ball.seq > clientState.lastSentSeq
          ) {
            safeSend(ws, {
              type: 'ball',
              seq: ball.seq,
              matchId,
              replay: true,
              ball,
              score: ball.score,
            });

            clientState.lastSentSeq = ball.seq;
          }
        }

        // Flush live events received while historical balls were loading.
        clientState.buffer.sort(
          (a, b) => (a.seq || 0) - (b.seq || 0)
        );

        for (const msg of clientState.buffer) {
          if (ws.readyState !== WebSocket.OPEN) break;

          if (msg.type === 'ball') {
            if (msg.seq > clientState.lastSentSeq) {
              safeSend(ws, msg);
              clientState.lastSentSeq = msg.seq;
            }
          } else {
            safeSend(ws, msg);
          }
        }

        clientState.buffer = [];
        clientState.ready = true;
      } catch (err) {
        console.error('WebSocket replay error:', err.message);

        // Keep buffered events rather than silently discarding them.
        clientState.ready = true;

        for (const msg of clientState.buffer) {
          if (ws.readyState !== WebSocket.OPEN) break;

          if (
            msg.type !== 'ball' ||
            msg.seq > clientState.lastSentSeq
          ) {
            safeSend(ws, msg);

            if (msg.type === 'ball') {
              clientState.lastSentSeq = msg.seq;
            }
          }
        }

        clientState.buffer = [];
      }
    }

    safeSend(ws, {
      type: 'connected',
      matchId,
      replayedUpTo: clientState.lastSentSeq,
    });
  });

  return {
    wss,

    broadcast,

    broadcastBall(matchId, ballDoc) {
      broadcast(matchId, {
        type: 'ball',
        seq: ballDoc.seq,
        matchId,
        ball: ballDoc,
        score: ballDoc.score,
      });
    },

    getClientCount(matchId) {
      if (matchId) {
        return clientsByMatch.get(matchId)?.size || 0;
      }

      let total = 0;

      for (const clients of clientsByMatch.values()) {
        total += clients.size;
      }

      return total;
    },

    async close() {
      if (subscriber) {
        await subscriber.quit();
      }

      if (publisher) {
        await publisher.quit();
      }

      wss.close();
    },
  };
}
