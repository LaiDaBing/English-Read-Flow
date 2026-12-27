import { jsonResponse, stripHtml, countWords, estimateLevel, fetchWithTimeout } from './_utils.js';

export async function onRequestGet({ request }) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get('url') || '';
  if (!url || !/^https?:\/\//i.test(url)) {
    return jsonResponse({ ok: false, paragraphs: [], wordCount: 0, level: '' });
  }

  try {
    const resp = await fetchWithTimeout(url, {}, 8000);
    if (!resp.ok) return jsonResponse({ ok: false, paragraphs: [], wordCount: 0, level: '' });
    const html = await resp.text();

    let scope = html;
    const art = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
    if (art) scope = art[1];
    else {
      const main = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
      if (main) scope = main[1];
    }

    scope = scope.replace(/<(script|style|nav|header|footer|aside|figure|noscript|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
    const pMatches = scope.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi);
    const paragraphs = [];
    const seen = new Set();

    for (const m of pMatches) {
      const txt = stripHtml(m[1]);
      if (txt.length < 45) continue;
      if (/^(advertisement|subscribe|sign up|follow us|copyright|all rights reserved|cookie|privacy policy|terms of use|read more|share this|image source|photo credit|\(image credit|get the best of|we use cookies)/i.test(txt)) continue;
      if (/©|All rights reserved/i.test(txt)) continue;
      const key = txt.slice(0, 50).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      paragraphs.push(txt);
      if (paragraphs.length >= 28) break;
    }

    const joined = paragraphs.join(' ');
    const wordCount = countWords(joined);
    const level = paragraphs.length > 0 ? estimateLevel(joined) : '';

    return jsonResponse(
      { ok: paragraphs.length >= 3, paragraphs, wordCount, level },
      200,
      { 'Cache-Control': 'public, max-age=1800' }
    );
  } catch {
    return jsonResponse({ ok: false, paragraphs: [], wordCount: 0, level: '' });
  }
}
