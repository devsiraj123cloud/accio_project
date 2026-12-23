import { callHuggingFaceChat } from './hfClient.js';

const BLOCKED_PATTERNS = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|dick|cunt|slut|whore|idiot|moron|stupid)\b/i,
  /\b(kill yourself|kys|i will kill you|die|go die|hate you all|terrorist)\b/i,
  /\b(scam|cheat|match fixing bastard|loser pig)\b/i,
];

/**
 * Checks a chat message for abusive, hateful, threatening, or profane language.
 * Uses a fast local filter first, then the configured LLM provider when available.
 */
export async function moderateMessage(text) {
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        reason: 'Message contains abusive or inappropriate language',
        source: 'local',
      };
    }
  }

  const aiVerdict = await callHuggingFaceChat({
    system:
      'You are a strict cricket fan chat moderator. Reply ONLY with "ALLOW" if the message is friendly or normal cricket banter. Reply ONLY with "BLOCK: <short reason>" if it contains abuse, harassment, hate speech, threats, or profanity.',
    user: `Message: "${text}"`,
    maxTokens: 25,
    temperature: 0,
    timeoutMs: 3500,
  });

  if (aiVerdict && aiVerdict.toUpperCase().startsWith('BLOCK')) {
    const reason = aiVerdict.replace(/^BLOCK\s*:?\s*/i, '').trim() || 'Flagged by AI moderator';
    return { allowed: false, reason, source: 'hf' };
  }

  return { allowed: true, reason: null, source: aiVerdict ? 'hf' : 'local' };
}
