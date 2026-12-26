const GEMINI_API_URL =
  'https://generativelanguage.googleapis.com/v1beta/models';

export async function callGeminiText({
  system,
  user,
  model = process.env.GEMINI_SUMMARY_MODEL,
  maxTokens = 120,
  temperature = 0.2,
  timeoutMs = 5000,
}) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey || !model) {
    console.error('Gemini API key or model configuration is missing.');
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(
      `${GEMINI_API_URL}/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: system }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: user }],
            },
          ],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            responseMimeType: 'text/plain',
          },
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('Gemini API error:', response.status, errorBody.slice(0, 300));
      return null;
    }

    const data = await response.json();
    return (
      data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('')
        .trim() || null
    );
  } catch (error) {
    console.error('Gemini API request failed:', error.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function callGeminiModeration({ system, user }) {
  return callGeminiText({
    system,
    user,
    model: process.env.MODERATION_MODEL,
    maxTokens: 40,
    temperature: 0,
    timeoutMs: 5000,
  });
}
