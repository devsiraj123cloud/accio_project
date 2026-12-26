const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:4000/ws';

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 
    'Content-Type': 'application/json' 
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  getMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${id}`),
  getBallsSince: (id, since = 0) => request(`/api/matches/${id}/balls?since=${since}`),
  getReplayOvers: (id) => request(`/api/matches/${id}/replay/overs`),
  getReplayOver: (id, { loop, innings, over }) =>
    request(`/api/matches/${id}/replay/balls?loop=${loop}&innings=${innings}&over=${over}`),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  getMe: (token) => request('/api/auth/me', { token }),
  simulateBall: (id, token) => request(`/api/matches/${id}/simulate`, { method: 'POST', token }),
  submitPrediction: (id, payload, token) =>
    request(`/api/matches/${id}/predictions`, { method: 'POST', body: payload, token }),
  getMyPredictions: (id, token) => request(`/api/matches/${id}/predictions/me`, { token }),
  getLeaderboard: (id) => request(`/api/matches/${id}/leaderboard`),
  getChat: (id) => request(`/api/matches/${id}/chat?limit=50`),
  postChat: (id, text, token) =>
    request(`/api/matches/${id}/chat`, { method: 'POST', body: { text }, token }),
  askMatch: (id, question) =>
    request(`/api/matches/${id}/ask`, { method: 'POST', body: { question } }),
};
