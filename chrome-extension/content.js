// ReadFlow Chrome Extension - Content Script (Alt + Click to lookup word)
(function () {
  if (window.__readflowExtLoaded) return;
  window.__readflowExtLoaded = true;

  const DEFAULT_PREFS = { enabled: true, singleClickMode: false };
  let prefs = { ...DEFAULT_PREFS };
  let vocabList = [];

  // Load initial preferences & saved vocabulary
  chrome.storage.local.get(['rf_prefs', 'rf_vocab'], (res) => {
    if (res.rf_prefs) prefs = { ...DEFAULT_PREFS, ...res.rf_prefs };
    if (Array.isArray(res.rf_vocab)) vocabList = res.rf_vocab;
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.rf_prefs?.newValue) prefs = { ...DEFAULT_PREFS, ...changes.rf_prefs.newValue };
    if (Array.isArray(changes.rf_vocab?.newValue)) vocabList = changes.rf_vocab.newValue;
  });

  // Shadow DOM host to isolate popup styling from host page CSS
  let host = null;
  let shadow = null;
  let card = null;
  let currentEntry = null;

  function ensureCard() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement('div');
    host.id = 'readflow-dict-host';
    host.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;pointer-events:none;';
    shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: "Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; }
        .card {
          position: fixed;
          pointer-events: auto;
          width: min(350px, calc(100vw - 24px));
          background: #FFFDF9;
          color: #1F2623;
          border: 1px solid #DFD6C5;
          border-radius: 14px;
          padding: 14px 16px;
          box-shadow: 0 14px 36px rgba(20, 26, 23, 0.22);
          display: none;
          line-height: 1.55;
        }
        .card.open { display: block; animation: rfFade 0.14s ease; }
        @keyframes rfFade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
        .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
        .word-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .word { font-family: Georgia, serif; font-size: 20px; font-weight: 700; color: #1E4E46; }
        .phone { font-size: 12px; color: #7C857F; margin-top: 2px; }
        .icon-btn {
          border: 1px solid #E2DACB; background: #F5F0E6; color: #3A433F;
          width: 26px; height: 26px; border-radius: 7px; cursor: pointer;
          display: inline-grid; place-items: center; font-size: 13px; padding: 0;
        }
        .icon-btn:hover { background: #E5EFEA; color: #1E4E46; }
        .close { border: none; background: transparent; font-size: 18px; color: #7C857F; }
        .tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 7px 0; }
        .tag {
          font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 5px;
          background: #F1ECE2; color: #5C6660; border: 1px solid #E2DACB;
        }
        .body { font-size: 13px; max-height: 220px; overflow-y: auto; margin: 6px 0 10px; }
        .exp { margin-bottom: 4px; }
        .sent { margin-top: 8px; padding-top: 8px; border-top: 1px dashed #E2DACB; font-size: 12px; color: #5C6660; }
        .sent .en { font-family: Georgia, serif; color: #1F2623; margin-bottom: 2px; }
        .muted { color: #848E88; font-size: 13px; }
        .foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-top: 6px; border-top: 1px solid #EFE9DC; }
        .hint { font-size: 11px; color: #8C948F; }
        .btn {
          border: 1px solid transparent; border-radius: 8px; padding: 5px 11px;
          font-size: 12px; font-weight: 600; cursor: pointer;
        }
        .btn-primary { background: #1E4E46; color: #fff; }
        .btn-primary:hover { background: #163C35; }
        .btn-saved { background: #F1ECE2; color: #1E4E46; border-color: #D5CCB9; }
      </style>
      <div class="card" id="rfCard" role="dialog" aria-label="ReadFlow 词典">
        <div class="head">
          <div>
            <div class="word-row">
              <span class="word" id="rfWord"></span>
              <button class="icon-btn" id="rfSpeak" title="朗读">🔊</button>
            </div>
            <div class="phone" id="rfPhone"></div>
          </div>
          <button class="icon-btn close" id="rfClose" title="关闭 (Esc)">×</button>
        </div>
        <div class="tags" id="rfTags"></div>
        <div class="body" id="rfBody"></div>
        <div class="foot">
          <span class="hint">ReadFlow · Alt+单击</span>
          <button class="btn btn-primary" id="rfSaveBtn">+ 收藏生词</button>
        </div>
      </div>
    `;

    document.documentElement.appendChild(host);
    card = shadow.getElementById('rfCard');

    shadow.getElementById('rfClose').addEventListener('click', hideCard);
    shadow.getElementById('rfSpeak').addEventListener('click', () => {
      if (currentEntry?.word) speak(currentEntry.word);
    });
    shadow.getElementById('rfSaveBtn').addEventListener('click', toggleSaveWord);
  }

  function speak(text) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  }

  function hideCard() {
    if (card) card.classList.remove('open');
  }

  function positionCard(clientX, clientY) {
    card.classList.add('open');
    const rect = card.getBoundingClientRect();
    let left = clientX - rect.width / 2;
    left = Math.max(12, Math.min(window.innerWidth - rect.width - 12, left));
    let top = clientY + 16;
    if (top + rect.height > window.innerHeight - 12) {
      top = Math.max(12, clientY - rect.height - 16);
    }
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function escapeHtml(str = '') {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  function updateSaveBtn() {
    const btn = shadow.getElementById('rfSaveBtn');
    if (!currentEntry || currentEntry.isSentence) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = 'inline-block';
    const exists = vocabList.some((v) => v.word.toLowerCase() === currentEntry.word.toLowerCase());
    if (exists) {
      btn.textContent = '✓ 已收藏（移出）';
      btn.className = 'btn btn-saved';
    } else {
      btn.textContent = '+ 收藏生词';
      btn.className = 'btn btn-primary';
    }
  }

  function toggleSaveWord() {
    if (!currentEntry || currentEntry.isSentence) return;
    const lower = currentEntry.word.toLowerCase();
    const idx = vocabList.findIndex((v) => v.word.toLowerCase() === lower);
    if (idx !== -1) {
      vocabList.splice(idx, 1);
    } else {
      const now = Date.now();
      vocabList.unshift({
        word: lower,
        phonetic: currentEntry.phonetic || '',
        meaning: currentEntry.meaning || '待补充释义',
        context: currentEntry.context || '',
        stage: 0,
        reviewCount: 0,
        addedAt: now,
        lastReviewedAt: null,
        nextReviewAt: now + 5 * 60000
      });
    }
    chrome.storage.local.set({ rf_vocab: vocabList });
    updateSaveBtn();
  }

  function extractWordFromText(text, offset) {
    const isWordChar = (ch) => /[A-Za-z'-]/.test(ch);
    let start = Math.max(0, Math.min(offset, text.length));
    let end = start;
    if (start > 0 && !isWordChar(text[start] || '') && isWordChar(text[start - 1])) {
      start--;
      end = start;
    }
    if (!isWordChar(text[start] || '')) return null;
    while (start > 0 && isWordChar(text[start - 1])) start--;
    while (end < text.length && isWordChar(text[end])) end++;
    const word = text.slice(start, end).replace(/^[-']+|[-']+$/g, '');
    if (!word || !/[A-Za-z]/.test(word)) return null;
    return { word, context: text.trim().slice(0, 200) };
  }

  // Extract English word & sentence context at exact mouse point (supports Shadow DOM & fallback)
  function getWordAtPoint(x, y, targetEl) {
    // 1. Standard caretRangeFromPoint / caretPositionFromPoint
    let node = null;
    let offset = 0;

    if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        node = pos.offsetNode;
        offset = pos.offset;
      }
    } else if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(x, y);
      if (range) {
        node = range.startContainer;
        offset = range.startOffset;
      }
    }

    if (node && node.nodeType === Node.TEXT_NODE) {
      const hit = extractWordFromText(node.textContent || '', offset);
      if (hit) return hit;
    }

    // 2. Drill into open Shadow DOM if target hosts one
    if (targetEl && targetEl.shadowRoot && targetEl.shadowRoot.caretPositionFromPoint) {
      const sPos = targetEl.shadowRoot.caretPositionFromPoint(x, y);
      if (sPos && sPos.offsetNode && sPos.offsetNode.nodeType === Node.TEXT_NODE) {
        const hit = extractWordFromText(sPos.offsetNode.textContent || '', sPos.offset);
        if (hit) return hit;
      }
    }

    // 3. Fallback: if clicked element is a short single-word span/link/code token
    if (targetEl && targetEl.childNodes && targetEl.childNodes.length === 1 && targetEl.firstChild.nodeType === Node.TEXT_NODE) {
      const raw = (targetEl.textContent || '').trim();
      if (raw.length > 0 && raw.length <= 32 && /^[A-Za-z'-]+$/.test(raw)) {
        const word = raw.replace(/^[-']+|[-']+$/g, '');
        if (word && /[A-Za-z]/.test(word)) {
          return { word, context: (targetEl.parentElement?.textContent || raw).trim().slice(0, 200) };
        }
      }
    }

    return null;
  }

  async function showWordPopup(word, context, x, y) {
    ensureCard();
    currentEntry = { word, context, phonetic: '', meaning: '', isSentence: false };
    shadow.getElementById('rfWord').textContent = word;
    shadow.getElementById('rfPhone').textContent = '';
    shadow.getElementById('rfTags').innerHTML = '';
    shadow.getElementById('rfBody').innerHTML = '<div class="muted">正在查询释义…</div>';
    updateSaveBtn();
    positionCard(x, y);

    chrome.runtime.sendMessage({ type: 'LOOKUP_WORD', word }, (resp) => {
      if (chrome.runtime.lastError || !resp?.ok) {
        shadow.getElementById('rfBody').innerHTML = '<div class="muted">查询失败，请稍后重试</div>';
        return;
      }
      const d = resp.data || {};
      const phonetic = d.usPhone ? `美 /${d.usPhone}/` : (d.ukPhone ? `英 /${d.ukPhone}/` : '');
      currentEntry.phonetic = phonetic;
      currentEntry.meaning = (d.explains && d.explains[0]) || '';

      shadow.getElementById('rfPhone').textContent = phonetic;
      shadow.getElementById('rfTags').innerHTML = (d.examTags || [])
        .slice(0, 5)
        .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
        .join('');

      let html = '';
      if (d.explains && d.explains.length > 0) {
        html += d.explains.slice(0, 5).map((e) => `<div class="exp">${escapeHtml(e)}</div>`).join('');
      } else {
        html += '<div class="muted">暂未查到该词释义</div>';
      }
      if (d.sentences && d.sentences.length > 0) {
        html += d.sentences.slice(0, 2).map((s) => `
          <div class="sent">
            <div class="en">${escapeHtml(s.en)}</div>
            <div>${escapeHtml(s.zh)}</div>
          </div>
        `).join('');
      }
      shadow.getElementById('rfBody').innerHTML = html;
      positionCard(x, y);
    });
  }

  async function showSentencePopup(text, x, y) {
    ensureCard();
    currentEntry = { word: text, isSentence: true };
    shadow.getElementById('rfWord').textContent = '整句翻译';
    shadow.getElementById('rfPhone').textContent = '';
    shadow.getElementById('rfTags').innerHTML = '';
    shadow.getElementById('rfBody').innerHTML = `
      <div class="sent" style="margin-top:0;padding-top:0;border-top:none;">
        <div class="en">${escapeHtml(text)}</div>
      </div>
      <div class="exp muted" id="rfSentZh" style="margin-top:8px;">正在翻译…</div>
    `;
    updateSaveBtn();
    positionCard(x, y);

    chrome.runtime.sendMessage({ type: 'TRANSLATE_TEXT', text }, (resp) => {
      const el = shadow.getElementById('rfSentZh');
      if (!el) return;
      el.classList.remove('muted');
      el.style.color = '#1E4E46';
      el.style.fontWeight = '500';
      el.textContent = resp?.data?.translation || '暂未获取到译文，请稍后重试';
      positionCard(x, y);
    });
  }

  // Listen for Alt + Click (or Single Click when enabled in popup)
  document.addEventListener('click', (e) => {
    if (host && (e.target === host || e.composedPath().includes(host))) return;

    if (!prefs.enabled) {
      hideCard();
      return;
    }

    const isAltTrigger = e.altKey && !e.ctrlKey && !e.metaKey;
    const isInteractive = Boolean(e.target.closest('a, button, input, textarea, select, [contenteditable="true"]'));
    const isSingleTrigger = prefs.singleClickMode && !isInteractive;

    if (!isAltTrigger && !isSingleTrigger) {
      hideCard();
      return;
    }

    // If user selected a multi-word English phrase and Alt+Clicks, translate the whole sentence
    const selected = (window.getSelection()?.toString() || '').trim();
    if (isAltTrigger && selected.length >= 6 && /\s/.test(selected) && /[A-Za-z]/.test(selected)) {
      e.preventDefault();
      e.stopPropagation();
      showSentencePopup(selected, e.clientX, e.clientY);
      return;
    }

    const hit = getWordAtPoint(e.clientX, e.clientY, e.target);
    if (!hit) {
      hideCard();
      return;
    }

    // Prevent link navigation when Alt+Clicking a word inside a link
    if (isAltTrigger) {
      e.preventDefault();
      e.stopPropagation();
    }
    showWordPopup(hit.word, hit.context, e.clientX, e.clientY);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideCard();
  });
})();
