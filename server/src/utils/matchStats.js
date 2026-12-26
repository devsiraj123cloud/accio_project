import { formatOvers, computeRunRate } from './scoreboard.js';

/**
 * Computes exact, auditable match statistics strictly from stored Ball documents.
 * These facts are the single source of truth for "Ask the match" and innings summaries.
 */
export function computeMatchFacts(match, balls) {
  const battingMap = new Map();
  const bowlingMap = new Map();

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let wides = 0;
  let noBalls = 0;
  let extras = 0;

  for (const b of balls) {
    totalRuns += b.runs || 0;
    if (b.wicket) totalWickets += 1;
    if (b.legal !== false) legalBalls += 1;
    if (b.batsmanRuns === 4) fours += 1;
    if (b.batsmanRuns === 6) sixes += 1;
    if (b.extraType === 'wide') wides += 1;
    if (b.extraType === 'no-ball') noBalls += 1;
    extras += b.extras || 0;

    if (b.batter) {
      const entry = battingMap.get(b.batter) || {
        name: b.batter,
        team: b.battingTeam,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      };
      entry.runs += b.batsmanRuns || 0;
      if (b.extraType !== 'wide') entry.balls += 1;
      if (b.batsmanRuns === 4) entry.fours += 1;
      if (b.batsmanRuns === 6) entry.sixes += 1;
      if (b.wicket) entry.out = true;
      battingMap.set(b.batter, entry);
    }

    if (b.bowler) {
      const entry = bowlingMap.get(b.bowler) || {
        name: b.bowler,
        team: b.bowlingTeam,
        runsConceded: 0,
        wickets: 0,
        legalBalls: 0,
      };
      entry.runsConceded += b.runs || 0;
      // Run-outs count as team wickets, but are not credited to the bowler.
      if(b.wicket && b.wicketType !== 'run-out'){
        entry.wickets += 1;
      }
      if (b.legal !== false) entry.legalBalls += 1;
      bowlingMap.set(b.bowler, entry);
    }
  }

  const batters = [...battingMap.values()]
    .map((p) => ({
      ...p,
      strikeRate: p.balls > 0 ? Number(((p.runs / p.balls) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowlers = [...bowlingMap.values()]
    .map((p) => ({
      ...p,
      overs: formatOvers(p.legalBalls),
      economy: computeRunRate(p.runsConceded, p.legalBalls),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;

  return {
    matchId: match.matchId,
    title: match.title,
    loop: match.loopCount || 1,
    innings: match.innings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    totalBallsRecorded: balls.length,
    score: {
      runs: totalRuns,
      wickets: totalWickets,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate: computeRunRate(totalRuns, legalBalls),
      target: match.score?.target ?? null,
    },
    boundaries: { fours, sixes },
    extras: { total: extras, wides, noBalls },
    topScorer: batters[0] || null,
    bestBowler: bowlers[0] || null,
    batters,
    bowlers,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          displayOver: lastBall.displayOver,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          runs: lastBall.runs,
          extraType: lastBall.extraType,
          wicket: lastBall.wicket,
          wicketType: lastBall.wicketType,
        }
      : null,
  };
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|forecast|wind)\b/i,
  /\b(toss|pitch|stadium|venue|crowd|attendance|umpire|referee)\b/i,
  /\b(salary|net worth|age|birthday|wife|instagram|twitter|injury)\b/i,
  /\b(who will win|predict|guarantee|next match|world cup history|career|odi|test)\b/i,
];

export function isOutOfScopeQuestion(question) {
  return OUT_OF_SCOPE_PATTERNS.some((re) => re.test(question));
}

/**
 * Deterministic grounded answer generator using strictly the computed match facts.
 * Answers supported match questions without requiring external AI availability.
 */
export function answerQuestionFromFacts(question, facts) {
  const q = question.toLowerCase();

  if (isOutOfScopeQuestion(q)) {
    return {
      answer:
        'I cannot answer that because my data only contains the recorded ball-by-ball match feed (scores, batters, bowlers, boundaries, extras, and wickets).',
      refused: true,
    };
  }

  if (facts.totalBallsRecorded === 0) {
    return {
      answer: 'No balls have been recorded in the current innings yet.',
      refused: true,
    };
  }

  if (/\b(top scorer|highest scorer|most runs|leading scorer|best batter|who scored the most)\b/.test(q)) {
    if (!facts.topScorer) {
      return { answer: 'No batting data is recorded yet.', refused: true };
    }
    const p = facts.topScorer;
    return {
      answer: `The top scorer in the current innings is ${p.name} with ${p.runs} runs off ${p.balls} balls (${p.fours} fours, ${p.sixes} sixes, SR ${p.strikeRate}).`,
      refused: false,
    };
  }

  if (/\b(best bowler|most wickets|leading wicket|top bowler)\b/.test(q)) {
    if (!facts.bestBowler) {
      return { answer: 'No bowling data is recorded yet.', refused: true };
    }
    const b = facts.bestBowler;
    return {
      answer: `The best bowler in the current innings is ${b.name} with ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runsConceded} runs in ${b.overs} overs (econ ${b.economy}).`,
      refused: false,
    };
  }

  if (/\b(score|runs|total|how many runs|current score)\b/.test(q) && !/\b(extra|wide|no.?ball|six|four|boundar)\b/.test(q)) {
    const s = facts.score;
    const targetText = s.target ? ` chasing ${s.target}` : '';
    return {
      answer: `${facts.battingTeam} are ${s.runs}/${s.wickets} after ${s.overs} overs${targetText} (run rate ${s.runRate}).`,
      refused: false,
    };
  }

  if (/\b(run rate|rrr|rate|overs)\b/.test(q)) {
    const s = facts.score;
    return {
      answer: `${facts.battingTeam} have a current run rate of ${s.runRate} after ${s.overs} overs (${s.runs}/${s.wickets}).`,
      refused: false,
    };
  }

  if (/\b(six|sixes|6s|four|fours|4s|boundar)\b/.test(q)) {
    return {
      answer: `In the current innings, there have been ${facts.boundaries.fours} fours and ${facts.boundaries.sixes} sixes.`,
      refused: false,
    };
  }

  if (/\b(extra|extras|wide|wides|no.?ball|no.?balls)\b/.test(q)) {
    return {
      answer: `Extras in the current innings total ${facts.extras.total} (${facts.extras.wides} wides, ${facts.extras.noBalls} no-balls).`,
      refused: false,
    };
  }

  if (/\b(wicket|wickets|out|lost)\b/.test(q)) {
    return {
      answer: `${facts.battingTeam} have lost ${facts.score.wickets} wicket${facts.score.wickets === 1 ? '' : 's'} so far in ${facts.score.overs} overs.`,
      refused: false,
    };
  }

  if (/\b(last ball|latest|previous ball|what just happened)\b/.test(q) && facts.lastBall) {
    const lb = facts.lastBall;
    const desc = lb.wicket
      ? `a wicket (${lb.wicketType || 'out'})`
      : lb.extraType
      ? `a ${lb.extraType} (${lb.runs} run)`
      : `${lb.runs} run${lb.runs === 1 ? '' : 's'}`;
    return {
      answer: `Last ball (${lb.displayOver}): ${lb.bowler} to ${lb.batter} — ${desc}. Score is ${facts.score.runs}/${facts.score.wickets}.`,
      refused: false,
    };
  }

  // Fallback for unrecognized questions: refuse safely instead of guessing.
  return {
    answer: `I cannot determine that from the recorded match data. I can tell you the current score (${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs), top scorer, best bowler, run rate, boundaries, extras, wickets, or last ball.`,
    refused: true,
  };
}
