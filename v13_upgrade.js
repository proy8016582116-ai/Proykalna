/* ==================== WBSLST Education Pro v13 — Professional Upgrade Engine ==================== */
(function () {
  'use strict';

  const PREF_KEY = 'wbslst_v13_prefs_v1';
  const DEFAULT_PREFS = {
    dark: false,
    readerTheme: 'paper', // paper | sepia | night
    readerScale: 1,
    readerLoose: false,
    focusMode: false,
    dailyGoal: 30,
    todayDate: '',
    todayCount: 0,
    streak: 0,
    lastStudyDate: '',
    recentViews: [],
    readerBookmarks: {} // { [unitIndex]: scrollY }
  };

  const VIEW_LABELS = {
    home: 'হোম',
    practice: 'MCQ অনুশীলন',
    mock: 'মক টেস্ট',
    notes: 'ই-বুক রিডার',
    pyq: 'PYQ ২০১৬/২০২৫',
    slst3: '৩য় SLST প্যাক',
    hssem: 'XI–XII সেমিস্টার',
    revision: 'ভুল প্রশ্ন রিভিশন',
    daily: 'ডেইলি চ্যালেঞ্জ',
    studyroom: 'স্টাডি রুম',
    stats: 'পরিসংখ্যান',
    settings: 'সেটিংস',
    coaching: 'কোচিং নোটস',
    interview: 'ইন্টারভিউ',
    tricks: 'শর্টকাট ট্রিকস',
    statprac: 'স্ট্যাটিস্টিক্স'
  };

  function getToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return Object.assign({}, DEFAULT_PREFS, parsed || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_PREFS);
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  let prefs = loadPrefs();
  if (prefs.todayDate !== getToday()) {
    prefs.todayDate = getToday();
    prefs.todayCount = 0;
    savePrefs();
  }

  /* ---------- Toast System ---------- */
  function ensureToastContainer() {
    let el = document.getElementById('v13-toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'v13-toast-container';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  window.v13Toast = function (message, type) {
    try {
      const box = ensureToastContainer();
      const t = document.createElement('div');
      t.className = 'v13-toast ' + (type || 'ok');
      t.textContent = message;
      box.appendChild(t);
      setTimeout(() => {
        t.style.opacity = '0';
        t.style.transform = 'translateY(6px)';
        t.style.transition = 'opacity 0.18s ease, transform 0.18s ease';
        setTimeout(() => t.remove(), 220);
      }, 2400);
    } catch (_) {}
  };

  /* ---------- Global Dark / Light Glass Mode ---------- */
  function applyTheme() {
    document.body.classList.toggle('v13-dark', !!prefs.dark);
    document.documentElement.classList.toggle('dark-mode', !!prefs.dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', prefs.dark ? '#020617' : '#0B1120');
    document.querySelectorAll('.v13-theme-label').forEach((el) => {
      el.textContent = prefs.dark ? '☀️ লাইট গ্লাস' : '🌙 ডার্ক গ্লাস';
    });
    document.querySelectorAll('.v13-theme-icon').forEach((el) => {
      el.textContent = prefs.dark ? '☀️' : '🌙';
    });
  }

  window.toggleV13Theme = function () {
    prefs.dark = !prefs.dark;
    savePrefs();
    applyTheme();
    v13Toast(prefs.dark ? '🌙 ডার্ক গ্লাস মোড চালু হয়েছে' : '☀️ লাইট গ্লাস মোড চালু হয়েছে', 'ok');
  };

  /* ---------- Streak & Daily Study Progress ---------- */
  function recordStudyActivity(countDelta) {
    const today = getToday();
    if (prefs.todayDate !== today) {
      prefs.todayDate = today;
      prefs.todayCount = 0;
    }
    prefs.todayCount += (countDelta || 1);

    if (prefs.lastStudyDate !== today) {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
      if (prefs.lastStudyDate === yesterday) {
        prefs.streak = (prefs.streak || 0) + 1;
      } else if (!prefs.lastStudyDate) {
        prefs.streak = 1;
      } else {
        prefs.streak = 1;
      }
      prefs.lastStudyDate = today;
    }
    savePrefs();
    updateDashboardStrip();
  }

  window.setV13DailyGoal = function () {
    const cur = prefs.dailyGoal || 30;
    const modal = document.getElementById('v13-goal-modal');
    if (modal) {
      const inp = document.getElementById('v13-goal-input');
      if (inp) inp.value = String(cur);
      modal.classList.remove('hidden');
      return;
    }
  };

  window.saveV13DailyGoal = function () {
    const inp = document.getElementById('v13-goal-input');
    const val = Math.max(5, Math.min(300, parseInt(inp && inp.value, 10) || 30));
    prefs.dailyGoal = val;
    savePrefs();
    updateDashboardStrip();
    const modal = document.getElementById('v13-goal-modal');
    if (modal) modal.classList.add('hidden');
    v13Toast(`🎯 দৈনিক লক্ষ্য ${val}টি প্রশ্ন সেট হয়েছে`, 'ok');
  };

  function updateDashboardStrip() {
    const countEl = document.getElementById('v13-goal-count');
    const barEl = document.getElementById('v13-goal-bar');
    const streakEl = document.getElementById('v13-streak-badge');
    const resumeBtn = document.getElementById('v13-resume-btn');
    const goal = Math.max(1, prefs.dailyGoal || 30);
    const done = prefs.todayCount || 0;
    const pct = Math.min(100, Math.round((done / goal) * 100));
    if (countEl) countEl.textContent = `${done}/${goal} (${pct}%)`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (streakEl) streakEl.textContent = `🔥 ${prefs.streak || 0} দিন স্ট্রিক`;
    if (resumeBtn) {
      const last = (prefs.recentViews || []).find((v) => v && v !== 'home');
      if (last && VIEW_LABELS[last]) {
        resumeBtn.classList.remove('hidden');
        resumeBtn.textContent = `▶ ${VIEW_LABELS[last]}`;
        resumeBtn.onclick = function () { if (typeof switchMode === 'function') switchMode(last); };
      } else {
        resumeBtn.classList.add('hidden');
      }
    }
  }

  function injectDashboardStrip() {
    const home = document.getElementById('home-view');
    if (!home || document.getElementById('v13-dashboard-strip')) return;
    const strip = document.createElement('div');
    strip.id = 'v13-dashboard-strip';
    strip.className = 'v13-glass-strip flex flex-wrap items-center justify-between gap-2.5';
    strip.innerHTML = `
      <div class="flex items-center gap-3 min-w-[200px] flex-1">
        <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white flex items-center justify-center text-base shrink-0 shadow-sm">🎯</div>
        <div class="min-w-0 flex-1 max-w-[240px]">
          <div class="flex items-center justify-between text-[11px] font-bold">
            <span class="text-slate-700">আজকের লক্ষ্য</span>
            <span id="v13-goal-count" class="font-mono text-indigo-600 tabular-nums">0/30 (0%)</span>
          </div>
          <div class="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden mt-1">
            <div id="v13-goal-bar" class="h-full bg-gradient-to-r from-indigo-500 via-cyan-500 to-emerald-500 rounded-full transition-all duration-300" style="width:0%"></div>
          </div>
        </div>
        <button type="button" onclick="setV13DailyGoal()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="দৈনিক লক্ষ্য পরিবর্তন করুন">✎</button>
        <span id="v13-streak-badge" class="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold whitespace-nowrap">🔥 0 দিন স্ট্রিক</span>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <button id="v13-resume-btn" type="button" class="hidden v13-pill-btn"></button>
        <button type="button" onclick="if(typeof openCmdPalette==='function') openCmdPalette()" class="v13-pill-btn" title="কমান্ড সেন্টার (Ctrl+K)">⌘ কমান্ড</button>
        <button type="button" onclick="toggleV13Theme()" class="v13-pill-btn" title="ডার্ক বা লাইট গ্লাস মোড"><span class="v13-theme-label">🌙 ডার্ক গ্লাস</span></button>
        <button type="button" onclick="if(typeof openCloudSyncModal==='function') openCloudSyncModal()" class="v13-pill-btn" title="ব্যাকআপ ও রিস্টোর">💾 ব্যাকআপ</button>
        <button type="button" onclick="openV13Diagnostics()" class="v13-pill-btn" title="অ্যাপ ফাংশনাল টেস্ট">✅ টেস্ট</button>
      </div>
    `;
    const hero = home.firstElementChild;
    if (hero && hero.nextSibling) home.insertBefore(strip, hero.nextSibling);
    else home.appendChild(strip);
    updateDashboardStrip();
  }

  /* ---------- Recent Views & Drawer Enhancement ---------- */
  function pushRecentView(mode) {
    if (!mode || !VIEW_LABELS[mode]) return;
    prefs.recentViews = [mode, ...(prefs.recentViews || []).filter((x) => x !== mode)].slice(0, 5);
    savePrefs();
    renderDrawerRecent();
    updateDashboardStrip();
  }

  function renderDrawerRecent() {
    const box = document.getElementById('v13-drawer-recent');
    if (!box) return;
    const list = (prefs.recentViews || []).filter((v) => VIEW_LABELS[v]);
    if (!list.length) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const chips = box.querySelector('#v13-drawer-recent-chips');
    if (!chips) return;
    chips.innerHTML = '';
    list.forEach((mode) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'v13-recent-chip';
      b.textContent = VIEW_LABELS[mode];
      b.onclick = () => {
        if (typeof navTo === 'function') navTo(mode);
        else if (typeof switchMode === 'function') switchMode(mode);
      };
      chips.appendChild(b);
    });
  }

  function enhanceDrawer() {
    const searchWrap = document.getElementById('nav-drawer-search-wrap');
    if (searchWrap && !document.getElementById('v13-drawer-recent')) {
      const recent = document.createElement('div');
      recent.id = 'v13-drawer-recent';
      recent.className = 'v13-drawer-recent hidden';
      recent.innerHTML = `
        <div class="text-[10px] font-bold text-slate-500 mb-1">সাম্প্রতিক পেজ</div>
        <div id="v13-drawer-recent-chips" class="flex flex-wrap gap-1"></div>
      `;
      searchWrap.parentNode.insertBefore(recent, searchWrap.nextSibling);
      renderDrawerRecent();
    }

    const searchInput = document.getElementById('nav-drawer-search');
    if (searchInput && !searchInput.dataset.v13Bound) {
      searchInput.dataset.v13Bound = '1';
      const badge = document.createElement('div');
      badge.id = 'v13-drawer-match-count';
      badge.className = 'text-[10px] font-bold text-indigo-600 mt-1 hidden';
      searchInput.parentNode.appendChild(badge);
      searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim();
        if (!q) {
          badge.classList.add('hidden');
          return;
        }
        const items = document.querySelectorAll('#nav-drawer-body button');
        let vis = 0;
        items.forEach((btn) => { if (btn.style.display !== 'none' && btn.offsetParent !== null) vis++; });
        badge.textContent = `${vis}টি ফলাফল পাওয়া গেছে`;
        badge.classList.remove('hidden');
      });
    }

    const footer = document.getElementById('nav-drawer-footer');
    if (footer && !document.getElementById('v14-drawer-genius-btn') && !document.getElementById('v13-drawer-tools')) {
      const tools = document.createElement('div');
      tools.id = 'v13-drawer-tools';
      tools.className = 'flex items-center gap-1.5';
      tools.innerHTML = `
        <button type="button" onclick="toggleV13Theme()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="ডার্ক বা লাইট গ্লাস"><span class="v13-theme-icon">🌙</span></button>
        <button type="button" onclick="if(typeof closeNavDrawer==='function') closeNavDrawer(); if(typeof openSiSModal==='function') openSiSModal();" class="v13-pill-btn !py-1 !px-2 !text-[10px] !bg-amber-300/90 !text-slate-950" title="SI /S পাঠ্যপুস্তক">📘 SI /S</button>
        <button type="button" onclick="if(typeof closeNavDrawer==='function') closeNavDrawer(); openV13Diagnostics();" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="ডায়াগনস্টিকস">✅</button>
      `;
      footer.appendChild(tools);
      applyTheme();
    }
  }

  /* ---------- Advanced Ebook Reader Toolbar (#notes-view) ---------- */
  function applyReaderPrefs() {
    const view = document.getElementById('notes-view');
    if (!view) return;
    document.documentElement.style.setProperty('--v13-reader-font-scale', String(prefs.readerScale || 1));
    document.documentElement.style.setProperty('--v13-reader-line-height', prefs.readerLoose ? '2.05' : '1.78');
    view.classList.toggle('v13-reader-sepia', prefs.readerTheme === 'sepia');
    view.classList.toggle('v13-reader-night', prefs.readerTheme === 'night');
    document.body.classList.toggle('v13-focus-mode', !!prefs.focusMode);
    const scaleLbl = document.getElementById('v13-reader-scale-lbl');
    if (scaleLbl) scaleLbl.textContent = `${Math.round((prefs.readerScale || 1) * 100)}%`;
  }

  window.v13ReaderScale = function (delta) {
    prefs.readerScale = Math.max(0.85, Math.min(1.45, Math.round(((prefs.readerScale || 1) + delta) * 100) / 100));
    savePrefs();
    applyReaderPrefs();
  };

  window.v13ReaderTheme = function (theme) {
    prefs.readerTheme = theme;
    savePrefs();
    applyReaderPrefs();
    const names = { paper: 'সাদা পেপার', sepia: 'সেপিয়া মোড', night: 'নাইট মোড' };
    v13Toast(`📖 রিডার থিম: ${names[theme] || theme}`, 'ok');
  };

  window.v13ReaderSpacing = function () {
    prefs.readerLoose = !prefs.readerLoose;
    savePrefs();
    applyReaderPrefs();
    v13Toast(prefs.readerLoose ? '↕ প্রশস্ত লাইন স্পেসিং চালু' : '↕ স্বাভাবিক লাইন স্পেসিং চালু', 'ok');
  };

  window.v13ReaderFocus = function () {
    prefs.focusMode = !prefs.focusMode;
    savePrefs();
    applyReaderPrefs();
    v13Toast(prefs.focusMode ? '⛶ ফোকাস রিডিং চালু' : '⛶ স্বাভাবিক ভিউ চালু', 'ok');
  };

  window.v13SaveReaderBookmark = function () {
    const sel = document.getElementById('notes-unit-select');
    const unit = sel ? sel.value : '0';
    prefs.readerBookmarks = prefs.readerBookmarks || {};
    prefs.readerBookmarks[unit] = Math.round(window.scrollY || 0);
    savePrefs();
    v13Toast('🔖 এই অধ্যায়ের পড়ার অবস্থান সেভ হয়েছে', 'ok');
  };

  window.v13ResumeReaderBookmark = function () {
    const sel = document.getElementById('notes-unit-select');
    const unit = sel ? sel.value : '0';
    const y = (prefs.readerBookmarks || {})[unit];
    if (typeof y === 'number' && y > 0) {
      window.scrollTo({ top: y, behavior: 'smooth' });
      v13Toast('↩ শেষ পড়ার জায়গায় ফিরে যাওয়া হয়েছে', 'ok');
    } else {
      v13Toast('এই অধ্যায়ে এখনো কোনো বুকমার্ক নেই', 'warn');
    }
  };

  function clearReaderHighlights(root) {
    if (!root) return;
    root.querySelectorAll('mark.v13-hl').forEach((m) => {
      const parent = m.parentNode;
      parent.replaceChild(document.createTextNode(m.textContent), m);
      parent.normalize();
    });
  }

  window.v13ReaderHighlight = function (rawQuery) {
    const root = document.getElementById('notes-content');
    const cntEl = document.getElementById('v13-reader-hl-count');
    if (!root) return;
    clearReaderHighlights(root);
    const q = (rawQuery || '').trim();
    if (q.length < 2) {
      if (cntEl) cntEl.textContent = '';
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escaped})`, 'gi');
    let count = 0;
    nodes.forEach((node) => {
      if (!node.nodeValue || !re.test(node.nodeValue)) return;
      re.lastIndex = 0;
      const span = document.createElement('span');
      span.innerHTML = node.nodeValue.replace(re, (match) => {
        count++;
        return `<mark class="v13-hl">${match}</mark>`;
      });
      node.parentNode.replaceChild(span, node);
    });
    if (cntEl) cntEl.textContent = count > 0 ? `${count}টি` : 'নেই';
  };

  function updateReadingTime() {
    const root = document.getElementById('notes-content');
    const el = document.getElementById('v13-reader-time');
    if (!root || !el) return;
    const words = (root.textContent || '').trim().split(/\s+/).filter(Boolean).length;
    const mins = Math.max(1, Math.round(words / 180));
    el.textContent = `~${mins} মি. পাঠ`;
  }

  function enhanceEbookReader() {
    const view = document.getElementById('notes-view');
    if (!view || document.getElementById('v13-reader-toolbar')) return;

    const cards = view.querySelectorAll(':scope > div');
    if (cards.length >= 2) {
      cards[1].classList.add('v13-reader-card');
    }

    const bar = document.createElement('div');
    bar.id = 'v13-reader-toolbar';
    bar.className = 'v13-reader-bar no-print';
    bar.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1">
          <button type="button" onclick="v13ReaderScale(-0.08)" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="ফন্ট ছোট করুন">A-</button>
          <span id="v13-reader-scale-lbl" class="text-[10px] font-mono font-bold text-slate-600 px-1">100%</span>
          <button type="button" onclick="v13ReaderScale(0.08)" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="ফন্ট বড় করুন">A+</button>
          <span class="w-px h-4 bg-slate-300 mx-0.5"></span>
          <button type="button" onclick="v13ReaderTheme('paper')" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="সাদা পেপার">☀️</button>
          <button type="button" onclick="v13ReaderTheme('sepia')" class="v13-pill-btn !py-1 !px-2 !text-[10px] !bg-amber-50 !text-amber-900" title="সেপিয়া মোড">📜</button>
          <button type="button" onclick="v13ReaderTheme('night')" class="v13-pill-btn !py-1 !px-2 !text-[10px] !bg-slate-900 !text-slate-100" title="নাইট মোড">🌙</button>
          <button type="button" onclick="v13ReaderSpacing()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="লাইন স্পেসিং">↕</button>
          <button type="button" onclick="v13ReaderFocus()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="ফোকাস মোড">⛶</button>
          <button type="button" onclick="v13SaveReaderBookmark()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="পড়ার অবস্থান সেভ">🔖</button>
          <button type="button" onclick="v13ResumeReaderBookmark()" class="v13-pill-btn !py-1 !px-2 !text-[10px]" title="শেষ জায়গা থেকে পড়ুন">↩</button>
        </div>
        <div class="flex items-center gap-1.5">
          <input type="search" oninput="v13ReaderHighlight(this.value)" placeholder="অধ্যায়ে খুঁজুন..." class="w-28 sm:w-36 rounded-lg border border-purple-200 bg-white/90 px-2 py-1 text-[11px] text-slate-800 focus:outline-none" aria-label="অধ্যায়ে খুঁজুন" />
          <span id="v13-reader-hl-count" class="text-[10px] font-bold text-indigo-600 min-w-[26px]"></span>
          <span id="v13-reader-time" class="text-[10px] font-bold text-slate-500 whitespace-nowrap"></span>
        </div>
      </div>
      <div class="v13-reader-progress-track">
        <div id="v13-reader-progress-fill" class="v13-reader-progress-fill"></div>
      </div>
    `;
    view.insertBefore(bar, view.firstElementChild);

    // Passive rAF-throttled reading progress bar
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking || view.classList.contains('hidden')) return;
      ticking = true;
      requestAnimationFrame(() => {
        const fill = document.getElementById('v13-reader-progress-fill');
        if (fill) {
          const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          const pct = Math.max(0, Math.min(100, (window.scrollY / docH) * 100));
          fill.style.width = `${pct.toFixed(1)}%`;
        }
        ticking = false;
      });
    }, { passive: true });

    applyReaderPrefs();
    updateReadingTime();

    const content = document.getElementById('notes-content');
    if (content && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => updateReadingTime());
      obs.observe(content, { childList: true });
    }
  }

  /* ---------- Backup & Restore Storage Summary ---------- */
  function updateBackupSummary() {
    const el = document.getElementById('v13-backup-summary');
    if (!el) return;
    const keys = ['wbslst_nasa_pro_v1', 'wbslst_extra_pro_v1', 'wbslst_personal_notes_v1', 'wbslst_pr_studio_prefs_v1', PREF_KEY];
    let totalBytes = 0;
    const rows = [];
    keys.forEach((k) => {
      try {
        const v = localStorage.getItem(k);
        if (v) {
          const b = new Blob([v]).size;
          totalBytes += b;
          rows.push(`${k.replace('_v1', '')}: ${(b / 1024).toFixed(1)} KB`);
        }
      } catch (_) {}
    });
    el.textContent = totalBytes > 0
      ? `মোট সেভ করা ডেটা: ${(totalBytes / 1024).toFixed(1)} KB (${rows.length}টি মডিউল)`
      : 'এখনো কোনো লোকাল ডেটা সেভ হয়নি।';
  }

  function enhanceBackupModal() {
    const modal = document.getElementById('cloud-sync-modal');
    if (!modal || document.getElementById('v13-backup-summary-box')) return;
    const statusEl = document.getElementById('cs-status');
    if (!statusEl || !statusEl.parentNode || !statusEl.parentNode.parentNode) return;
    const box = document.createElement('div');
    box.id = 'v13-backup-summary-box';
    box.className = 'rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-emerald-950';
    box.innerHTML = `
      <span id="v13-backup-summary">ডেটা হিসাব করা হচ্ছে...</span>
      <button type="button" onclick="resetV13UiPrefs()" class="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-[10px] font-extrabold text-emerald-900 cursor-pointer">UI প্রিফারেন্স রিসেট</button>
    `;
    statusEl.parentNode.parentNode.appendChild(box);
    updateBackupSummary();
  }

  window.resetV13UiPrefs = function () {
    prefs = Object.assign({}, DEFAULT_PREFS, { todayDate: getToday() });
    savePrefs();
    applyTheme();
    applyReaderPrefs();
    updateDashboardStrip();
    v13Toast('UI প্রিফারেন্স রিসেট হয়েছে (প্রশ্ন ও নোট অক্ষত)', 'ok');
  };

  /* ---------- Command Center & Keyboard Shortcuts ---------- */
  function enrichCommandPalette() {
    if (typeof CMD_ITEMS === 'undefined' || !Array.isArray(CMD_ITEMS)) return;
    const extras = [
      { icon: '📘', title: 'SI /S — শিক্ষাবিজ্ঞান সম্পূর্ণ পাঠ্যপুস্তক', cat: 'v13 PRO', fn: () => { if (typeof openSiSModal === 'function') openSiSModal(); } },
      { icon: '🌓', title: 'ডার্ক / লাইট গ্লাস মোড টগল', cat: 'v13 PRO', fn: () => toggleV13Theme() },
      { icon: '🎯', title: 'দৈনিক পড়ার লক্ষ্য সেট করুন', cat: 'v13 PRO', fn: () => setV13DailyGoal() },
      { icon: '📖', title: 'ই-বুক রিডার (অ্যাডভান্সড)', cat: 'v13 PRO', fn: () => { if (typeof switchMode === 'function') switchMode('notes'); } },
      { icon: '✅', title: 'সিস্টেম ডায়াগনস্টিকস / ফাংশনাল টেস্ট', cat: 'v13 PRO', fn: () => openV13Diagnostics() }
    ];
    extras.forEach((item) => {
      if (!CMD_ITEMS.some((x) => x.title === item.title)) CMD_ITEMS.unshift(item);
    });
  }

  /* ---------- Live In-App Diagnostics Modal ---------- */
  function ensureUtilityModals() {
    if (!document.getElementById('v13-goal-modal')) {
      const m = document.createElement('div');
      m.id = 'v13-goal-modal';
      m.className = 'hidden fixed inset-0 z-[95] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 no-print';
      m.innerHTML = `
        <div class="bg-white rounded-2xl max-w-xs w-full p-5 shadow-2xl border border-indigo-200 space-y-3">
          <div class="text-sm font-extrabold text-indigo-950">🎯 দৈনিক প্রশ্ন অনুশীলনের লক্ষ্য</div>
          <p class="text-xs text-slate-600">প্রতিদিন কতটি MCQ অনুশীলন করতে চান? (৫–৩০০)</p>
          <input id="v13-goal-input" type="number" min="5" max="300" value="30" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900" />
          <div class="flex justify-end gap-2 pt-1">
            <button type="button" onclick="document.getElementById('v13-goal-modal').classList.add('hidden')" class="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer">বাতিল</button>
            <button type="button" onclick="saveV13DailyGoal()" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold cursor-pointer">সেভ করুন</button>
          </div>
        </div>
      `;
      m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); });
      document.body.appendChild(m);
    }

    if (!document.getElementById('v13-diagnostics-modal')) {
      const d = document.createElement('div');
      d.id = 'v13-diagnostics-modal';
      d.className = 'hidden fixed inset-0 z-[95] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 no-print';
      d.innerHTML = `
        <div class="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-indigo-200 overflow-hidden">
          <div class="bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#312E81] text-white px-5 py-3.5 flex items-center justify-between">
            <div>
              <div class="text-sm font-extrabold">✅ সিস্টেম ডায়াগনস্টিকস (v13)</div>
              <div class="text-[10px] text-cyan-300">অ্যাপের প্রতিটি মূল ফিচারের লাইভ যাচাই</div>
            </div>
            <button type="button" onclick="document.getElementById('v13-diagnostics-modal').classList.add('hidden')" class="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer">✕</button>
          </div>
          <div id="v13-diagnostics-body" class="p-4 space-y-2 text-xs max-h-[65vh] overflow-y-auto"></div>
          <div class="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-between items-center">
            <button type="button" onclick="openV13Diagnostics()" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold cursor-pointer">🔄 আবার পরীক্ষা করুন</button>
            <button type="button" onclick="document.getElementById('v13-diagnostics-modal').classList.add('hidden')" class="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">বন্ধ</button>
          </div>
        </div>
      `;
      d.addEventListener('click', (e) => { if (e.target === d) d.classList.add('hidden'); });
      document.body.appendChild(d);
    }
  }

  window.openV13Diagnostics = function () {
    ensureUtilityModals();
    const modal = document.getElementById('v13-diagnostics-modal');
    const body = document.getElementById('v13-diagnostics-body');
    if (!modal || !body) return;
    modal.classList.remove('hidden');

    const checks = [];
    const add = (label, ok, detail) => checks.push({ label, ok, detail });

    let lsOk = false;
    try {
      localStorage.setItem('__v13_test__', '1');
      lsOk = localStorage.getItem('__v13_test__') === '1';
      localStorage.removeItem('__v13_test__');
    } catch (_) {}
    add('লোকাল স্টোরেজ (Save/Load)', lsOk, lsOk ? 'সচল' : 'বাধাগ্রস্ত');

    const reqFns = ['switchMode', 'selectOption', 'startNewMock', 'submitMock', 'toggleBookmark', 'openNavDrawer', 'openCmdPalette', 'openSiSModal', 'downloadFullBackupJson', 'restoreFullBackupJson'];
    const missingFns = reqFns.filter((f) => typeof window[f] !== 'function');
    add('মূল JS ফাংশন (১০টি)', missingFns.length === 0, missingFns.length === 0 ? 'সবগুলো সক্রিয়' : 'অনুপস্থিত: ' + missingFns.join(', '));

    const reqIds = ['home-view', 'workspace-view', 'notes-view', 'nav-drawer', 'cmd-palette-modal', 'cloud-sync-modal', 'si-s-modal', 'v13-reader-toolbar', 'v13-dashboard-strip'];
    const missingIds = reqIds.filter((id) => !document.getElementById(id));
    add('মূল UI ভিউ ও মডাল', missingIds.length === 0, missingIds.length === 0 ? 'সবগুলো প্রস্তুত' : 'অনুপস্থিত: ' + missingIds.join(', '));

    const qCount = (typeof QUESTIONS !== 'undefined' && Array.isArray(QUESTIONS)) ? QUESTIONS.length : 0;
    const mockCount = (typeof ALL_MOCK_POOL !== 'undefined' && Array.isArray(ALL_MOCK_POOL)) ? ALL_MOCK_POOL.length : 0;
    const notesCount = (typeof NOTES_DATA !== 'undefined' && Array.isArray(NOTES_DATA)) ? NOTES_DATA.length : 0;
    add('প্রশ্ন ব্যাংক লোড', qCount > 0, qCount > 0 ? `${qCount}টি MCQ (মক পুল: ${mockCount})` : 'প্রশ্ন ব্যাংক পাওয়া যায়নি');
    add('ই-বুক অধ্যায় লোড', notesCount > 0, notesCount > 0 ? `${notesCount}টি ইউনিট প্রস্তুত` : 'নোটস পাওয়া যায়নি');

    const swSupport = 'serviceWorker' in navigator;
    add('অফলাইন PWA সাপোর্ট', swSupport, swSupport ? 'Service Worker সমর্থিত' : 'সমর্থিত নয়');

    const passCount = checks.filter((c) => c.ok).length;
    body.innerHTML = `
      <div class="rounded-xl p-2.5 ${passCount === checks.length ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'} font-extrabold text-center">
        ফলাফল: ${passCount}/${checks.length}টি পরীক্ষা সফল (PASS)
      </div>
      ${checks.map((c) => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${c.ok ? 'border-emerald-100 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/50'}">
          <span class="font-bold text-slate-800">${c.ok ? '✅' : '⚠️'} ${c.label}</span>
          <span class="text-[11px] font-mono font-bold ${c.ok ? 'text-emerald-700' : 'text-rose-700'}">${c.detail}</span>
        </div>
      `).join('')}
    `;
  };

  /* ---------- Wrap Existing Global Hooks Safely ---------- */
  function wrapHooks() {
    if (typeof window.switchMode === 'function' && !window.switchMode._v13Wrapped) {
      const orig = window.switchMode;
      const wrapped = function (mode) {
        const res = orig.apply(this, arguments);
        pushRecentView(mode);
        if (mode === 'notes') {
          enhanceEbookReader();
          setTimeout(updateReadingTime, 80);
        }
        return res;
      };
      wrapped._v13Wrapped = true;
      window.switchMode = wrapped;
    }

    if (typeof window.selectOption === 'function' && !window.selectOption._v13Wrapped) {
      const orig = window.selectOption;
      const wrapped = function () {
        const res = orig.apply(this, arguments);
        recordStudyActivity(1);
        return res;
      };
      wrapped._v13Wrapped = true;
      window.selectOption = wrapped;
    }

    if (typeof window.toggleBookmark === 'function' && !window.toggleBookmark._v13Wrapped) {
      const orig = window.toggleBookmark;
      const wrapped = function () {
        const res = orig.apply(this, arguments);
        v13Toast('🔖 বুকমার্ক আপডেট হয়েছে', 'ok');
        return res;
      };
      wrapped._v13Wrapped = true;
      window.toggleBookmark = wrapped;
    }

    if (typeof window.openCloudSyncModal === 'function' && !window.openCloudSyncModal._v13Wrapped) {
      const orig = window.openCloudSyncModal;
      const wrapped = function () {
        const res = orig.apply(this, arguments);
        enhanceBackupModal();
        updateBackupSummary();
        return res;
      };
      wrapped._v13Wrapped = true;
      window.openCloudSyncModal = wrapped;
    }

    if (typeof window.buildFullSyncPayload === 'function' && !window.buildFullSyncPayload._v13Wrapped) {
      const orig = window.buildFullSyncPayload;
      const wrapped = function () {
        const payload = orig.apply(this, arguments) || {};
        try { payload.v13Prefs = JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch (_) {}
        return payload;
      };
      wrapped._v13Wrapped = true;
      window.buildFullSyncPayload = wrapped;
    }

    if (typeof window.applyFullSyncPayload === 'function' && !window.applyFullSyncPayload._v13Wrapped) {
      const orig = window.applyFullSyncPayload;
      const wrapped = function (data) {
        const ok = orig.apply(this, arguments);
        try {
          if (data && data.v13Prefs && typeof data.v13Prefs === 'object') {
            localStorage.setItem(PREF_KEY, JSON.stringify(data.v13Prefs));
            prefs = loadPrefs();
            applyTheme();
            applyReaderPrefs();
            updateDashboardStrip();
            renderDrawerRecent();
          }
        } catch (_) {}
        return ok;
      };
      wrapped._v13Wrapped = true;
      window.applyFullSyncPayload = wrapped;
    }

    if (typeof window.toggleDarkMode === 'function' && !window.toggleDarkMode._v13Wrapped) {
      const orig = window.toggleDarkMode;
      const wrapped = function () {
        const res = orig.apply(this, arguments);
        prefs.dark = document.documentElement.classList.contains('dark-mode');
        savePrefs();
        applyTheme();
        return res;
      };
      wrapped._v13Wrapped = true;
      window.toggleDarkMode = wrapped;
    }
  }

  /* ---------- Global Keyboard Shortcuts (MCQ + Command Center) ---------- */
  function bindKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';

      // Ctrl+K / Cmd+K -> Command Center
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (typeof openCmdPalette === 'function') openCmdPalette();
        return;
      }

      if (e.key === 'Escape') {
        ['v13-goal-modal', 'v13-diagnostics-modal'].forEach((id) => {
          const el = document.getElementById(id);
          if (el && !el.classList.contains('hidden')) el.classList.add('hidden');
        });
        return;
      }

      if (inInput) return;

      // MCQ Practice/Mock shortcuts only when workspace-view is visible
      const ws = document.getElementById('workspace-view');
      if (!ws || ws.classList.contains('hidden')) return;

      const k = e.key.toLowerCase();
      const optMap = { '1': 0, '2': 1, '3': 2, '4': 3, 'a': 0, 'b': 1, 'c': 2, 'd': 3 };
      if (e.key === 'ArrowRight' && typeof nextQuestion === 'function') {
        nextQuestion();
      } else if (e.key === 'ArrowLeft' && typeof prevQuestion === 'function') {
        prevQuestion();
      } else if (k === 'r' && typeof revealCurrent === 'function') {
        revealCurrent();
      } else if (k === 'm' && typeof toggleBookmark === 'function') {
        toggleBookmark();
      } else if (Object.prototype.hasOwnProperty.call(optMap, k) && typeof selectOption === 'function') {
        selectOption(optMap[k]);
      }
    });
  }

  /* ---------- Init ---------- */
  function initV13() {
    applyTheme();
    ensureUtilityModals();
    injectDashboardStrip();
    enhanceDrawer();
    enhanceEbookReader();
    enhanceBackupModal();
    enrichCommandPalette();
    wrapHooks();
    bindKeyboardShortcuts();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initV13);
  } else {
    initV13();
  }
})();
