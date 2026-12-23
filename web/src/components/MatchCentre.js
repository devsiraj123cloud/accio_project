'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { api, WS_URL } from '../lib/api';
import AuthModal from './AuthModal';

const MATCH_ID = 'demo';
const BUCKETS = ['0-5', '6-10', '11+'];
const ASK_SUGGESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the current score?',
  'How many fours and sixes?',
  'How many extras have been scored?',
];

function formatBallChip(ball) {
  if (ball.wicket) return { label: 'W', cls: 'wicket' };
  if (ball.extraType === 'wide') return { label: 'WD', cls: 'extra' };
  if (ball.extraType === 'no-ball') return { label: 'NB', cls: 'extra' };
  if (ball.runs === 6) return { label: '6', cls: 'six' };
  if (ball.runs === 4) return { label: '4', cls: 'four' };
  return { label: String(ball.runs), cls: '' };
}

function replayKey(item) {
  return `${item.loop}:${item.innings}:${item.over}`;
}

export default function MatchCentre() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [connState, setConnState] = useState('reconnecting');
  const [activeTab, setActiveTab] = useState('feed');
  const [inningsSummary, setInningsSummary] = useState(null);

  // Auth
  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);
  const [showAuth, setShowAuth] = useState(false);

  // Predictions & Leaderboard
  const [bucket, setBucket] = useState('6-10');
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [predFeedback, setPredFeedback] = useState({ type: '', text: '' });

  // Chat
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const chatEndRef = useRef(null);

  // Ask AI
  const [askInput, setAskInput] = useState('');
  const [askResult, setAskResult] = useState(null);
  const [askLoading, setAskLoading] = useState(false);
  const [listening, setListening] = useState(false);

  // Time-travel replay
  const [replayOvers, setReplayOvers] = useState([]);
  const [replaySelection, setReplaySelection] = useState('');
  const [replayBalls, setReplayBalls] = useState([]);
  const [replayIndex, setReplayIndex] = useState(-1);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState('');
  const [replayRefresh, setReplayRefresh] = useState(0);

  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const retriesRef = useRef(0);

  // Restore saved auth session
  useEffect(() => {
    const savedToken = window.localStorage.getItem('krikbuzz_token');
    const savedUser = window.localStorage.getItem('krikbuzz_user');
    if (savedToken && savedUser) {
      try {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
      } catch {
        window.localStorage.removeItem('krikbuzz_token');
        window.localStorage.removeItem('krikbuzz_user');
      }
    }
  }, []);

  const mergeBall = useCallback((incomingBall) => {
    if (!incomingBall) return;
    if (incomingBall.seq > lastSeqRef.current) {
      lastSeqRef.current = incomingBall.seq;
    }
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incomingBall.seq)) return prev;
      const next = [...prev, incomingBall].sort((a, b) => a.seq - b.seq);
      return next.slice(-60);
    });
    if (incomingBall.score) {
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              innings: incomingBall.innings,
              battingTeam: incomingBall.battingTeam,
              bowlingTeam: incomingBall.bowlingTeam,
              lastSeq: Math.max(prev.lastSeq || 0, incomingBall.seq),
              score: incomingBall.score,
            }
          : prev
      );
    }
  }, []);

  // Initial data load
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        setLoading(true);
        const [matchData, ballsData, lbData, chatData] = await Promise.all([
          api.getMatch(MATCH_ID),
          api.getBallsSince(MATCH_ID, 0),
          api.getLeaderboard(MATCH_ID),
          api.getChat(MATCH_ID),
        ]);
        if (cancelled) return;
        setMatch(matchData.match);
        const allBalls = ballsData.balls || [];
        const latestSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;
        lastSeqRef.current = latestSeq;
        setBalls(allBalls.slice(-60));
        setLeaderboard(lbData.leaderboard || []);
        setChatMessages(chatData.messages || []);
        setLoadError('');
      } catch (err) {
        if (!cancelled) setLoadError(err.message || 'Unable to load match data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load user's predictions when authenticated
  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(MATCH_ID, token)
      .then((d) => setMyPredictions(d.predictions || []))
      .catch(() => {});
  }, [token]);

  // Reconnect-safe WebSocket connection with automatic missed-ball replay
  useEffect(() => {
    let unmounted = false;

    function connect() {
      if (unmounted) return;
      setConnState('reconnecting');
      const url = `${WS_URL}?matchId=${MATCH_ID}&since=${lastSeqRef.current}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        retriesRef.current = 0;
        setConnState('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ball' && msg.ball) {
            mergeBall(msg.ball);
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
            );
          } else if (msg.type === 'chat' && msg.message) {
            setChatMessages((prev) => {
              if (prev.some((m) => m._id === msg.message._id)) return prev;
              return [...prev, msg.message].slice(-100);
            });
          } else if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
            setLeaderboard(msg.leaderboard);
            if (token) {
              api
                .getMyPredictions(MATCH_ID, token)
                .then((d) => setMyPredictions(d.predictions || []))
                .catch(() => {});
            }
          } else if (msg.type === 'innings_summary') {
            setInningsSummary({
              innings: msg.innings,
              summary: msg.summary,
              highlights: msg.highlights || [],
            });
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnState('offline');
        const delay = Math.min(8000, 1000 * 2 ** retriesRef.current);
        retriesRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      unmounted = true;
      clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [mergeBall, token]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeTab]);

  useEffect(() => {
    if (activeTab !== 'replay') return undefined;
    let cancelled = false;
    setReplayError('');
    api.getReplayOvers(MATCH_ID)
      .then((data) => {
        if (cancelled) return;
        const options = data.overs || [];
        setReplayOvers(options);
        setReplaySelection((current) => {
          if (current && options.some((item) => replayKey(item) === current)) return current;
          return options[0] ? replayKey(options[0]) : '';
        });
      })
      .catch((err) => {
        if (!cancelled) setReplayError(err.message || 'Could not load replay list');
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, replayRefresh]);

  useEffect(() => {
    if (activeTab !== 'replay' || !replaySelection) return undefined;
    const selected = replayOvers.find((item) => replayKey(item) === replaySelection);
    if (!selected) return undefined;
    let cancelled = false;
    setReplayPlaying(false);
    setReplayIndex(-1);
    setReplayBalls([]);
    setReplayLoading(true);
    setReplayError('');
    api.getReplayOver(MATCH_ID, selected)
      .then((data) => {
        if (!cancelled) setReplayBalls(data.balls || []);
      })
      .catch((err) => {
        if (!cancelled) setReplayError(err.message || 'Could not load this over');
      })
      .finally(() => {
        if (!cancelled) setReplayLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, replaySelection, replayOvers]);

  useEffect(() => {
    if (!replayPlaying || replayBalls.length === 0) return undefined;
    const nextIndex = replayIndex + 1;
    if (nextIndex >= replayBalls.length) {
      setReplayPlaying(false);
      return undefined;
    }
    const timer = setTimeout(() => setReplayIndex(nextIndex), 1000 / replaySpeed);
    return () => clearTimeout(timer);
  }, [replayBalls, replayIndex, replayPlaying, replaySpeed]);

  function handleAuthSuccess({ token: newToken, user: newUser }) {
    setToken(newToken);
    setUser(newUser);
    window.localStorage.setItem('krikbuzz_token', newToken);
    window.localStorage.setItem('krikbuzz_user', JSON.stringify(newUser));
    setShowAuth(false);
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    window.localStorage.removeItem('krikbuzz_token');
    window.localStorage.removeItem('krikbuzz_user');
  }

  function handleReplayPlay() {
    if (replayBalls.length === 0) return;
    if (replayIndex >= replayBalls.length - 1) setReplayIndex(-1);
    setReplayPlaying(true);
  }

  function handleReplayStep(direction) {
    setReplayPlaying(false);
    setReplayIndex((index) => Math.max(-1, Math.min(replayBalls.length - 1, index + direction)));
  }

  async function handleSimulate() {
    if (!token) return;
    try {
      await api.simulateBall(MATCH_ID, token);
    } catch (err) {
      alert(err.message);
    }
  }

  const currentOver = match ? Math.floor((match.score?.legalBalls || 0) / 6) + 1 : 1;
  const maxOvers = match?.maxOvers || 5;
  const currentLoopHasStarted = match
    ? balls.some(
        (ball) =>
          ball.loop === (match.loopCount || 1) &&
          ball.innings === match.innings
      )
    : false;
  const nextPredictionTarget = match
    ? !currentLoopHasStarted
      ? { innings: match.innings, over: 1 }
      : currentOver < maxOvers
      ? { innings: match.innings, over: currentOver + 1 }
      : match.innings === 1
      ? { innings: 2, over: 1 }
      : null
    : null;

  async function handlePredict(e) {
    e.preventDefault();
    setPredFeedback({ type: '', text: '' });
    if (!token) {
      setShowAuth(true);
      return;
    }
    if (!nextPredictionTarget) {
      setPredFeedback({ type: 'error', text: 'Wait for the next innings to begin!' });
      return;
    }
    try {
      await api.submitPrediction(MATCH_ID, { ...nextPredictionTarget, bucket }, token);
      setPredFeedback({
        type: 'success',
        text: `Locked in "${bucket}" for Innings ${nextPredictionTarget.innings}, Over ${nextPredictionTarget.over}!`,
      });
      const d = await api.getMyPredictions(MATCH_ID, token);
      setMyPredictions(d.predictions || []);
    } catch (err) {
      setPredFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleSendChat(e) {
    e.preventDefault();
    setChatError('');
    if (!token) {
      setShowAuth(true);
      return;
    }
    if (!chatInput.trim()) return;
    setChatSending(true);
    try {
      await api.postChat(MATCH_ID, chatInput.trim(), token);
      setChatInput('');
    } catch (err) {
      setChatError(
        err.status === 422
          ? `Blocked by moderation: ${err.data?.reason || err.message}`
          : err.message
      );
    } finally {
      setChatSending(false);
    }
  }

  async function handleAsk(questionText) {
    const q = (questionText ?? askInput).trim();
    if (!q || askLoading) return;
    setAskInput(q);
    setAskLoading(true);
    setAskResult(null);
    try {
      const res = await api.askMatch(MATCH_ID, q);
      setAskResult(res);
    } catch (err) {
      setAskResult({ answer: err.message, refused: true, source: 'error' });
    } finally {
      setAskLoading(false);
    }
  }

  function handleVoiceAsk() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setAskResult({
        answer: 'Voice input is not supported in this browser.',
        refused: true,
        source: 'browser',
      });
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setAskInput(transcript);
      handleAsk(transcript);
    };
    recognition.start();
  }

  const recentBalls = [...balls].slice(-6);
  const feedBalls = [...balls].reverse();
  const selectedReplay = replayOvers.find((item) => replayKey(item) === replaySelection);
  const currentReplayBall = replayIndex >= 0 ? replayBalls[replayIndex] : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className={`brand-dot ${connState}`} aria-hidden="true" />
          <span>Krikbuzz Live</span>
          <span className={`conn-badge ${connState}`} aria-live="polite">
            {connState}
          </span>
        </div>

        <div className="topbar-actions">
          {user?.role === 'admin' && (
            <button className="btn btn-gold" type="button" onClick={handleSimulate}>
              + Bowl
            </button>
          )}
          {user ? (
            <>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                {user.name}
              </span>
              <button className="btn" type="button" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <button className="btn btn-primary" type="button" onClick={() => setShowAuth(true)}>
              Sign in
            </button>
          )}
        </div>
      </header>

      {loading && (
        <div className="card" role="status">
          <p className="muted">Connecting to live match centre...</p>
        </div>
      )}

      {loadError && (
        <div className="error-box" role="alert">
          {loadError} — Make sure the backend server is running on port 4000.
        </div>
      )}

      {match && (
        <section className="scoreboard" aria-label="Live scoreboard">
          <div className="score-meta">
            <span>{match.title}</span>
            <span>
              Innings {match.innings} · {match.maxOvers} Overs
            </span>
          </div>

          <div className="score-main">
            <div>
              <div className="team-batting">
                {match.battingTeam} vs {match.bowlingTeam}
              </div>
              <div className="score-big">
                {match.score?.runs ?? 0}/{match.score?.wickets ?? 0}
                <span className="score-overs">({match.score?.overs ?? '0.0'})</span>
              </div>
            </div>

            <div className="score-stats">
              <div>
                CRR: <span className="stat-value">{match.score?.runRate ?? 0}</span>
              </div>
              {match.score?.target && (
                <div>
                  Target: <span className="stat-value">{match.score.target}</span>
                </div>
              )}
            </div>
          </div>

          <div className="recent-balls" aria-label="Last 6 deliveries">
            <span className="recent-label">Recent</span>
            {recentBalls.length === 0 ? (
              <span className="muted">Waiting for first ball...</span>
            ) : (
              recentBalls.map((b) => {
                const chip = formatBallChip(b);
                return (
                  <span key={b.seq} className={`ball-chip ${chip.cls}`} title={b.commentary || ''}>
                    {chip.label}
                  </span>
                );
              })
            )}
          </div>

          {inningsSummary && (
            <div className="summary-banner" role="region" aria-label="Innings summary">
              <h3>Innings {inningsSummary.innings} Summary</h3>
              <p>{inningsSummary.summary}</p>
              <ul>
                {inningsSummary.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <nav className="tabs" role="tablist" aria-label="Match sections">
        {[
          { id: 'feed', label: 'Feed' },
          { id: 'replay', label: 'Replay' },
          { id: 'predict', label: 'Predict' },
          { id: 'chat', label: 'Chat' },
          { id: 'ask', label: 'Ask AI' },
        ].map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* FEED TAB */}
      {activeTab === 'feed' && (
        <section className="card" role="tabpanel" aria-label="Ball by ball feed">
          <h2 className="card-title">Ball-by-Ball Commentary</h2>
          {feedBalls.length === 0 ? (
            <p className="muted">No deliveries yet. Waiting for the simulator...</p>
          ) : (
            feedBalls.map((b) => {
              const chip = formatBallChip(b);
              return (
                <article key={b.seq} className="feed-item">
                  <div className="feed-over">{b.displayOver}</div>
                  <span className={`ball-chip ${chip.cls}`}>{chip.label}</span>
                  <div className="feed-body">
                    <div className="feed-headline">
                      {b.bowler} to {b.batter}{' '}
                      <span className="muted">
                        · {b.score?.runs ?? 0}/{b.score?.wickets ?? 0}
                      </span>
                    </div>
                    <p className="feed-commentary">
                      {b.commentary || 'Generating AI commentary...'}
                    </p>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* TIME-TRAVEL REPLAY TAB */}
      {activeTab === 'replay' && (
        <section className="card replay-card" role="tabpanel" aria-label="Time-travel commentary replay">
          <div className="replay-heading">
            <div>
              <h2 className="card-title">Time-Travel Commentary</h2>
              <p className="muted">Rewind any recent over and replay every delivery.</p>
            </div>
            <button
              className="btn"
              type="button"
              onClick={() => setReplayRefresh((value) => value + 1)}
              disabled={replayLoading}
            >
              Refresh
            </button>
          </div>

          {replayError && <div className="error-box" role="alert">{replayError}</div>}

          <div className="replay-toolbar">
            <label className="replay-field">
              <span>Choose an over</span>
              <select
                className="text-input replay-select"
                value={replaySelection}
                onChange={(event) => setReplaySelection(event.target.value)}
                disabled={replayOvers.length === 0}
              >
                {replayOvers.length === 0 ? <option value="">No overs recorded yet</option> : null}
                {replayOvers.map((item) => (
                  <option key={replayKey(item)} value={replayKey(item)}>
                    Loop {item.loop} · Innings {item.innings} · Over {item.over} · {item.battingTeam}
                  </option>
                ))}
              </select>
            </label>
            <label className="replay-field replay-speed-field">
              <span>Speed</span>
              <select
                className="text-input replay-select"
                value={replaySpeed}
                onChange={(event) => setReplaySpeed(Number(event.target.value))}
              >
                <option value={0.5}>0.5×</option>
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
            </label>
          </div>

          {replayLoading ? (
            <p className="muted replay-empty" role="status">Loading over replay…</p>
          ) : replayBalls.length === 0 ? (
            <p className="muted replay-empty">No recorded overs to replay yet.</p>
          ) : (
            <>
              <div className="replay-scoreboard" aria-live="polite">
                <div className="replay-score-meta">
                  {selectedReplay
                    ? `Loop ${selectedReplay.loop} · Innings ${selectedReplay.innings} · Over ${selectedReplay.over}`
                    : 'Over replay'}
                </div>
                {currentReplayBall ? (
                  <>
                    <div className="replay-score-line">
                      {currentReplayBall.battingTeam} {currentReplayBall.score?.runs ?? 0}/
                      {currentReplayBall.score?.wickets ?? 0}
                      <span>({currentReplayBall.score?.overs ?? '0.0'})</span>
                    </div>
                    <p className="replay-commentary">
                      {currentReplayBall.commentary ||
                        `${currentReplayBall.bowler} to ${currentReplayBall.batter}: ${currentReplayBall.wicket ? 'wicket' : `${currentReplayBall.runs} run${currentReplayBall.runs === 1 ? '' : 's'}`}.`}
                    </p>
                    <p className="muted replay-counter">Ball {replayIndex + 1} of {replayBalls.length}</p>
                  </>
                ) : (
                  <p className="replay-commentary">Press play to relive the over.</p>
                )}
              </div>

              <div className="replay-controls" aria-label="Replay controls">
                <button className="btn" type="button" onClick={() => { setReplayPlaying(false); setReplayIndex(-1); }}>
                  Restart
                </button>
                <button className="btn" type="button" onClick={() => handleReplayStep(-1)} disabled={replayIndex <= 0}>
                  Previous
                </button>
                {replayPlaying ? (
                  <button className="btn btn-primary" type="button" onClick={() => setReplayPlaying(false)}>Pause</button>
                ) : (
                  <button className="btn btn-primary" type="button" onClick={handleReplayPlay}>Play</button>
                )}
                <button className="btn" type="button" onClick={() => handleReplayStep(1)} disabled={replayIndex >= replayBalls.length - 1}>
                  Next
                </button>
              </div>

              <div className="replay-timeline" aria-label="Balls in this over">
                {replayBalls.map((ball, index) => {
                  const chip = formatBallChip(ball);
                  return (
                    <button
                      key={ball.seq}
                      className={`ball-chip ${chip.cls} replay-tick ${index === replayIndex ? 'active' : ''}`}
                      type="button"
                      aria-label={`Jump to ball ${index + 1}: ${chip.label}`}
                      aria-current={index === replayIndex ? 'step' : undefined}
                      onClick={() => { setReplayPlaying(false); setReplayIndex(index); }}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* PREDICTIONS TAB */}
      {activeTab === 'predict' && (
        <section role="tabpanel" aria-label="Over predictions and leaderboard">
          <div className="card">
            <h2 className="card-title">Predict Next Over Runs</h2>
            {nextPredictionTarget ? (
              <p className="muted">
                Innings {nextPredictionTarget.innings}, Over {nextPredictionTarget.over} · Exact:
                10 pts · Adjacent: 3 pts
              </p>
            ) : (
              <p className="muted">Final over of the innings in progress — next loop starts soon.</p>
            )}

            <form onSubmit={handlePredict}>
              <div className="bucket-grid">
                {BUCKETS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`bucket-btn ${bucket === b ? 'selected' : ''}`}
                    onClick={() => setBucket(b)}
                  >
                    {b} runs
                  </button>
                ))}
              </div>
              <button
                className="btn btn-primary"
                type="submit"
                style={{ width: '100%', marginTop: '10px', padding: '10px' }}
              >
                {token ? 'Lock in Prediction' : 'Sign in to Predict'}
              </button>
            </form>

            {predFeedback.text && (
              <div
                className={predFeedback.type === 'error' ? 'error-box' : 'success-box'}
                role="status"
              >
                {predFeedback.text}
              </div>
            )}
          </div>

          <div className="card">
            <h2 className="card-title">Live Leaderboard</h2>
            {leaderboard.length === 0 ? (
              <p className="muted">No predictions yet. Be the first fan on the board!</p>
            ) : (
              leaderboard.map((row, idx) => (
                <div key={row.userId} className="leaderboard-row">
                  <span className="rank-num">#{idx + 1}</span>
                  <span>{row.name}</span>
                  <span className="muted">{row.correct} exact</span>
                  <strong style={{ color: 'var(--accent)' }}>{row.points} pts</strong>
                </div>
              ))
            )}
          </div>

          {myPredictions.length > 0 && (
            <div className="card">
              <h2 className="card-title">Your Recent Picks</h2>
              {myPredictions.slice(0, 5).map((p) => (
                <div key={p._id} className="leaderboard-row">
                  <span className="muted">
                    I{p.innings}·O{p.over}
                  </span>
                  <span>Picked {p.bucket}</span>
                  <span className="muted">
                    {p.scored ? `${p.actualRuns} runs (${p.actualBucket})` : 'Pending'}
                  </span>
                  <strong style={{ color: p.pointsAwarded > 0 ? 'var(--accent)' : 'var(--muted)' }}>
                    +{p.pointsAwarded}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* CHAT TAB */}
      {activeTab === 'chat' && (
        <section className="card" role="tabpanel" aria-label="Live fan chat">
          <h2 className="card-title">Fan Chat</h2>
          <div className="chat-list" aria-live="polite">
            {chatMessages.length === 0 ? (
              <p className="muted">No messages yet. Start the banter!</p>
            ) : (
              chatMessages.map((m) => (
                <div key={m._id} className="chat-msg">
                  <div className="chat-author">{m.userName}</div>
                  <div>{m.text}</div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="input-row">
            <input
              className="text-input"
              type="text"
              maxLength={300}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={token ? 'Say something to the crowd...' : 'Sign in to chat...'}
              aria-label="Chat message"
            />
            <button className="btn btn-primary" type="submit" disabled={chatSending}>
              Send
            </button>
          </form>

          {chatError && (
            <div className="error-box" role="alert">
              {chatError}
            </div>
          )}
          <p className="muted" style={{ marginTop: '6px', fontSize: '0.72rem' }}>
            Limit: 5 messages per 10 seconds · AI moderated
          </p>
        </section>
      )}

      {/* ASK AI TAB */}
      {activeTab === 'ask' && (
        <section className="card" role="tabpanel" aria-label="Ask the match AI">
          <h2 className="card-title">Ask the Match</h2>
          <p className="muted" style={{ marginBottom: '10px' }}>
            Answers strictly from recorded balls — never invents stats.
          </p>

          <div className="suggestion-row">
            {ASK_SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="chip-btn" disabled={askLoading} onClick={() => handleAsk(s)}>
                {s}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="input-row"
          >
            <input
              className="text-input"
              type="text"
              value={askInput}
              onChange={(e) => setAskInput(e.target.value)}
              placeholder="Ask about score, top scorer, extras..."
              aria-label="Ask the match a question"
            />
            <button
              className="btn"
              type="button"
              onClick={handleVoiceAsk}
              aria-label="Ask using voice"
              title="Voice Ask"
            >
              {listening ? '...' : '🎤'}
            </button>
            <button className="btn btn-primary" type="submit" disabled={askLoading}>
              {askLoading ? '...' : 'Ask'}
            </button>
          </form>

          {askResult && (
            <div className="answer-box" role="status">
              <span className={`answer-badge ${askResult.refused ? 'refused' : ''}`}>
                {askResult.refused ? 'Out of scope / Guardrail' : `Grounded · ${askResult.source}`}
              </span>
              <p>{askResult.answer}</p>
            </div>
          )}
        </section>
      )}

      {showAuth && (
        <AuthModal onClose={() => setShowAuth(false)} onSuccess={handleAuthSuccess} />
      )}
    </main>
  );
}
