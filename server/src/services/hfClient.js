
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const geminiModelCooldowns = new Map();

/**
 * Calls Gemini for commentary and returns null on failure so callers can use
 * their deterministic local fallback.
 */
export async function callGeminiChat({
  system,
  user,
  model = process.env.GEMINI_COMMENTARY_MODEL || 'gemini-3.5-flash-lite',
  maxTokens = 120,
  temperature = 0.2,
  timeoutMs = 4500,
}) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error('GEMINI_API_KEY is missing.');
    return null;
  }

  if (!model) {
    console.error('No Gemini model was specified for this request.');
    return null;
  }

  const modelUrl = `${GEMINI_MODELS_URL}/${encodeURIComponent(model)}`;
  const cooldownUntil = geminiModelCooldowns.get(modelUrl) || 0;
  if (Date.now() < cooldownUntil) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${modelUrl}:generateContent`, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature,
        },
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      geminiModelCooldowns.set(modelUrl, Date.now() + DEFAULT_RATE_LIMIT_COOLDOWN_MS);
      console.warn(`Gemini model ${model} rate limited. Using local fallback for ${Math.ceil(DEFAULT_RATE_LIMIT_COOLDOWN_MS / 1000)} seconds.`);
      return null;
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      console.error(`Gemini API error (${response.status}):`, errorText.slice(0, 300));
      return null;
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const content = parts.map((part) => part.text || '').join('').trim();
    return content || null;
  } catch (error) {
    console.error('Gemini API request failed:', error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 30_000;

// Keep separate cooldowns for the two configured models.
const modelCooldowns = new Map();
const lastRateLimitLogs = new Map();

function getRateLimitCooldownMs(response) {
  const retryAfter = response.headers.get('retry-after');

  if (retryAfter) {
    const seconds = Number(retryAfter);

    if (Number.isFinite(seconds) && seconds > 0) {
      return seconds * 1000;
    }

    const retryDate = Date.parse(retryAfter);

    if (Number.isFinite(retryDate)) {
      return Math.max(0, retryDate - Date.now());
    }
  }

  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

export function getConfiguredProviderInfo(model = null) {
  return {
    name: 'Groq',
    model: model || 'Feature-specific Groq model',
  };
}

/**
 * Calls one of the explicitly configured Groq models.
 * Returns null on failure so the calling service can use its local fallback.
 */
export async function callHuggingFaceChat({
  system,
  user,
  model: requestedModel,
  maxTokens = 120,
  temperature = 0.2,
  timeoutMs = 4500,
}) {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    console.error('GROQ_API_KEY is missing.');
    return null;
  }

  if (!requestedModel) {
    console.error('No AI model was specified for this request.');
    return null;
  }

  // Only allow the two models configured for this project.
  const allowedModels = [
    process.env.LLM_COMMENTARY_MODEL,
    process.env.LLM_SUMMARY_MODEL,
    process.env.LLM_ASK_MODEL,
  ].filter(Boolean);

  if (!allowedModels.includes(requestedModel)) {
    console.error(`Unconfigured Groq model requested: ${requestedModel}`);
    return null;
  }

  const cooldownKey = `${GROQ_API_URL}:${requestedModel}`;
  const cooldownUntil = modelCooldowns.get(cooldownKey) || 0;

  if (Date.now() < cooldownUntil) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: requestedModel,
        messages: [
          ...(system
            ? [{ role: 'system', content: system }]
            : []),
          { role: 'user', content: user },
        ],
        max_completion_tokens: maxTokens,
        reasoning_effort: 'low',
        include_reasoning: false,
        temperature,
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      const cooldownMs = getRateLimitCooldownMs(response);

      modelCooldowns.set(
        cooldownKey,
        Date.now() + cooldownMs
      );

      const lastLogAt = lastRateLimitLogs.get(cooldownKey) || 0;

      if (Date.now() - lastLogAt > cooldownMs) {
        console.warn(
          `Groq model ${requestedModel} rate limited. ` +
          `Using local fallback for ${Math.ceil(cooldownMs / 1000)} seconds.`
        );

        lastRateLimitLogs.set(cooldownKey, Date.now());
      }

      return null;
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');

      console.error(
        `Groq API error (${response.status}):`,
        errorText.slice(0, 300)
      );

      return null;
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;

    return typeof content === 'string'
      ? content.trim()
      : null;
  } catch (error) {
    console.error(
      'Groq API request failed:',
      error.message
    );

    return null;
  } finally {
    clearTimeout(timer);
  }
}
