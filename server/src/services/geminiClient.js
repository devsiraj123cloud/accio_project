
const GEMINI_API_URL =
  'https://generativelanguage.googleapis.com/v1beta/models';

export async function callGeminiModeration({ system, user }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.MODERATION_MODEL;

  if (!apiKey || !model) {
    console.error('Gemini moderation configuration is missing.');
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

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
            temperature: 0,
            maxOutputTokens: 40,
            responseMimeType: 'text/plain',
          },
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('Gemini API error:', response.status, errorBody);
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
    console.error('Gemini moderation request failed:', error.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
