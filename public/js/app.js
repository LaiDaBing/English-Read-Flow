(function () {
  const STORAGE_KEY = 'readflow_user_data_v1';
  const DATA = window.ReadFlowData;
  const GEN = window.ReadFlowGenerator;

  const defaultSettings = {
    level: 'CET-4',
    length: 'medium',
    theme: 'paper',
    fontSize: 19,
    speechRate: 0.95,
    aiBaseUrl: '',
    aiModel: '',
    aiApiKey: ''
  };

  const state = {
    news: [],
    currentArticle: null,
    seenIds: new Set(),
    levelFilter: 'CET-4',
    categoryFilter: 'all',
    vocab: [], // { word, phonetic, meaning, context, stage, addedAt, lastReviewedAt, nextReviewAt, reviewCount }
    history: [],
    settings: { ...defaultSettings },
    selectedCandidateWords: new Set(),
    vocabFilter: 'all',
    vocabSearch: '',
    activeWordEl: null,
    activeWordData: null,
    currentSelectionText: '',
    reviewRatings: {},
    bilingualMode: false,
    bilingualRunId: 0
  };

  // ==================== 工具函数 ====================
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function showToast(msg, duration = 2200) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.hidden = true; }, duration);
  }

  function escapeHtml(str = '') {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  function speakText(text) {
    if (!('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音朗读');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = Number(state.settings.speechRate) || 0.95;
    window.speechSynthesis.speak(utter);
  }

  function getVocabMap() {
    const map = new Map();
    for (const item of state.vocab) {
      map.set(item.word.toLowerCase(), item);
    }
    return map;
  }

  function isDue(item) {
    return (item.nextReviewAt || 0) <= Date.now();
  }

  function updateBadges() {
    const dueCount = state.vocab.filter(isDue).length;
    const dueBadge = $('#dueBadge');
    dueBadge.textContent = dueCount;
    dueBadge.hidden = dueCount === 0;
    $('#vocabCountBadge').textContent = state.vocab.length;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme || 'paper');
  }

  function applyFontSize(size) {
    const clamped = Math.max(15, Math.min(26, Number(size) || 19));
    state.settings.fontSize = clamped;
    document.documentElement.style.setProperty('--reader-font-size', `${clamped}px`);
  }

  // ==================== 数据持久化 ====================
  async function loadUserData() {
    // 1. 先读本地 localStorage 快速恢复
    try {
      const localRaw = localStorage.getItem(STORAGE_KEY);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (Array.isArray(parsed.vocab)) state.vocab = parsed.vocab;
        if (Array.isArray(parsed.history)) state.history = parsed.history;
        if (parsed.settings) state.settings = { ...defaultSettings, ...parsed.settings };
      }
    } catch {}

    // 2. 再与本地后端 data/user-data.json 同步
    try {
      const resp = await fetch('/api/data');
      if (resp.ok) {
        const serverData = await resp.json();
        if (Array.isArray(serverData.vocab) && serverData.vocab.length >= state.vocab.length) {
          state.vocab = serverData.vocab;
        }
        if (Array.isArray(serverData.history) && serverData.history.length >= state.history.length) {
          state.history = serverData.history;
        }
        if (serverData.settings) {
          state.settings = { ...defaultSettings, ...serverData.settings };
        }
      }
    } catch {}

    state.levelFilter = state.settings.level || 'CET-4';
    applyTheme(state.settings.theme);
    applyFontSize(state.settings.fontSize);
    syncSettingsUI();
    updateBadges();
  }

  function saveUserData() {
    const payload = {
      vocab: state.vocab,
      history: state.history.slice(0, 60),
      settings: state.settings
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {}
    fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).catch(() => {});
    updateBadges();
  }

  function syncSettingsUI() {
    $('#settingLevel').value = state.settings.level;
    $('#settingLength').value = state.settings.length;
    $('#settingTheme').value = state.settings.theme;
    $('#settingRate').value = state.settings.speechRate;
    $('#settingRateLabel').textContent = `${Number(state.settings.speechRate).toFixed(2)}x`;
    $('#aiBaseUrl').value = state.settings.aiBaseUrl || '';
    $('#aiModel').value = state.settings.aiModel || '';
    $('#aiApiKey').value = state.settings.aiApiKey || '';

    $('#genLevelSelect').value = state.settings.level;
    $('#genLengthSelect').value = state.settings.length;

    $$('#levelFilter button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.value === state.levelFilter);
    });
  }

  // ==================== 视图切换 ====================
  function switchView(viewName) {
    $$('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
    hidePopover();
    hideSelectionBar();
    if (viewName === 'review') renderReviewView();
    if (viewName === 'vocab') renderVocabView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==================== 新闻获取与文章渲染 ====================
  async function fetchNews(force = false) {
    const statusText = $('#newsStatusText');
    const dot = $('#newsStatusBanner .dot');
    dot.className = 'dot live';
    statusText.textContent = force
      ? '正在重新抓取最新英文时事…'
      : '正在连接 BBC / The Guardian / NPR / Global Times / 新华网获取最新英文资讯…';

    try {
      const resp = await fetch(`/api/news${force ? '?refresh=1' : ''}`);
      if (!resp.ok) throw new Error('network');
      const data = await resp.json();
      if (data.ok && Array.isArray(data.articles) && data.articles.length > 0) {
        state.news = data.articles;
        const longCount = data.articles.filter((a) => (a.wordCount || 0) >= 200).length;
        statusText.textContent = `已联网获取 ${data.articles.length} 篇英文资讯与长文（其中 ${longCount} 篇为完整杂志/报纸长文，来源：The Conversation、Aeon、ScienceDaily、The Guardian、BBC、NPR 等）`;
        const isBuiltin = state.currentArticle && !state.currentArticle.isLive && !state.currentArticle.isReview;
        if (!state.currentArticle || isBuiltin || force) {
          showNextArticle();
        }
        return;
      }
      throw new Error('empty');
    } catch {
      if (state.news.length === 0) {
        state.news = [...DATA.BUILTIN_ARTICLES];
      }
      dot.className = 'dot';
      statusText.textContent = '当前无法连接实时新闻源，已切换至内置精选阅读文章（网络恢复后点击“刷新新闻”即可联网）。';
      if (!state.currentArticle) showNextArticle();
    }
  }

  function getFilteredPool() {
    const pool = state.news.length > 0 ? state.news : DATA.BUILTIN_ARTICLES;
    let filtered = pool.filter((a) => {
      const matchLevel = state.levelFilter === 'all' || a.level === state.levelFilter;
      const matchCat = state.categoryFilter === 'all' || a.category === state.categoryFilter;
      return matchLevel && matchCat;
    });
    if (filtered.length === 0 && state.categoryFilter !== 'all') {
      filtered = pool.filter((a) => a.category === state.categoryFilter);
    }
    if (filtered.length === 0) {
      filtered = pool;
    }
    return filtered;
  }

  function showNextArticle() {
    const pool = getFilteredPool();
    // 优先展示 200 词以上的完整报纸/杂志长文
    const longPool = pool.filter((a) => (a.wordCount || 0) >= 200);
    const activePool = longPool.length >= 3 ? longPool : pool;

    let candidates = activePool.filter((a) => !state.seenIds.has(a.id));
    if (candidates.length === 0) {
      state.seenIds.clear();
      candidates = activePool;
    }
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    state.seenIds.add(next.id);
    renderArticle(next);
  }

  function tokenizeParagraphHtml(text, vocabMap, targetSet) {
    // 将英文单词拆分为可点击 span，同时完整保留标点与空白
    return text.replace(/([A-Za-z]+(?:'[A-Za-z]+)?)/g, (match) => {
      const lower = match.toLowerCase();
      const cls = ['word-token'];
      if (targetSet.has(lower)) {
        cls.push('is-target');
      } else if (vocabMap.has(lower)) {
        cls.push(isDue(vocabMap.get(lower)) ? 'is-due' : 'is-vocab');
      }
      return `<span class="${cls.join(' ')}" data-word="${escapeHtml(lower)}">${escapeHtml(match)}</span>`;
    });
  }

  function renderArticle(article) {
    state.currentArticle = article;
    state.reviewRatings = {};
    hidePopover();
    hideSelectionBar();

    const vocabMap = getVocabMap();
    const targetSet = new Set((article.targetWords || []).map((w) => w.toLowerCase()));

    $('#articleSource').textContent = article.source || 'ReadFlow';
    $('#articleLevel').textContent = article.level || 'CET-4';
    $('#articleWordCount').textContent = `${article.wordCount || 0} 词`;
    $('#articleTime').textContent = article.publishedAt ? article.publishedAt.replace(/\+0000|GMT/g, '').trim() : '';

    $('#articleTitle').innerHTML = tokenizeParagraphHtml(article.title || '', vocabMap, targetSet);
    $('#titleTranslation').hidden = true;
    $('#titleTranslation').textContent = '';

    const bodyEl = $('#articleBody');
    renderArticleBody(article);

    const linkEl = $('#articleOriginalLink');
    if (article.url) {
      linkEl.href = article.url;
      linkEl.hidden = false;
    } else {
      linkEl.hidden = true;
    }

    // 状态条提示
    const dot = $('#newsStatusBanner .dot');
    if (article.isReview) {
      dot.className = 'dot review';
      $('#newsStatusText').textContent = `已为你生成遗忘曲线复习文章，共融入 ${targetSet.size} 个目标复习词（琥珀色高亮标记）。`;
    } else if (article.isLive) {
      dot.className = 'dot live';
      const lenHint = (article.wordCount || 0) >= 200 ? '完整长文' : '摘要加载中，正在尝试展开全文…';
      $('#newsStatusText').textContent = `实时英文报纸 · 来自 ${article.source}（${lenHint}，已缓存 ${state.news.length} 篇）`;
    }

    // 若为较短新闻摘要且有原网页链接，自动尝试抓取完整报纸正文
    if (article.isLive && !article.fullAttempted && (article.wordCount || 0) < 200 && article.url) {
      article.fullAttempted = true;
      fetch(`/api/article?url=${encodeURIComponent(article.url)}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.ok && Array.isArray(data.paragraphs) && data.paragraphs.length >= 3 && data.wordCount > (article.wordCount || 0) + 40) {
            article.paragraphs = data.paragraphs;
            article.wordCount = data.wordCount;
            if (data.level) article.level = data.level;
            article.isFullText = true;
            if (state.currentArticle && state.currentArticle.id === article.id) {
              $('#articleWordCount').textContent = `${article.wordCount} 词`;
              $('#articleLevel').textContent = article.level;
              renderArticleBody(article);
              $('#newsStatusText').textContent = `已展开完整报纸正文 · 来自 ${article.source}（共 ${article.wordCount} 词）`;
            }
          } else if (state.currentArticle && state.currentArticle.id === article.id) {
            $('#newsStatusText').textContent = `实时英文资讯 · 来自 ${article.source}（已缓存 ${state.news.length} 篇可随时切换）`;
          }
        })
        .catch(() => {});
    }

    // 复习文章打卡面板
    const checkinPanel = $('#reviewCheckinPanel');
    if (article.isReview && targetSet.size > 0) {
      checkinPanel.hidden = false;
      renderCheckinList(Array.from(targetSet));
    } else {
      checkinPanel.hidden = true;
    }

    // 记录阅读历史
    state.history.unshift({
      id: article.id,
      title: article.title,
      source: article.source,
      readAt: Date.now()
    });
    saveUserData();
  }

  function renderArticleBody(article) {
    const bodyEl = $('#articleBody');
    const container = $('.container');
    const btn = $('#bilingualToggleBtn');
    const vocabMap = getVocabMap();
    const targetSet = new Set((article.targetWords || []).map((w) => w.toLowerCase()));
    const paras = article.paragraphs || [];

    if (!state.bilingualMode) {
      container.classList.remove('wide');
      btn.classList.remove('active');
      btn.textContent = '文/译 双语对照';
      bodyEl.innerHTML = paras
        .map((p) => `<p>${tokenizeParagraphHtml(p, vocabMap, targetSet)}</p>`)
        .join('');
      return;
    }

    container.classList.add('wide');
    btn.classList.add('active');
    btn.textContent = '关闭双语对照';

    const cache = article.bilingualCache || {};
    bodyEl.innerHTML = paras.map((p, idx) => {
      const cached = cache[idx];
      const zhHtml = cached ? formatBilingualZh(cached) : '正在翻译这一段…';
      const loadingCls = cached ? '' : 'loading';
      return `
        <div class="bilingual-row" data-pidx="${idx}">
          <p class="bilingual-en">${tokenizeParagraphHtml(p, vocabMap, targetSet)}</p>
          <div class="bilingual-zh ${loadingCls}" id="bilingual-zh-${idx}">${zhHtml}</div>
        </div>
      `;
    }).join('');

    startBilingualTranslation(article);
  }

  function formatBilingualZh(d) {
    if (!d) return '暂无译文';
    if (d.translation) return escapeHtml(d.translation);
    return '<span class="bilingual-retry">暂未获取到本段译文，点击重试</span>';
  }

  async function translateParagraphSlot(article, idx, runId) {
    const slot = $(`#bilingual-zh-${idx}`);
    if (slot) {
      slot.classList.add('loading');
      slot.textContent = '正在翻译这一段…';
    }
    try {
      const resp = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: article.paragraphs[idx], aiConfig: getAiConfig() })
      });
      const json = await resp.json();
      const d = json.data || {};
      if (d.translation) {
        article.bilingualCache[idx] = d;
      }
      if (state.bilingualRunId !== runId || !state.bilingualMode) return;
      if (slot) {
        slot.classList.remove('loading');
        slot.innerHTML = formatBilingualZh(d);
        if (!d.translation) {
          slot.onclick = () => translateParagraphSlot(article, idx, runId);
        } else {
          slot.onclick = null;
        }
      }
    } catch {
      if (slot && state.bilingualRunId === runId) {
        slot.classList.remove('loading');
        slot.innerHTML = '<span class="bilingual-retry">翻译失败，点击重试</span>';
        slot.onclick = () => translateParagraphSlot(article, idx, runId);
      }
    }
  }

  async function startBilingualTranslation(article) {
    const runId = ++state.bilingualRunId;
    if (!article.bilingualCache) article.bilingualCache = {};
    const paras = article.paragraphs || [];

    // 同步翻译标题
    if ($('#titleTranslation').hidden) {
      $('#titleTranslation').hidden = false;
      $('#titleTranslation').textContent = '正在翻译标题…';
      fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: article.title, aiConfig: getAiConfig() })
      })
        .then((r) => r.json())
        .then((json) => {
          if (state.bilingualRunId !== runId || !state.bilingualMode) return;
          const d = json.data || {};
          $('#titleTranslation').textContent = d.translation || '暂未获取到标题译文';
        })
        .catch(() => {
          if (state.bilingualRunId === runId) $('#titleTranslation').textContent = '标题翻译失败';
        });
    }

    // 逐段翻译并实时填入右栏
    for (let i = 0; i < paras.length; i++) {
      if (state.bilingualRunId !== runId || !state.bilingualMode) return;
      if (article.bilingualCache[i] && article.bilingualCache[i].translation) continue;
      await translateParagraphSlot(article, i, runId);
    }
  }

  function toggleBilingualMode() {
    if (!state.currentArticle) return;
    state.bilingualMode = !state.bilingualMode;
    if (!state.bilingualMode) {
      state.bilingualRunId++;
      $('#titleTranslation').hidden = true;
    }
    renderArticleBody(state.currentArticle);
  }

  function refreshHighlightsInArticle() {
    const vocabMap = getVocabMap();
    const targetSet = new Set(((state.currentArticle && state.currentArticle.targetWords) || []).map((w) => w.toLowerCase()));
    $$('.word-token').forEach((el) => {
      const w = el.dataset.word;
      el.classList.remove('is-vocab', 'is-due', 'is-target');
      if (targetSet.has(w)) {
        el.classList.add('is-target');
      } else if (vocabMap.has(w)) {
        el.classList.add(isDue(vocabMap.get(w)) ? 'is-due' : 'is-vocab');
      }
    });
  }

  function renderCheckinList(words) {
    const vocabMap = getVocabMap();
    $('#checkinList').innerHTML = words.map((w) => {
      const item = vocabMap.get(w);
      const meaning = item ? item.meaning : '生词';
      const rated = state.reviewRatings[w] || '';
      return `
        <div class="checkin-row" data-word="${escapeHtml(w)}">
          <div class="checkin-word-info">
            <strong>${escapeHtml(w)}</strong>
            <span>${escapeHtml(meaning)}</span>
          </div>
          <div class="checkin-btns">
            <button class="rate-btn forgot ${rated === 'forgot' ? 'done' : ''}" data-rate="forgot">没记住</button>
            <button class="rate-btn fuzzy ${rated === 'fuzzy' ? 'done' : ''}" data-rate="fuzzy">模糊</button>
            <button class="rate-btn known ${rated === 'known' ? 'done' : ''}" data-rate="known">记住了</button>
          </div>
        </div>
      `;
    }).join('');

    $$('#checkinList .rate-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = btn.closest('.checkin-row');
        const word = row.dataset.word;
        const rate = btn.dataset.rate;
        state.reviewRatings[word] = rate;
        const idx = state.vocab.findIndex((v) => v.word.toLowerCase() === word);
        if (idx !== -1) {
          state.vocab[idx] = DATA.applyReviewRating(state.vocab[idx], rate);
          const nextDesc = DATA.formatDueRelative(state.vocab[idx].nextReviewAt);
          showToast(`已更新「${word}」遗忘曲线：${nextDesc}`);
          saveUserData();
          refreshHighlightsInArticle();
        }
        renderCheckinList(words);
      });
    });
  }

  // ==================== 点击单词翻译气泡 ====================
  function hidePopover() {
    $('#wordPopover').hidden = true;
    if (state.activeWordEl) {
      state.activeWordEl.classList.remove('active-word');
      state.activeWordEl = null;
    }
  }

  function extractSentenceContext(el) {
    const p = el.closest('p, h1');
    if (!p) return '';
    const full = p.innerText || p.textContent || '';
    const word = el.dataset.word;
    const sentences = full.split(/(?<=[.!?])\s+/);
    const found = sentences.find((s) => s.toLowerCase().includes(word));
    return (found || full).trim().slice(0, 220);
  }

  function positionPopover(targetRect) {
    const pop = $('#wordPopover');
    pop.hidden = false;
    const popRect = pop.getBoundingClientRect();
    let left = targetRect.left + targetRect.width / 2 - popRect.width / 2;
    left = Math.max(12, Math.min(window.innerWidth - popRect.width - 12, left));
    let top = targetRect.bottom + 10;
    const minTop = 76; // 避让顶部导航栏
    if (top + popRect.height > window.innerHeight - 12) {
      const above = targetRect.top - popRect.height - 10;
      top = above >= minTop ? above : Math.max(minTop, window.innerHeight - popRect.height - 12);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  async function onWordClick(el) {
    // 如果用户刚刚划选了文本，不触发单词弹窗
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    if (state.activeWordEl) state.activeWordEl.classList.remove('active-word');
    state.activeWordEl = el;
    el.classList.add('active-word');

    const word = el.dataset.word;
    const context = extractSentenceContext(el);
    state.activeWordData = { word, context, phonetic: '', meaning: '' };

    $('#popWord').textContent = word;
    $('#popPhonetic').textContent = '';
    $('#popTags').innerHTML = '';
    $('#popBody').innerHTML = '<div class="pop-loading">正在查询音标与中文释义…</div>';

    updatePopVocabButton(word);
    positionPopover(el.getBoundingClientRect());

    try {
      const resp = await fetch(`/api/dict?word=${encodeURIComponent(word)}`);
      const json = await resp.json();
      const info = json.data || {};
      const phonetic = info.usPhone ? `美 /${info.usPhone}/` : (info.ukPhone ? `英 /${info.ukPhone}/` : '');
      $('#popPhonetic').textContent = phonetic;

      if (info.examTags && info.examTags.length > 0) {
        $('#popTags').innerHTML = info.examTags.slice(0, 5)
          .map((t) => `<span class="exam-tag">${escapeHtml(t)}</span>`).join('');
      }

      const explains = info.explains || [];
      state.activeWordData.phonetic = phonetic;
      state.activeWordData.meaning = explains[0] || '';

      let html = '';
      if (explains.length > 0) {
        html += explains.slice(0, 5).map((e) => `<div class="exp-line">${escapeHtml(e)}</div>`).join('');
      } else {
        html += '<div class="pop-loading">暂未查到该词释义</div>';
      }
      if (info.sentences && info.sentences.length > 0) {
        html += info.sentences.slice(0, 2).map((s) => `
          <div class="pop-sent">
            <div class="en">${escapeHtml(s.en)}</div>
            <div class="zh">${escapeHtml(s.zh)}</div>
          </div>
        `).join('');
      }
      $('#popBody').innerHTML = html;
      positionPopover(el.getBoundingClientRect());
    } catch {
      $('#popBody').innerHTML = '<div class="pop-loading">网络查询失败，请稍后重试</div>';
    }
  }

  function updatePopVocabButton(word) {
    const exists = state.vocab.some((v) => v.word.toLowerCase() === word.toLowerCase());
    const btn = $('#popToggleVocabBtn');
    if (exists) {
      btn.textContent = '✓ 已在生词本（移出）';
      btn.className = 'btn btn-ghost btn-sm';
    } else {
      btn.textContent = '+ 加入生词本';
      btn.className = 'btn btn-primary btn-sm';
    }
  }

  function toggleCurrentWordVocab() {
    if (!state.activeWordData) return;
    const { word, phonetic, meaning, context } = state.activeWordData;
    const idx = state.vocab.findIndex((v) => v.word.toLowerCase() === word.toLowerCase());
    if (idx !== -1) {
      state.vocab.splice(idx, 1);
      showToast(`已将「${word}」移出生词本`);
    } else {
      const now = Date.now();
      state.vocab.unshift({
        word: word.toLowerCase(),
        phonetic: phonetic || '',
        meaning: meaning || '待补充释义',
        context: context || '',
        stage: 0,
        reviewCount: 0,
        addedAt: now,
        lastReviewedAt: null,
        nextReviewAt: now + DATA.EBBINGHAUS_MINUTES[0] * 60000
      });
      showToast(`已加入生词本「${word}」，将在 5 分钟后首次提醒复习`);
    }
    saveUserData();
    updatePopVocabButton(word);
    refreshHighlightsInArticle();
  }

  // ==================== 划选句子翻译 ====================
  function hideSelectionBar() {
    $('#selectionBar').hidden = true;
  }

  function getAiConfig() {
    if (!state.settings.aiApiKey) return null;
    return {
      baseUrl: state.settings.aiBaseUrl,
      model: state.settings.aiModel,
      apiKey: state.settings.aiApiKey
    };
  }

  async function translateSelection(text) {
    if (!text) return;
    hideSelectionBar();
    hidePopover();
    $('#sentEn').textContent = text;
    $('#sentZh').textContent = '正在翻译中…';
    $('#sentNotes').innerHTML = '';
    $('#sentenceModal').hidden = false;

    try {
      const resp = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, aiConfig: getAiConfig() })
      });
      const json = await resp.json();
      const d = json.data || {};
      if (d.translation) {
        $('#sentZh').textContent = d.translation;
      } else {
        $('#sentZh').textContent = '暂未获取到译文，请稍后重试。';
      }
      $('#sentNotes').innerHTML = '';
    } catch {
      $('#sentZh').textContent = '翻译请求失败，请检查本地服务是否正常运行。';
    }
  }

  // ==================== 遗忘曲线复习视图 ====================
  function renderReviewView() {
    const dueWords = state.vocab.filter(isDue);
    const masteredWords = state.vocab.filter((v) => (v.stage || 0) >= 6);
    const learningWords = state.vocab.length - dueWords.length - masteredWords.length;

    $('#curveStats').innerHTML = `
      <div class="stat-box">
        <div class="stat-num amber">${dueWords.length}</div>
        <div class="stat-label">今日到期复习</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">${Math.max(0, learningWords)}</div>
        <div class="stat-label">记忆巩固中</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">${masteredWords.length}</div>
        <div class="stat-label">长期掌握</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">${state.vocab.length}</div>
        <div class="stat-label">生词本总计</div>
      </div>
    `;

    // 按遗忘紧迫度排序：到期优先，然后 stage 低优先
    const sorted = [...state.vocab].sort((a, b) => {
      const dueA = isDue(a) ? 0 : 1;
      const dueB = isDue(b) ? 0 : 1;
      if (dueA !== dueB) return dueA - dueB;
      return (a.nextReviewAt || 0) - (b.nextReviewAt || 0);
    });

    $('#candidateCount').textContent = `${sorted.length} 个`;

    if (sorted.length === 0) {
      $('#candidateWords').innerHTML = '<div class="empty-state">生词本还是空的～<br>先去「今日阅读」点击不熟悉的单词加入生词本，再来一键生成复习文章吧。</div>';
      return;
    }

    // 如果还没有手动选择，默认选中前 N 个最紧急的词
    const targetCount = Number($('#genWordCountSelect').value) || 8;
    if (state.selectedCandidateWords.size === 0) {
      sorted.slice(0, targetCount).forEach((w) => state.selectedCandidateWords.add(w.word));
    }

    $('#candidateWords').innerHTML = sorted.map((item) => {
      const due = isDue(item);
      const selected = state.selectedCandidateWords.has(item.word);
      const stageLabel = due ? '到期' : (DATA.STAGE_LABELS[item.stage || 0] || '复习');
      return `
        <button class="cand-chip ${selected ? 'selected' : ''} ${due ? 'due' : ''}" data-word="${escapeHtml(item.word)}">
          <span>${escapeHtml(item.word)}</span>
          <span class="stage-dot">${escapeHtml(stageLabel)}</span>
        </button>
      `;
    }).join('');

    $$('#candidateWords .cand-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const w = chip.dataset.word;
        if (state.selectedCandidateWords.has(w)) {
          state.selectedCandidateWords.delete(w);
        } else {
          state.selectedCandidateWords.add(w);
        }
        chip.classList.toggle('selected');
      });
    });
  }

  async function generateReviewArticle(fromQuickBtn = false) {
    if (state.vocab.length === 0) {
      showToast('请先在阅读中点击陌生单词加入生词本');
      return;
    }
    const count = Number($('#genWordCountSelect').value) || 8;
    let words = [];
    if (!fromQuickBtn && state.selectedCandidateWords.size > 0) {
      words = Array.from(state.selectedCandidateWords);
    } else {
      const sorted = [...state.vocab].sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
      words = sorted.slice(0, count).map((w) => w.word);
    }

    const level = $('#genLevelSelect').value || state.settings.level;
    const length = $('#genLengthSelect').value || state.settings.length;
    const topic = $('#genTopicSelect').value || 'random';

    const btn = $('#generateReviewArticleBtn');
    btn.disabled = true;
    btn.textContent = '生成中…';

    let generated = null;

    // 若用户配置了 AI API Key，优先走大模型定制生成
    if (state.settings.aiApiKey) {
      try {
        const resp = await fetch('/api/ai/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            words,
            level,
            length,
            topic,
            aiConfig: getAiConfig()
          })
        });
        const data = await resp.json();
        if (data.ok && data.article && Array.isArray(data.article.paragraphs)) {
          const text = data.article.paragraphs.join(' ');
          generated = {
            id: `ai_review_${Date.now()}`,
            title: data.article.title || 'AI Review Article',
            source: 'AI 遗忘曲线定制',
            category: topic,
            level,
            length,
            isLive: false,
            isReview: true,
            targetWords: words.map((w) => w.toLowerCase()),
            paragraphs: data.article.paragraphs,
            wordCount: (text.match(/[A-Za-z]+/g) || []).length,
            publishedAt: new Date().toLocaleString('zh-CN', { hour12: false })
          };
        }
      } catch {}
    }

    if (!generated) {
      generated = GEN.generate({ words, level, length, topic });
    }

    btn.disabled = false;
    btn.textContent = '✨ 生成复习文章';

    switchView('read');
    renderArticle(generated);
    showToast(`已生成包含 ${words.length} 个生词的 ${level} 文章`);
  }

  // ==================== 生词本视图 ====================
  function renderVocabView() {
    const q = state.vocabSearch.trim().toLowerCase();
    const list = state.vocab.filter((item) => {
      if (state.vocabFilter === 'due' && !isDue(item)) return false;
      if (state.vocabFilter === 'mastered' && (item.stage || 0) < 6) return false;
      if (state.vocabFilter === 'learning' && (isDue(item) || (item.stage || 0) >= 6)) return false;
      if (q && !item.word.toLowerCase().includes(q) && !(item.meaning || '').toLowerCase().includes(q)) return false;
      return true;
    });

    if (list.length === 0) {
      $('#vocabList').innerHTML = '<div class="empty-state">暂无符合条件的生词记录。</div>';
      return;
    }

    $('#vocabList').innerHTML = list.map((item) => {
      const due = isDue(item);
      const stage = item.stage || 0;
      const pillClass = due ? 'due' : (stage >= 6 ? 'mastered' : '');
      const statusText = due
        ? '今日到期'
        : `阶段 ${stage} · ${DATA.formatDueRelative(item.nextReviewAt)}`;
      return `
        <div class="vocab-item ${due ? 'is-due' : ''}" data-word="${escapeHtml(item.word)}">
          <div class="vocab-main">
            <div class="vocab-word-line">
              <span class="vocab-word">${escapeHtml(item.word)}</span>
              <span class="vocab-phone">${escapeHtml(item.phonetic || '')}</span>
              <button class="icon-btn sm v-speak-btn" title="朗读">🔊</button>
            </div>
            <div class="vocab-meaning">${escapeHtml(item.meaning || '暂无释义')}</div>
            ${item.context ? `<div class="vocab-context">“${escapeHtml(item.context)}”</div>` : ''}
          </div>
          <div class="vocab-meta">
            <span class="curve-pill ${pillClass}">${escapeHtml(statusText)}</span>
            <div class="vocab-actions">
              <button class="btn btn-ghost btn-sm v-know-btn">已掌握+1</button>
              <button class="btn btn-ghost btn-sm v-del-btn">删除</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    $$('#vocabList .v-speak-btn').forEach((btn) => {
      btn.addEventListener('click', () => speakText(btn.closest('.vocab-item').dataset.word));
    });
    $$('#vocabList .v-know-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.closest('.vocab-item').dataset.word;
        const idx = state.vocab.findIndex((v) => v.word === w);
        if (idx !== -1) {
          state.vocab[idx] = DATA.applyReviewRating(state.vocab[idx], 'known');
          saveUserData();
          renderVocabView();
          showToast(`已推进「${w}」复习阶段`);
        }
      });
    });
    $$('#vocabList .v-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.closest('.vocab-item').dataset.word;
        state.vocab = state.vocab.filter((v) => v.word !== w);
        state.selectedCandidateWords.delete(w);
        saveUserData();
        renderVocabView();
        refreshHighlightsInArticle();
      });
    });
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 导航
    $$('.nav-tab, .brand').forEach((el) => {
      el.addEventListener('click', () => switchView(el.dataset.view));
    });

    // 主题快捷切换
    $('#themeToggleBtn').addEventListener('click', () => {
      const order = ['paper', 'sepia', 'dark'];
      const next = order[(order.indexOf(state.settings.theme) + 1) % order.length];
      state.settings.theme = next;
      applyTheme(next);
      syncSettingsUI();
      saveUserData();
    });

    // 难度与频道筛选
    $$('#levelFilter button').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#levelFilter button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.levelFilter = btn.dataset.value;
        showNextArticle();
      });
    });
    $('#categoryFilter').addEventListener('change', (e) => {
      state.categoryFilter = e.target.value;
      showNextArticle();
    });

    // 下一篇 / 刷新新闻
    $('#refreshNewsBtn').addEventListener('click', () => fetchNews(true));
    $('#nextArticleBtn').addEventListener('click', showNextArticle);
    $('#nextArticleBottomBtn').addEventListener('click', () => {
      showNextArticle();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // 阅读工具
    $('#bilingualToggleBtn').addEventListener('click', toggleBilingualMode);
    $('#speakArticleBtn').addEventListener('click', () => {
      if (!state.currentArticle) return;
      const text = state.currentArticle.title + '. ' + (state.currentArticle.paragraphs || []).join(' ');
      speakText(text);
    });
    $('#translateTitleBtn').addEventListener('click', async () => {
      if (!state.currentArticle) return;
      const box = $('#titleTranslation');
      box.hidden = false;
      box.textContent = '正在翻译标题…';
      try {
        const resp = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: state.currentArticle.title, aiConfig: getAiConfig() })
        });
        const json = await resp.json();
        const d = json.data || {};
        box.textContent = d.translation || '暂未获取到标题译文，请稍后重试';
      } catch {
        box.textContent = '翻译失败';
      }
    });
    $('#fontUpBtn').addEventListener('click', () => {
      applyFontSize(state.settings.fontSize + 1);
      saveUserData();
    });
    $('#fontDownBtn').addEventListener('click', () => {
      applyFontSize(state.settings.fontSize - 1);
      saveUserData();
    });

    // 点击单词
    document.addEventListener('click', (e) => {
      const wordEl = e.target.closest('.word-token');
      if (wordEl) {
        onWordClick(wordEl);
        return;
      }
      if (!e.target.closest('#wordPopover')) {
        hidePopover();
      }
      if (!e.target.closest('#selectionBar')) {
        hideSelectionBar();
      }
    });

    // 划选句子翻译
    document.addEventListener('mouseup', (e) => {
      if (e.target.closest('#wordPopover, #selectionBar, #sentenceModal')) return;
      setTimeout(() => {
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : '';
        if (text.length >= 8 && text.includes(' ')) {
          const range = sel.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) {
            state.currentSelectionText = text;
            const bar = $('#selectionBar');
            bar.hidden = false;
            const left = Math.max(12, Math.min(window.innerWidth - 180, rect.left + rect.width / 2 - 80));
            const top = Math.max(12, rect.top - 48);
            bar.style.left = `${left}px`;
            bar.style.top = `${top}px`;
          }
        } else {
          hideSelectionBar();
        }
      }, 15);
    });

    $('#selTranslateBtn').addEventListener('click', () => translateSelection(state.currentSelectionText));
    $('#selSpeakBtn').addEventListener('click', () => speakText(state.currentSelectionText));
    $('#sentCloseBtn').addEventListener('click', () => { $('#sentenceModal').hidden = true; });
    $('#sentenceModal').addEventListener('click', (e) => {
      if (e.target.id === 'sentenceModal') $('#sentenceModal').hidden = true;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hidePopover();
        hideSelectionBar();
        $('#sentenceModal').hidden = true;
      }
    });
    $('#sentSpeakBtn').addEventListener('click', () => speakText($('#sentEn').textContent));
    $('#sentCopyBtn').addEventListener('click', () => {
      navigator.clipboard?.writeText($('#sentZh').textContent);
      showToast('已复制译文');
    });

    // 单词气泡按钮
    $('#popCloseBtn').addEventListener('click', hidePopover);
    $('#popSpeakBtn').addEventListener('click', () => {
      if (state.activeWordData) speakText(state.activeWordData.word);
    });
    $('#popToggleVocabBtn').addEventListener('click', toggleCurrentWordVocab);

    // 遗忘曲线生成
    $('#generateReviewArticleBtn').addEventListener('click', () => generateReviewArticle(false));
    $('#genReviewQuickBtn').addEventListener('click', () => generateReviewArticle(true));
    $('#genWordCountSelect').addEventListener('change', () => {
      state.selectedCandidateWords.clear();
      renderReviewView();
    });

    // 生词本搜索与筛选
    $('#vocabSearchInput').addEventListener('input', (e) => {
      state.vocabSearch = e.target.value;
      renderVocabView();
    });
    $$('#vocabFilterTabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#vocabFilterTabs button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.vocabFilter = btn.dataset.value;
        renderVocabView();
      });
    });

    // 导出 / 导入备份
    $('#exportVocabBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ vocab: state.vocab, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `readflow-vocab-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });
    $('#importVocabInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          const arr = Array.isArray(parsed) ? parsed : parsed.vocab;
          if (!Array.isArray(arr)) throw new Error('bad');
          const map = getVocabMap();
          for (const item of arr) {
            if (item && item.word && !map.has(item.word.toLowerCase())) {
              state.vocab.push(item);
            }
          }
          saveUserData();
          renderVocabView();
          showToast('生词本导入成功');
        } catch {
          showToast('导入失败：请确认是有效的 JSON 备份文件');
        }
      };
      reader.readAsText(file);
    });

    // 设置保存
    $('#settingRate').addEventListener('input', (e) => {
      $('#settingRateLabel').textContent = `${Number(e.target.value).toFixed(2)}x`;
    });
    $('#saveSettingsBtn').addEventListener('click', () => {
      state.settings.level = $('#settingLevel').value;
      state.settings.length = $('#settingLength').value;
      state.settings.theme = $('#settingTheme').value;
      state.settings.speechRate = Number($('#settingRate').value);
      state.settings.aiBaseUrl = $('#aiBaseUrl').value.trim();
      state.settings.aiModel = $('#aiModel').value.trim();
      state.settings.aiApiKey = $('#aiApiKey').value.trim();
      state.levelFilter = state.settings.level;
      applyTheme(state.settings.theme);
      syncSettingsUI();
      saveUserData();
      $('#saveHint').textContent = '已保存';
      setTimeout(() => { $('#saveHint').textContent = ''; }, 2000);
    });
  }

  // ==================== 启动 ====================
  async function init() {
    bindEvents();
    await loadUserData();
    // 先渲染一篇内置文章保证秒开，再后台拉取实时新闻
    renderArticle(DATA.BUILTIN_ARTICLES[0]);
    fetchNews(false);
  }

  init();
})();
