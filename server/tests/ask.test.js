import test from 'node:test';
import assert from 'node:assert/strict';
import { askTheMatch } from '../src/services/ai.js';

const match = {
  matchId: 'demo',
  title: 'Test match',
  loopCount: 1,
  innings: 1,
  battingTeam: 'Falcons',
  bowlingTeam: 'Tigers',
  score: { target: null },
};

const balls = [
  {
    seq: 1,
    runs: 4,
    batsmanRuns: 4,
    extras: 0,
    legal: true,
    wicket: false,
    batter: 'A. Player',
    bowler: 'B. Bowler',
    battingTeam: 'Falcons',
    bowlingTeam: 'Tigers',
    displayOver: '0.1',
  },
];

const providerEnvKeys = [
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'GROQ_API_KEY',
  'GROK_API_KEY',
  'XAI_API_KEY',
  'HF_TOKEN',
  'HUGGINGFACE_API_KEY',
];

function withMockProvider(fetchMock, run) {
  const originalEnv = Object.fromEntries(
    providerEnvKeys.map((key) => [key, process.env[key]])
  );
  const originalFetch = globalThis.fetch;
  for (const key of providerEnvKeys) delete process.env[key];
  process.env.LLM_API_KEY = 'test-key';
  process.env.LLM_BASE_URL = 'https://llm.example.test/v1/chat/completions';
  globalThis.fetch = fetchMock;

  return Promise.resolve()
    .then(run)
    .finally(() => {
      for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      globalThis.fetch = originalFetch;
    });
}

test('uses the configured model for supported top-scorer questions', async () => {
  await withMockProvider(async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.messages[0].content, /ONLY the supplied JSON facts/);
    assert.equal(JSON.parse(request.messages[1].content).question, 'Who is the top scorer and what is their strike rate?');

    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: 'A. Player leads with 4 runs and a strike rate of 400.',
                refused: false,
              }),
            },
          },
        ],
      }),
    };
  }, async () => {
    const result = await askTheMatch(match, balls, 'Who is the top scorer and what is their strike rate?');
    assert.deepEqual(result, {
      answer: 'A. Player leads with 4 runs and a strike rate of 400.',
      refused: false,
      source: 'ai',
    });
  });
});

test('uses the configured model for common suggested questions too', async () => {
  await withMockProvider(async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(JSON.parse(request.messages[1].content).question, 'Who is the top scorer?');
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: 'A. Player leads with 4 runs.',
                refused: false,
              }),
            },
          },
        ],
      }),
    };
  }, async () => {
    const result = await askTheMatch(match, balls, 'Who is the top scorer?');
    assert.equal(result.source, 'ai');
    assert.equal(result.answer, 'A. Player leads with 4 runs.');
  });
});

test('keeps the grounded local fallback when the model response is invalid', async () => {
  await withMockProvider(async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'not JSON' } }] }),
  }), async () => {
    const result = await askTheMatch(match, balls, 'Who is the top scorer?');
    assert.equal(result.source, 'facts');
    assert.equal(result.refused, false);
    assert.match(result.answer, /A\. Player with 4 runs/i);
  });
});

test('keeps out-of-scope questions on the guardrail path without calling the model', async () => {
  await withMockProvider(async () => {
    assert.fail('Out-of-scope questions must not call the model');
  }, async () => {
    const result = await askTheMatch(match, balls, 'What is the weather?');
    assert.equal(result.source, 'guardrail');
    assert.equal(result.refused, true);
  });
});
