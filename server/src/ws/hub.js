import { WebSocketServer, WebSocket } from 'ws';
import { Ball } from '../models/Ball.js';

/**
 * Creates a WebSocket hub attached to the HTTP server at `/ws`.
 *
 * Guarantees for reconnecting clients (`?matchId=<id>&since=<seq>`):
 * 1. Buffers any live messages arriving while historical missed balls are loaded.
 * 2. Sends missed balls strictly in ascending `seq` order.
 * 3. Flushes buffered live messages with `seq > lastSentSeq` before switching to direct live fan-out.
 */
export function createWebSocketHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientsByMatch = new Map(); // matchId -> Set<clientState>

  function addClient(matchId, clientState) {
    if (!clientsByMatch.has(matchId)) {
      clientsByMatch.set(matchId, new Set());
    }
    clientsByMatch.get(matchId).add(clientState);
  }

  function removeClient(matchId, clientState) {
    const set = clientsByMatch.get(matchId);
    if (!set) return;
    set.delete(clientState);
    if (set.size === 0) {
      clientsByMatch.delete(matchId);
    }
  }

  function safeSend(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const parsedSince = hasSince ? Number(sinceParam) : null;
    const sinceSeq = Number.isFinite(parsedSince) ? Math.floor(parsedSince) : null;

    const clientState = {
      ws,
      matchId,
      ready: !hasSince || sinceSeq === null,
      lastSentSeq: sinceSeq !== null ? sinceSeq : -1,
      buffer: [],
    };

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
          if (ball.seq > clientState.lastSentSeq) {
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

        // Flush any live events buffered during the DB query, preserving strict seq order.
        clientState.buffer.sort((a, b) => (a.seq || 0) - (b.seq || 0));
        for (const msg of clientState.buffer) {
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
        clientState.ready = true;
        clientState.buffer = [];
      }
    }

    safeSend(ws, {
      type: 'connected',
      matchId,
      replayedUpTo: clientState.lastSentSeq,
    });
  });

  function broadcast(matchId, payload) {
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
      if (matchId) return clientsByMatch.get(matchId)?.size || 0;
      let total = 0;
      for (const set of clientsByMatch.values()) total += set.size;
      return total;
    },
  };
}
