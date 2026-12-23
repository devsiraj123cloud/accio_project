import test from 'node:test';
import assert from 'node:assert/strict';
import { Ball } from '../src/models/Ball.js';
import { enqueueCommentary } from '../src/services/commentaryQueue.js';

const providerEnvKeys = [
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'HF_MODEL',
  'GROQ_API_KEY',
  'GROK_API_KEY',
  'XAI_API_KEY',
  'HF_TOKEN',
  'HUGGINGFACE_API_KEY',
];

function makeBall(seq) {
  return {
    _id: `ball-${seq}`,
    matchId: 'demo',
    seq,
    displayOver: `0.${seq}`,
    bowler: 'B. Bowler',
    batter: 'A. Player',
    battingTeam: 'Falcons',
    bowlingTeam: 'Tigers',
    runs: 1,
    batsmanRuns: 1,
    wicket: false,
    score: { runs: seq, wickets: 0 },
  };
}

test('batches three ball commentaries into one model request', async () => {
  const originalEnv = Object.fromEntries(
    providerEnvKeys.map((key) => [key, process.env[key]])
  );
  const originalFetch = globalThis.fetch;
  const originalUpdateOne = Ball.updateOne;
  const broadcasts = [];
  let requestCount = 0;
  let finishBroadcasts;
  let timeout;

  for (const key of providerEnvKeys) delete process.env[key];
  process.env.LLM_API_KEY = 'test-key';
  process.env.LLM_BASE_URL = 'https://llm.example.test/v1/chat/completions';
  globalThis.fetch = async (_url, options) => {
    requestCount += 1;
    const request = JSON.parse(options.body);
    const { balls } = JSON.parse(request.messages[1].content);
    assert.equal(balls.length, 3);

    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                commentaries: balls.map(({ seq }) => ({
                  seq,
                  commentary: `AI commentary for ball ${seq}.`,
                })),
              }),
            },
          },
        ],
      }),
    };
  };
  Ball.updateOne = async () => ({ acknowledged: true });

  const allBroadcasts = new Promise((resolve) => {
    finishBroadcasts = resolve;
  });
  const hub = {
    broadcast(_matchId, message) {
      broadcasts.push(message);
      if (broadcasts.length === 3) finishBroadcasts();
    },
  };

  try {
    [1, 2, 3].forEach((seq) => enqueueCommentary(makeBall(seq), hub));
    await Promise.race([
      allBroadcasts,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Timed out waiting for commentary')),
          2000
        );
      }),
    ]);
    clearTimeout(timeout);

    assert.equal(requestCount, 1);
    assert.deepEqual(
      broadcasts.map(({ seq, commentary }) => [seq, commentary]),
      [
        [1, 'AI commentary for ball 1.'],
        [2, 'AI commentary for ball 2.'],
        [3, 'AI commentary for ball 3.'],
      ]
    );
  } finally {
    clearTimeout(timeout);
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    globalThis.fetch = originalFetch;
    Ball.updateOne = originalUpdateOne;
  }
});
