import {
  jsonResponse,
  stripHtml,
  countWords,
  estimateLevel,
  cleanParagraphs,
  inferCategory,
  simpleHash,
  fetchWithTimeout
} from './_utils.js';

const FEEDS = [
  { name: 'The Conversation', category: 'world', url: 'https://theconversation.com/global/articles.atom', maxItems: 14 },
  { name: 'Aeon Magazine', category: 'education', url: 'https://aeon.co/feed.rss', maxItems: 6 },
  { name: 'ScienceDaily', category: 'science', url: 'https://www.sciencedaily.com/rss/all.xml', maxItems: 8 },
  { name: 'The Guardian', category: 'world', url: 'https://www.theguardian.com/world/rss', maxItems: 8 },
  { name: 'BBC World', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', maxItems: 6 },
  { name: 'BBC Tech', category: 'tech', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', maxItems: 6 },
  { name: 'BBC Science', category: 'science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', maxItems: 6 },
  { name: 'BBC Education', category: 'education', url: 'https://feeds.bbci.co.uk/news/education/rss.xml', maxItems: 5 },
  { name: 'NPR News', category: 'world', url: 'https://feeds.npr.org/1001/rss.xml', maxItems: 5 },
  { name: 'Global Times', category: 'china', url: 'https://www.globaltimes.cn/rss/outbrain.xml', maxItems: 5 },
  { name: 'Xinhua English', category: 'china', url: 'http://www.news.cn/english/rss/worldrss.xml', maxItems: 5 }
];

function extractTag(block, tagRegex) {
  const m = block.match(tagRegex);
  return m ? m[1] : '';
}

function extractLink(block) {
  const atomAlt = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (atomAlt) return atomAlt[1].trim();
  const atomHref = block.match(/<link[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*\/?>/i);
  if (atomHref) return atomHref[1].trim();
  const rssLink = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
  if (rssLink) return stripHtml(rssLink[1]).trim();
  return '';
}

function parseFeedXml(xml, feed) {
  const blocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
  const items = [];
  for (const block of blocks) {
    if (items.length >= feed.maxItems) break;
    const rawTitle = extractTag(block, /<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = stripHtml(rawTitle);
    if (!title || title.length < 15) continue;

    const link = extractLink(block);
    const rawDesc = extractTag(block, /<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/i);
    const rawContent = extractTag(block, /<(?:content:encoded|content)[^>]*>([\s\S]*?)<\/(?:content:encoded|content)>/i);
    const bestRaw = rawContent.length > rawDesc.length ? rawContent : rawDesc;
    const bestBody = stripHtml(bestRaw);
    let paragraphs = cleanParagraphs(bestBody);
    if (paragraphs.length === 0 && bestBody.length >= 45) paragraphs = [bestBody];
    if (paragraphs.length === 0) continue;

    const pubDate = stripHtml(extractTag(block, /<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i));
    const wc = countWords(title + ' ' + paragraphs.join(' '));
    const level = estimateLevel(paragraphs.join(' '));
    const length = wc < 180 ? 'short' : wc < 450 ? 'medium' : 'long';
    const category = inferCategory(title + ' ' + paragraphs[0], feed.category);
    const norm = title.toLowerCase().replace(/[^a-z0-9]/g, '');

    items.push({
      id: `rss_${simpleHash(norm)}`,
      norm,
      title,
      source: feed.name,
      category,
      url: link,
      publishedAt: pubDate,
      paragraphs,
      wordCount: wc,
      level,
      length,
      isFullText: wc >= 220,
      isLive: true
    });
  }
  return items;
}

export async function onRequestGet() {
  const results = await Promise.allSettled(
    FEEDS.map(async (feed) => {
      const resp = await fetchWithTimeout(feed.url, {}, 7500);
      if (!resp.ok) return [];
      const xml = await resp.text();
      return parseFeedXml(xml, feed);
    })
  );

  const seen = new Set();
  const articles = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      if (seen.has(item.norm)) continue;
      seen.add(item.norm);
      const { norm, ...clean } = item;
      articles.push(clean);
    }
  }

  articles.sort((a, b) => (b.wordCount || 0) - (a.wordCount || 0));

  return jsonResponse(
    {
      ok: true,
      count: articles.length,
      cachedAt: new Date().toISOString(),
      articles
    },
    200,
    { 'Cache-Control': 'public, max-age=600' }
  );
}
