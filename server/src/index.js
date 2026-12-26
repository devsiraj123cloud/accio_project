import 'dotenv/config';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import authRoutes from './routes/auth.js';
import { createMatchRoutes } from './routes/matches.js';
import { createPredictionRoutes } from './routes/predictions.js';
import { createChatRoutes } from './routes/chat.js';
import { createAskRoutes } from './routes/ask.js';
import { seedAdminIfNeeded } from './utils/seedAdmin.js';
import { createWebSocketHub } from './ws/hub.js';
import { startDemoSimulator } from './services/simulator.js';
import { scoreOverIfCompleted } from './services/predictions.js';
import { generateInningsSummary } from './services/ai.js';
import { enqueueCommentary } from './services/commentaryQueue.js';

export function createApp(hub = null, hooks = {}) {
  const app = express();

  app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const dbState = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
    res.status(dbState === 'connected' ? 200 : 503).json({
      status: dbState === 'connected' ? 'ok' : 'unavailable',
      db: dbState,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', createMatchRoutes(hub, hooks));
  app.use('/api/matches', createPredictionRoutes());
  app.use('/api/matches', createChatRoutes(hub));
  app.use('/api/matches', createAskRoutes());

  return app;
}

async function start() {
  const port = Number(process.env.PORT || 4000);
  try {
    await connectDB();
    console.log('Connected to MongoDB');
    await seedAdminIfNeeded();
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      throw err;
    }
    console.warn('MongoDB not connected yet (starting server anyway):', err.message);
  }

  const server = http.createServer();
  const hub = createWebSocketHub(server);
  const hooks = {
    async onBall(ballDoc, match, meta) {
      await scoreOverIfCompleted(ballDoc, hub, meta);
      // Fire-and-forget commentary & innings summary so the live feed is never blocked.
      enqueueCommentary(ballDoc, hub);
      if (meta?.ballJustEndedInnings) {
        generateInningsSummary(ballDoc, match, hub).catch((err) => {
          console.error('Innings summary error:', err.message);
        });
      }
    },
  };
  const app = createApp(hub, hooks);
  server.on('request', app);

  server.listen(port, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${port}`);
    if (
  mongoose.connection.readyState === 1 &&
  process.env.START_DEMO_SIMULATOR !== 'false'
) {
  startDemoSimulator(hub, hooks);
  console.log('Demo simulator enabled on this instance');
} else if (process.env.START_DEMO_SIMULATOR === 'false') {
  console.log('Demo simulator disabled on this instance');
}
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start();
}
