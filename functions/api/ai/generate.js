import { jsonResponse, fetchWithTimeout } from '../_utils.js';

export async function onRequestOptions() {
  return jsonResponse({ ok: true });
}

export async function onRequestPost({ request }) {
  const body = await request.json().catch(() => ({}));
  const ai = body.aiConfig;
  if (!ai || !ai.apiKey) {
    return jsonResponse({ ok: false, fallback: true, message: '未配置 API Key，已使用本地智能引擎生成文章。' });
  }

  try {
    const baseUrl = (ai.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = ai.model || 'gpt-4o-mini';
    const wordsList = Array.isArray(body.words) ? body.words.join(', ') : '';
    const level = body.level || 'CET-4';
    const lengthLabel = body.length === 'short'
      ? '150-220 words'
      : body.length === 'long'
        ? '380-480 words'
        : '250-330 words';
    const topic = body.topic || 'current life, technology, and culture';

    const prompt = `Write an engaging, natural English reading article (${lengthLabel}) tailored for a ${level} learner about ${topic}. Naturally include ALL of these target vocabulary words in context: ${wordsList}. Return strict JSON with keys: title (string), paragraphs (array of strings).`;

    const resp = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are an expert English reading editor. Output valid JSON only, no markdown fences.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7
      })
    }, 25000);

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    let content = data?.choices?.[0]?.message?.content || '';
    content = content.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
    const article = JSON.parse(content);
    return jsonResponse({ ok: true, article });
  } catch (err) {
    return jsonResponse({ ok: false, fallback: true, error: String(err?.message || err) });
  }
}
