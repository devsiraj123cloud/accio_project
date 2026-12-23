import WebSocket from 'ws';

const API_URL = process.env.API_URL || 'http://localhost:4000';
const WS_URL = process.env.WS_URL || 'ws://localhost:4000/ws';
const CLIENT_COUNT = 50;

async function main() {
  const adminRes = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
      password: process.env.ADMIN_PASSWORD || 'admin123',
    }),
  });
  const admin = await adminRes.json();
  if (!admin.token) {
    throw new Error('Failed to log in as admin');
  }

  const sockets = [];
  const receivedAt = new Map();
  let targetSeq = null;

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_URL}?matchId=demo`);
        sockets.push(ws);
        ws.on('open', resolve);
        ws.on('error', reject);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ball' && targetSeq !== null && msg.seq === targetSeq) {
            receivedAt.set(idx, Date.now());
          }
        });
      });
    })
  );

  // Trigger a fresh ball and measure fan-out latency to all 50 connected clients.
  const matchBefore = (await fetch(`${API_URL}/api/matches/demo`).then((r) => r.json())).match;
  targetSeq = (matchBefore.lastSeq || 0) + 1;
  const startedAt = Date.now();

  const simRes = await fetch(`${API_URL}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  const simData = await simRes.json();
  if (simData.ball?.seq) {
    targetSeq = simData.ball.seq;
  }

  const deadline = Date.now() + 3000;
  while (receivedAt.size < CLIENT_COUNT && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
  }

  for (const ws of sockets) ws.close();

  const latencies = [...receivedAt.values()].map((ts) => ts - startedAt);
  const maxLatency = latencies.length > 0 ? Math.max(...latencies) : -1;
  console.log(
    `50-client fan-out: ${receivedAt.size}/${CLIENT_COUNT} received seq=${targetSeq}, max latency=${maxLatency}ms`
  );

  if (receivedAt.size !== CLIENT_COUNT || maxLatency > 1000) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
