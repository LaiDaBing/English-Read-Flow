// ReadFlow Chrome Extension - Background Service Worker (Manifest V3)
const dictCache = new Map();
const transCache = new Map();

async function fetchJson(url, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(id);
  }
}

async function lookupWord(rawWord) {
  const clean = (rawWord || '')
    .toLowerCase()
    .replace(/[^a-z'-]/g, '')
    .replace(/^[-']+|[-']+$/g, '');

  if (!clean) {
    return { word: rawWord, ukPhone: '', usPhone: '', explains: [], examTags: [], sentences: [] };
  }
  if (dictCache.has(clean)) return dictCache.get(clean);

  const result = {
    word: clean,
    ukPhone: '',
    usPhone: '',
    explains: [],
    examTags: [],
    sentences: []
  };

  try {
    const data = await fetchJson(`https://dict.youdao.com/jsonapi?q=${encodeURIComponent(clean)}`);
    const w = data?.ec?.word?.[0];
    if (w) {
      if (w.ukphone) result.ukPhone = String(w.ukphone);
      if (w.usphone) result.usPhone = String(w.usphone);
      if (Array.isArray(w.trs)) {
        result.explains = w.trs.map((t) => t?.tr?.[0]?.l?.i?.join('') || '').filter(Boolean);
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
  } catch {}

  if (result.explains.length === 0) {
    try {
      const sug = await fetchJson(
        `https://dict.youdao.com/suggest?num=1&ver=3.0&doctype=json&cache=false&le=en&q=${encodeURIComponent(clean)}`
      );
      const exp = sug?.data?.entries?.[0]?.explain;
      if (exp) result.explains = [String(exp)];
    } catch {}
  }

  if (result.explains.length === 0) {
    try {
      const fd = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
      const entry = fd?.[0];
      if (entry) {
        if (!result.ukPhone && entry.phonetic) result.ukPhone = String(entry.phonetic).replace(/\//g, '');
        result.explains = (entry.meanings || []).slice(0, 2).map((m) => {
          const def = m?.definitions?.[0]?.definition;
          return def ? `[${m.partOfSpeech}] ${def}` : '';
        }).filter(Boolean);
      }
    } catch {}
  }

  if (result.explains.length > 0) {
    dictCache.set(clean, result);
  }
  return result;
}

async function translateSentence(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return { translation: '' };
  const key = trimmed.toLowerCase();
  if (transCache.has(key)) return transCache.get(key);

  const chunks = [];
  if (trimmed.length <= 420) {
    chunks.push(trimmed);
  } else {
    const sents = trimmed.split(/(?<=[.!?])\s+/);
    let cur = '';
    for (const s of sents) {
      if (cur.length > 0 && cur.length + s.length + 1 > 420) {
        chunks.push(cur);
        cur = s;
      } else {
        cur = cur.length > 0 ? `${cur} ${s}` : s;
      }
    }
    if (cur) chunks.push(cur);
  }

  const parts = [];
  for (const chunk of chunks) {
    try {
      const data = await fetchJson(
        `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(chunk)}&le=en`,
        7000
      );
      const t = data?.fanyi?.tran?.trim();
      if (t) parts.push(t);
    } catch {}
  }

  const res = { translation: parts.join('').trim() };
  if (res.translation) transCache.set(key, res);
  return res;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'LOOKUP_WORD') {
    lookupWord(msg.word)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg?.type === 'TRANSLATE_TEXT') {
    translateSentence(msg.text)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
