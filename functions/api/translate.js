import { jsonResponse, fetchWithTimeout } from './_utils.js';

function splitLongText(text, maxLen = 420) {
  if (text.length <= maxLen) return [text];
  const sents = text.split(/(?<=[.!?])\s+/);
  const chunks = [];
  let cur = '';
  for (const s of sents) {
    if (cur.length > 0 && cur.length + s.length + 1 > maxLen) {
      chunks.push(cur);
      cur = s;
    } else {
      cur = cur.length > 0 ? `${cur} ${s}` : s;
    }
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

async function translateCore(text, aiConfig = null) {
  const trimmed = (text || '').trim();
  if (!trimmed) return { text: '', translation: '', mode: 'empty', wordNotes: [] };

  // 1. Optional user-configured AI API
  if (aiConfig && aiConfig.apiKey) {
    try {
      const baseUrl = (aiConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const model = aiConfig.model || 'gpt-4o-mini';
      const resp = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aiConfig.apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: '你是一位专业的英汉翻译与英语阅读助教。请将用户给出的英文翻译成自然流畅的中文，只输出中文译文。' },
            { role: 'user', content: trimmed }
          ],
          temperature: 0.2
        })
      }, 15000);
      if (resp.ok) {
        const data = await resp.json();
        const aiTrans = data?.choices?.[0]?.message?.content?.trim();
        if (aiTrans) return { text: trimmed, translation: aiTrans, mode: 'ai', wordNotes: [] };
      }
    } catch {}
  }

  // 2. Primary free full-paragraph translator: Youdao jsonapi_s
  try {
    const chunks = splitLongText(trimmed, 420);
    const parts = [];
    for (const chunk of chunks) {
      const resp = await fetchWithTimeout(
        `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(chunk)}&le=en`,
        {},
        7000
      );
      if (resp.ok) {
        const data = await resp.json();
        const t = data?.fanyi?.tran?.trim();
        if (t) parts.push(t);
      }
    }
    if (parts.length > 0) {
      return { text: trimmed, translation: parts.join('').trim(), mode: 'youdao', wordNotes: [] };
    }
  } catch {}

  // 3. Fallback: Google Translate free endpoint
  try {
    const resp = await fetchWithTimeout(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(trimmed)}`,
      {},
      5000
    );
    if (resp.ok) {
      const data = await resp.json();
      const gt = Array.isArray(data?.[0]) ? data[0].map((seg) => seg?.[0] || '').join('').trim() : '';
      if (gt) return { text: trimmed, translation: gt, mode: 'google', wordNotes: [] };
    }
  } catch {}

  // 4. Fallback: MyMemory
  try {
    const resp = await fetchWithTimeout(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=en|zh-CN&de=readflow@example.com`,
      {},
      5000
    );
    if (resp.ok) {
      const data = await resp.json();
      const mt = data?.responseData?.translatedText || '';
      if (mt && !/MYMEMORY WARNING/i.test(mt)) {
        return { text: trimmed, translation: mt.trim(), mode: 'mymemory', wordNotes: [] };
      }
    }
  } catch {}

  return { text: trimmed, translation: '', mode: 'unavailable', wordNotes: [] };
}

export async function onRequestOptions() {
  return jsonResponse({ ok: true });
}

export async function onRequestGet({ request }) {
  const { searchParams } = new URL(request.url);
  const text = searchParams.get('text') || '';
  const data = await translateCore(text);
  return jsonResponse({ ok: true, data });
}

export async function onRequestPost({ request }) {
  const body = await request.json().catch(() => ({}));
  const data = await translateCore(body.text || '', body.aiConfig || null);
  return jsonResponse({ ok: true, data });
}
