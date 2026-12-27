import { jsonResponse, fetchWithTimeout } from './_utils.js';

export async function onRequestGet({ request }) {
  const { searchParams } = new URL(request.url);
  const rawWord = searchParams.get('word') || '';
  const clean = rawWord.toLowerCase().replace(/[^a-z'-]/g, '').replace(/^[-']+|[-']+$/g, '');

  const result = {
    word: clean || rawWord,
    ukPhone: '',
    usPhone: '',
    explains: [],
    examTags: [],
    sentences: [],
    source: 'youdao'
  };

  if (!clean) return jsonResponse({ ok: true, data: result });

  try {
    const resp = await fetchWithTimeout(`https://dict.youdao.com/jsonapi?q=${encodeURIComponent(clean)}`, {}, 5000);
    if (resp.ok) {
      const data = await resp.json();
      const w = data?.ec?.word?.[0];
      if (w) {
        if (w.ukphone) result.ukPhone = String(w.ukphone);
        if (w.usphone) result.usPhone = String(w.usphone);
        if (Array.isArray(w.trs)) {
          result.explains = w.trs
            .map((t) => t?.tr?.[0]?.l?.i?.join('') || '')
            .filter(Boolean);
        }
      }
      if (Array.isArray(data?.ec?.exam_type)) {
        result.examTags = data.ec.exam_type;
      }
      const pairs = data?.blng_sents_part?.['sentence-pair'];
      if (Array.isArray(pairs)) {
        result.sentences = pairs.slice(0, 2).map((s) => ({
          en: String(s.sentence || ''),
          zh: String(s['sentence-translation'] || '')
        })).filter((s) => s.en);
      }
    }
  } catch {}

  if (result.explains.length === 0) {
    try {
      const resp = await fetchWithTimeout(
        `https://dict.youdao.com/suggest?num=1&ver=3.0&doctype=json&cache=false&le=en&q=${encodeURIComponent(clean)}`,
        {},
        4000
      );
      if (resp.ok) {
        const sug = await resp.json();
        const exp = sug?.data?.entries?.[0]?.explain;
        if (exp) {
          result.explains = [String(exp)];
          result.source = 'youdao-suggest';
        }
      }
    } catch {}
  }

  if (result.explains.length === 0) {
    try {
      const resp = await fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`, {}, 4000);
      if (resp.ok) {
        const fd = await resp.json();
        const entry = fd?.[0];
        if (entry) {
          if (!result.ukPhone && entry.phonetic) result.ukPhone = String(entry.phonetic).replace(/\//g, '');
          result.explains = (entry.meanings || []).slice(0, 2).map((m) => {
            const def = m?.definitions?.[0]?.definition;
            return def ? `[${m.partOfSpeech}] ${def}` : '';
          }).filter(Boolean);
          result.source = 'freedict';
        }
      }
    } catch {}
  }

  return jsonResponse(
    { ok: true, data: result },
    200,
    { 'Cache-Control': 'public, max-age=86400' }
  );
}
