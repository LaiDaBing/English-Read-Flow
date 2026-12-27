import { jsonResponse } from './_utils.js';

// 云端多用户模式：每位用户的生词本与遗忘曲线记录独立保存在各自浏览器的 localStorage 中
export async function onRequestGet() {
  return jsonResponse({ cloud: true, vocab: [], history: [], settings: null });
}

export async function onRequestPost() {
  return jsonResponse({ ok: true, cloud: true });
}
