import { generateAndBroadcastCommentaryBatch } from './ai.js';

const BATCH_SIZE = 3;
const MAX_BATCH_WAIT_MS = 5000;

let pendingEntries = [];
let flushTimer = null;
let isFlushing = false;

function scheduleFlush(delayMs) {
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushCommentaryQueue(delayMs > 0);
  }, delayMs);
}

async function flushCommentaryQueue(flushPartial = false) {
  if (isFlushing) return;
  isFlushing = true;

  try {
    while (pendingEntries.length >= BATCH_SIZE || (flushPartial && pendingEntries.length > 0)) {
      const entries = pendingEntries.splice(0, BATCH_SIZE);
      flushPartial = false;
      try {
        await generateAndBroadcastCommentaryBatch(entries);
      } catch (err) {
        console.error('Commentary batch error:', err.message);
      }
    }
  } finally {
    isFlushing = false;
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingEntries.length >= BATCH_SIZE) scheduleFlush(0);
    else if (pendingEntries.length > 0) scheduleFlush(MAX_BATCH_WAIT_MS);
  }
}

export function enqueueCommentary(ballDoc, hub) {
  pendingEntries.push({ ballDoc, hub });
  if (pendingEntries.length >= BATCH_SIZE) scheduleFlush(0);
  else if (flushTimer === null) scheduleFlush(MAX_BATCH_WAIT_MS);
}
