import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatOvers, computeRunRate, computeScoreboard } from '../src/utils/scoreboard.js';
import { getBucketForRuns, scorePrediction } from '../src/utils/predictions.js';
import { createRateLimiter } from '../src/utils/rateLimit.js';
import {
  computeMatchFacts,
  isOutOfScopeQuestion,
  answerQuestionFromFacts,
} from '../src/utils/matchStats.js';

describe('scoreboard helpers', () => {
  it('formats legal balls into overs notation', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(13), '2.1');
  });

  it('computes run rate rounded to 2 decimals', () => {
    assert.equal(computeRunRate(0, 0), 0);
    assert.equal(computeRunRate(12, 6), 12);
    assert.equal(computeRunRate(15, 10), 9);
  });

  it('counts only legal balls in overs while adding extras to runs', () => {
    const balls = [
      { runs: 4, legal: true, wicket: false },
      { runs: 1, legal: false, wicket: false }, // wide
      { runs: 0, legal: true, wicket: true },
      { runs: 1, legal: false, wicket: false }, // no-ball
      { runs: 6, legal: true, wicket: false },
    ];
    const score = computeScoreboard(balls);
    assert.deepEqual(score, {
      runs: 12,
      wickets: 1,
      legalBalls: 3,
      overs: '0.3',
      runRate: 24,
    });
  });
});

describe('prediction scoring', () => {
  it('maps runs to the right buckets', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
  });

  it('awards 10 for exact, 3 for adjacent, 0 otherwise', () => {
    assert.deepEqual(scorePrediction('0-5', 3), { actualBucket: '0-5', points: 10 });
    assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3 });
    assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0 });
    assert.deepEqual(scorePrediction('6-10', 15), { actualBucket: '11+', points: 3 });
  });
});

describe('chat rate limiter', () => {
  it('allows 5 messages per 10 seconds and blocks the 6th', () => {
    const limiter = createRateLimiter({ maxEvents: 5, windowMs: 10_000 });
    const base = 1000;
    for (let i = 0; i < 5; i++) {
      assert.equal(limiter.check('u1', base + i * 100).allowed, true);
    }
    const blocked = limiter.check('u1', base + 600);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterMs > 0);
    assert.equal(limiter.check('u1', base + 10_500).allowed, true);
  });
});

describe('match stats and AI grounding guardrails', () => {
  const sampleMatch = {
    matchId: 'demo',
    title: 'India vs Australia',
    loopCount: 1,
    innings: 1,
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    score: { target: null },
  };
  const sampleBalls = [
    {
      seq: 1,
      displayOver: '0.1',
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      runs: 4,
      batsmanRuns: 4,
      extras: 0,
      extraType: null,
      legal: true,
      wicket: false,
      wicketType: null,
    },
    {
      seq: 2,
      displayOver: '0.2',
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      runs: 6,
      batsmanRuns: 6,
      extras: 0,
      extraType: null,
      legal: true,
      wicket: false,
      wicketType: null,
    },
  ];

  it('computes exact top scorer and boundary counts', () => {
    const facts = computeMatchFacts(sampleMatch, sampleBalls);
    assert.equal(facts.topScorer.name, 'Rohit Sharma');
    assert.equal(facts.topScorer.runs, 10);
    assert.equal(facts.boundaries.fours, 1);
    assert.equal(facts.boundaries.sixes, 1);
    const ans = answerQuestionFromFacts('Who is the top scorer?', facts);
    assert.equal(ans.refused, false);
    assert.match(ans.answer, /Rohit Sharma/);
    assert.match(ans.answer, /10 runs/);
  });

  it('refuses out-of-scope questions', () => {
    const facts = computeMatchFacts(sampleMatch, sampleBalls);
    assert.equal(isOutOfScopeQuestion('What is the weather forecast?'), true);
    const res = answerQuestionFromFacts('What is the weather forecast?', facts);
    assert.equal(res.refused, true);
  });
});
