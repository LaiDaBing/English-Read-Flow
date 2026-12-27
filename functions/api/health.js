import { jsonResponse } from './_utils.js';

export async function onRequestGet() {
  return jsonResponse({ ok: true, runtime: 'cloudflare-pages', time: new Date().toISOString() });
}
