// Shared helpers for Cloudflare Pages Functions (zero dependencies)

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      ...extraHeaders
    }
  });
}

export function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&rsquo;/gi, '’')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rdquo;/gi, '”')
    .replace(/&ldquo;/gi, '“')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–');
}

export function stripHtml(html = '') {
  if (!html) return '';
  let text = decodeEntities(html);
  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n\n');
  text = text.replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text);
  text = text.replace(/\r/g, '');
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

export function countWords(text = '') {
  const m = text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g);
  return m ? m.length : 0;
}

export function estimateLevel(text = '') {
  const words = text.match(/[A-Za-z]{2,}/g) || [];
  if (words.length === 0) return 'CET-4';
  let totalLen = 0;
  let longCount = 0;
  for (const w of words) {
    totalLen += w.length;
    if (w.length >= 8) longCount++;
  }
  const avgLen = totalLen / words.length;
  const longRatio = longCount / words.length;
  if (avgLen < 4.6 && longRatio < 0.10) return 'A2';
  if (avgLen < 5.15 && longRatio < 0.17) return 'CET-4';
  if (avgLen < 5.65 && longRatio < 0.24) return 'CET-6';
  return 'IELTS';
}

export function cleanParagraphs(rawBody = '') {
  if (!rawBody) return [];
  let body = rawBody
    .replace(/\(Image credit:[^)]*\)/gi, '')
    .replace(/Continue reading\.\.\./gi, '')
    .replace(/Read more:.*$/gim, '')
    .replace(/Sign up (?:to|for) our .*?newsletter.*$/gim, '')
    .replace(/This article is republished from .*$/gim, '')
    .replace(/Photo by .*?$/gim, '');

  return body
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) =>
      p.length >= 35 &&
      !/^(advertisement|subscribe|follow us|copyright|all rights reserved|click here|read more|share this|cookie)/i.test(p)
    );
}

export function inferCategory(text = '', defaultCat = 'world') {
  const t = text.toLowerCase();
  if (/\b(ai|artificial intelligence|robot|chip|software|cyber|digital|tech|smartphone|algorithm|quantum)\b/.test(t)) return 'tech';
  if (/\b(climate|carbon|planet|species|ocean|forest|energy|solar|science|brain|sleep|health|virus|space|nasa|dna|biology|research)\b/.test(t)) return 'science';
  if (/\b(china|beijing|shanghai|chinese)\b/.test(t)) return 'china';
  if (/\b(school|student|university|education|book|history|art|culture|museum|music|film|psychology|philosophy)\b/.test(t)) return 'education';
  return defaultCat;
}

export function simpleHash(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        ...(options.headers || {})
      }
    });
  } finally {
    clearTimeout(id);
  }
}
