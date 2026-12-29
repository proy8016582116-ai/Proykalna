/* ==================== WBSLST Education Pro v20.1 — ULTRA-DESIGN ENGINE (BUG-FIXED) ==================== */
(function () {
  'use strict';

  const THEME_KEY = 'wbslst_v20_theme';
  const V13_PREF_KEY = 'wbslst_v13_prefs';
  const THEMES = [
    { id: 'indigo', label: 'Indigo', dot: '#6366f1' },
    { id: 'emerald', label: 'Emerald', dot: '#10b981' },
    { id: 'sepia', label: 'Sepia', dot: '#d97706' },
    { id: 'oled', label: 'OLED', dot: '#0f172a' }
  ];

  function syncV13DarkPref(isDark) {
    ['wbslst_v13_prefs_v1', V13_PREF_KEY].forEach(function (k) {
      try {
        const raw = localStorage.getItem(k);
        const prefs = raw ? JSON.parse(raw) : {};
        prefs.dark = !!isDark;
        localStorage.setItem(k, JSON.stringify(prefs));
      } catch (e) {}
    });
  }

  function applyV20Theme(themeId) {
    const valid = THEMES.some((t) => t.id === themeId) ? themeId : 'indigo';
    document.documentElement.setAttribute('data-v20-theme', valid);
    const isDark = valid === 'oled';
    document.documentElement.classList.toggle('dark-mode', isDark);
    if (document.body) document.body.classList.toggle('v13-dark', isDark);
    if (typeof state !== 'undefined') state.darkMode = isDark;
    syncV13DarkPref(isDark);
    try { localStorage.setItem(THEME_KEY, valid); } catch (e) {}
    document.querySelectorAll('.v20-swatch').forEach((btn) => {
      if (btn.getAttribute('data-theme') === valid) btn.classList.add('active');
      else btn.classList.remove('active');
    });
  }
  window.setV20Theme = applyV20Theme;

  function wrapHeaderDarkToggle() {
    if (typeof window.toggleDarkMode === 'function' && !window.toggleDarkMode._v20Wrapped) {
      const origToggle = window.toggleDarkMode;
      const wrapped = function () {
        const res = origToggle.apply(this, arguments);
        const nowDark = document.documentElement.classList.contains('dark-mode');
        const nextTheme = nowDark ? 'oled' : 'indigo';
        document.documentElement.setAttribute('data-v20-theme', nextTheme);
        if (document.body) document.body.classList.toggle('v13-dark', nowDark);
        syncV13DarkPref(nowDark);
        try { localStorage.setItem(THEME_KEY, nextTheme); } catch (e) {}
        document.querySelectorAll('.v20-swatch').forEach((btn) => {
          if (btn.getAttribute('data-theme') === nextTheme) btn.classList.add('active');
          else btn.classList.remove('active');
        });
        return res;
      };
      wrapped._v20Wrapped = true;
      window.toggleDarkMode = wrapped;
    }
  }

  function computeReadinessPct() {
    try {
      const ans = (typeof state !== 'undefined' && state.practiceAnswers) ? state.practiceAnswers : null;
      const solved = ans ? Object.keys(ans).length : 0;
      const total = (typeof QUESTIONS !== 'undefined' && QUESTIONS.length) ? QUESTIONS.length : 2450;
      if (solved > 0) return Math.min(100, Math.max(1, Math.round((solved / total) * 100)));
    } catch (e) {}
    return 0;
  }

  function syncAllPostPackCounters() {
    try {
      if (typeof buildPracticeList === 'function') buildPracticeList();
      const unitSelect = document.getElementById('unit-select');
      if (unitSelect && typeof UNITS !== 'undefined' && typeof QUESTIONS !== 'undefined' && unitSelect.options) {
        for (let i = 0; i < unitSelect.options.length; i++) {
          const opt = unitSelect.options[i];
          const uid = Number(opt.value);
          if (!uid) continue;
          const uObj = UNITS.find((u) => u.id === uid);
          if (uObj) {
            const cnt = QUESTIONS.filter((q) => q.u === uid).length;
            opt.textContent = uObj.title + ' (' + cnt.toLocaleString('bn-BD') + 'টি)';
          }
        }
      }
      const kpiPool = document.getElementById('dash-kpi-pool');
      if (kpiPool && typeof ALL_MOCK_POOL !== 'undefined') {
        kpiPool.textContent = ALL_MOCK_POOL.length.toLocaleString('en-US');
      }
      if (typeof updateDashKpis === 'function') updateDashKpis();
      if (typeof renderAll === 'function') renderAll();
    } catch (e) {}
  }

  function upgradeBentoVault() {
    let bar = document.getElementById('v18-exam-hit-bar');
    if (!bar) {
      const homeView = document.getElementById('home-view');
      if (!homeView) return;
      bar = document.createElement('div');
      bar.id = 'v18-exam-hit-bar';
      const firstChild = homeView.firstElementChild;
      if (firstChild && firstChild.nextSibling) homeView.insertBefore(bar, firstChild.nextSibling);
      else homeView.prepend(bar);
    }

    const savedTheme = (function () {
      try {
        const t = localStorage.getItem(THEME_KEY);
        if (t) return t;
        return document.documentElement.classList.contains('dark-mode') ? 'oled' : 'indigo';
      } catch (e) { return 'indigo'; }
    })();

    const pct = computeReadinessPct();
    const qTotal = (typeof QUESTIONS !== 'undefined' && QUESTIONS.length) ? QUESTIONS.length : 2450;
    const arTotal = ((typeof AR_QUESTIONS !== 'undefined' ? AR_QUESTIONS.length : 0) + (typeof TL_AR_QUESTIONS !== 'undefined' ? TL_AR_QUESTIONS.length : 0)) || 154;
    const matchTotal = (typeof TL_MATCH_SETS !== 'undefined' && TL_MATCH_SETS.length) ? TL_MATCH_SETS.length : 73;
    const r = 20;
    const circ = +(2 * Math.PI * r).toFixed(1);
    const offset = +(circ - (pct / 100) * circ).toFixed(1);

    bar.className = 'v20-bento-card';
    bar.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div class="flex items-center gap-3">
          <div style="position:relative;width:52px;height:52px;flex-shrink:0;" title="মোট সমাধান অগ্রগতি">
            <svg width="52" height="52" viewBox="0 0 52 52" style="transform:rotate(-90deg);">
              <circle cx="26" cy="26" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="5"></circle>
              <circle cx="26" cy="26" r="${r}" fill="none" stroke="#34d399" stroke-width="5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"></circle>
            </svg>
            <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#fff;">${pct}%</div>
          </div>
          <div>
            <div class="text-xs sm:text-sm font-extrabold tracking-tight">🏆 Rank-Decider Bento Vault <span class="text-amber-300 font-bold">v20</span></div>
            <div class="text-[11px] text-indigo-100/90 mt-0.5">${qTotal} MCQ • ${arTotal} A–R • ${matchTotal} Match • ১৪৮ ট্রিগার • SI/S -১/৩ মক</div>
          </div>
        </div>
        <div class="v20-theme-bar" role="group" aria-label="Theme Studio">
          ${THEMES.map((t) => `<button type="button" data-theme="${t.id}" onclick="setV20Theme('${t.id}')" class="v20-swatch ${savedTheme === t.id ? 'active' : ''}"><span class="v20-swatch-dot" style="background:${t.dot};"></span>${t.label}</button>`).join('')}
        </div>
      </div>
      <div class="v20-pill-rail" aria-label="Quick Exam-Hit Modules">
        <button type="button" onclick="openV19KL('v19_keywords')" class="v20-pill-btn v20-pill-cyan">🔑 কীওয়ার্ড ট্রিগার</button>
        <button type="button" onclick="openV18StatDrill()" class="v20-pill-btn v20-pill-emerald">🧮 Numerical Drill (১৫)</button>
        <button type="button" onclick="openV18KL('v18_const')" class="v20-pill-btn v20-pill-gold">📜 সংবিধান ও WB নীতি</button>
        <button type="button" onclick="openV19KL('v19_blaster')" class="v20-pill-btn v20-pill-rose">⏱️ ৫-মি. Blaster</button>
        <button type="button" onclick="openV18KL('v18_matrix')" class="v20-pill-btn">⚡ যমজ ম্যাট্রিক্স</button>
        <button type="button" onclick="openV19KL('v19_rank_stats')" class="v20-pill-btn">📊 স্ট্যাটস ও FIACS</button>
        <button type="button" onclick="openV19KL('v19_phil_psy')" class="v20-pill-btn">🧠 ১২-দর্শন ও মডেল</button>
        <button type="button" onclick="openV18KL('v18_flash')" class="v20-pill-btn">📚 বই-উক্তি ফ্ল্যাশকার্ড</button>
        <button type="button" onclick="openV18KL('v18_research')" class="v20-pill-btn">🔬 রিসার্চ ডিপ-ডাইভ</button>
      </div>`;

    applyV20Theme(savedTheme);
  }
  window.renderV20BentoBar = upgradeBentoVault;

  function bootV20() {
    syncAllPostPackCounters();
    wrapHeaderDarkToggle();
    upgradeBentoVault();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootV20);
  } else {
    bootV20();
  }
})();
