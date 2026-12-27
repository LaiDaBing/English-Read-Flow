const enabledToggle = document.getElementById('enabledToggle');
const singleToggle = document.getElementById('singleToggle');
const vocabCount = document.getElementById('vocabCount');
const recentList = document.getElementById('recentList');
const exportBtn = document.getElementById('exportBtn');

let currentVocab = [];

function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function renderVocab(list) {
  currentVocab = list;
  vocabCount.textContent = `${list.length} 个`;
  if (list.length === 0) {
    recentList.innerHTML = '<div class="empty">还没有收藏生词，去网页 Alt+单击单词试试吧</div>';
    return;
  }
  recentList.innerHTML = list.slice(0, 12).map((v) => `
    <div class="item">
      <strong>${escapeHtml(v.word)}</strong>
      <span>${escapeHtml(v.meaning || '')}</span>
    </div>
  `).join('');
}

chrome.storage.local.get(['rf_prefs', 'rf_vocab'], (res) => {
  const prefs = { enabled: true, singleClickMode: false, ...(res.rf_prefs || {}) };
  enabledToggle.checked = prefs.enabled;
  singleToggle.checked = prefs.singleClickMode;
  renderVocab(Array.isArray(res.rf_vocab) ? res.rf_vocab : []);
});

function savePrefs() {
  chrome.storage.local.set({
    rf_prefs: {
      enabled: enabledToggle.checked,
      singleClickMode: singleToggle.checked
    }
  });
}

enabledToggle.addEventListener('change', savePrefs);
singleToggle.addEventListener('change', savePrefs);

exportBtn.addEventListener('click', () => {
  const blob = new Blob(
    [JSON.stringify({ vocab: currentVocab, exportedAt: new Date().toISOString() }, null, 2)],
    { type: 'application/json' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `readflow-chrome-vocab-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});
