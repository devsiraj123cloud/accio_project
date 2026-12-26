const DEFAULT_HF_URL = 'https://router.huggingface.co/v1/chat/completions';
const RATE_LIMIT_COOLDOWN_MS = 30_000;
let rateLimitedUntil = 0;
let lastRateLimitLogAt = 0;
let cachedFallbackModels = [];
let cachedModelsUrl = null;
let workingModel = null;
let workingModelUrl = null;

async function getAlternativeModels(provider, currentModel) {
  const modelsUrl = provider.url.replace(/\/chat\/completions(?:\?.*)?$/, '/models');
  if (cachedModelsUrl === modelsUrl && cachedFallbackModels.length) {
    return cachedFallbackModels.filter((model) => model !== currentModel);
  }

  try {
    const response = await fetch(modelsUrl, {
      headers: { Authorization: `Bearer ${provider.token}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return [];

    const payload = await response.json();
    const models = (payload?.data || payload?.models || [])
      .map((item) => typeof item === 'string' ? item : item?.id || item?.name)
      .filter((id) => typeof id === 'string' && id)
      .map((id) => id.replace(/^models\//, ''))
      // Gemini's native model list also contains Gemma, audio, image, and
      // other models that are not suitable for this chat-completions client.
      .filter((id) => /^gemini-/i.test(id))
      .filter((id) => !/embed|whisper|audio|tts|image|vision|moderation/i.test(id))
      .filter((id) => id !== currentModel.replace(/^models\//, ''));
    cachedFallbackModels = [...new Set(models)].slice(0, 12);
    cachedModelsUrl = modelsUrl;
    return cachedFallbackModels;
  } catch {
    return [];
  }
}

function resolveProvider() {
  // Generic LLM_* settings always take precedence and allow any compatible API.
  if (process.env.LLM_BASE_URL || process.env.LLM_API_KEY) {
    const url = process.env.LLM_BASE_URL || DEFAULT_HF_URL;
    return {
      name: /https?:\/\/(localhost|127\.0\.0\.1):11434\//i.test(url) ? 'Ollama' : 'custom',
      url,
      token: process.env.LLM_API_KEY || process.env.GROK_API_KEY || process.env.XAI_API_KEY || process.env.GROQ_API_KEY || process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY,
      model: process.env.LLM_MODEL || process.env.HF_MODEL || 'meta-llama/Llama-3.1-8B-Instruct',
    };
  }

  if (process.env.GROK_API_KEY || process.env.XAI_API_KEY) {
    return {
      name: 'Grok (xAI)',
      url: 'https://api.x.ai/v1/chat/completions',
      token: process.env.GROK_API_KEY || process.env.XAI_API_KEY,
      model: process.env.LLM_MODEL || 'grok-3-mini',
    };
  }

  if (process.env.GROQ_API_KEY) {
    return {
      name: 'Groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      token: process.env.GROQ_API_KEY,
      model: process.env.LLM_MODEL || 'llama-3.1-8b-instant',
    };
  }

  const token = process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY;
  return token
    ? {
        name: 'Hugging Face',
        url: process.env.LLM_BASE_URL || DEFAULT_HF_URL,
        token,
        model: process.env.LLM_MODEL || process.env.HF_MODEL || 'meta-llama/Llama-3.1-8B-Instruct',
      }
    : null;
}

export function getConfiguredProviderInfo() {
  const provider = resolveProvider();
  return provider ? { name: provider.name, model: provider.model } : null;
}

/** Calls a configured OpenAI-compatible chat provider. Returns null on failure. */
export async function callHuggingFaceChat({ system, user,model: requestedModel, maxTokens = 120, temperature = 0.2, timeoutMs = 4500 }) {
  const provider = resolveProvider();
  if (!provider?.token) return null;
  if (Date.now() < rateLimitedUntil) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let model = requestedModel || (
  workingModelUrl === provider.url && workingModel
    ? workingModel
    : provider.model
);

  async function requestModel(model) {
    return fetch(provider.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
  model,
  messages: [
    ...(system ? [{ role: 'system', content: system }] : []),
    { role: 'user', content: user },
  ],
  ...(provider.url.includes('api.groq.com')
    ? {
        max_completion_tokens: maxTokens,
        reasoning_effort: 'low',
        include_reasoning: false,
      }
    : {
        max_tokens: maxTokens,
      }),
  temperature,
}),
      signal: controller.signal,
    });
  }

  try {
    let res = await requestModel(model);

    // If the selected model is busy, query this provider's advertised models
    // and try a small number of alternatives before falling back locally.
    if ([502, 503, 504].includes(res.status)) {
      const alternatives = await getAlternativeModels(provider, model);
      const requestedModel = model;
      for (const candidate of alternatives.slice(0, 2)) {
        console.warn(`${provider.name} model ${requestedModel} is temporarily unavailable; trying ${candidate}.`);
        res = await requestModel(candidate);
        if (res.ok) {
          workingModel = candidate;
          workingModelUrl = provider.url;
          break;
        }
        if (res.status === 429) break;
        if (![404, 502, 503, 504].includes(res.status)) break;
      }
    }

    if (res.status === 429) {
      rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      if (Date.now() - lastRateLimitLogAt > RATE_LIMIT_COOLDOWN_MS) {
        console.warn(`${provider.name} rate limit reached (429); using grounded local responses for 30s.`);
        lastRateLimitLogAt = Date.now();
      }
      return null;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if ([502, 503, 504].includes(res.status)) {
        rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        if (Date.now() - lastRateLimitLogAt > RATE_LIMIT_COOLDOWN_MS) {
          console.warn(`${provider.name} models are temporarily unavailable (${res.status}); using grounded fallback for 30s. ${errText.slice(0, 180)}`);
          lastRateLimitLogAt = Date.now();
        }
      } else {
        console.warn(`${provider.name} API error: ${res.status} ${errText.slice(0, 300)}`);
      }
      return null;
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content.trim() : null;
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.warn(`${provider.name} API call failed:`, err.message);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}
