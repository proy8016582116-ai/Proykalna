/* ==================== WBSLST Education Pro v14 — GENIUS TRAINER ENGINE ==================== */
(function () {
  'use strict';

  const GT_KEY = 'wbslst_genius_trainer_v14';
  const SM2_INTERVALS = [1, 3, 7, 14, 30]; // days
  const OPT_LETTERS = ['A', 'B', 'C', 'D'];
  const AUTOPSY_TAGS = [
    { id: 'concept', label: 'ধারণার ঘাটতি (Concept)' },
    { id: 'careless', label: 'তাড়াহুড়ো / ভুল পড়া (Careless)' },
    { id: 'confused', label: 'অপশনে বিভ্রান্তি (Trap)' },
    { id: 'time', label: 'সময়ের চাপ (Speed)' }
  ];

  function todayMs() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function defaultState() {
    return {
      units: {}, // { [unitId]: { attempts, correct, totalSec } }
      srs: {},   // { [qKey]: { id, u, stage, nextDueMs, lapses, lastSeenMs } }
      autopsy: { concept: 0, careless: 0, confused: 0, time: 0 },
      missionsCompleted: 0,
      totalTrained: 0,
      totalTimeSec: 0,
      xp: 0,
      lastMissionDate: ''
    };
  }

  function loadGT() {
    try {
      const raw = localStorage.getItem(GT_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const base = defaultState();
      return {
        units: parsed.units || base.units,
        srs: parsed.srs || base.srs,
        autopsy: Object.assign({}, base.autopsy, parsed.autopsy || {}),
        missionsCompleted: Number(parsed.missionsCompleted) || 0,
        totalTrained: Number(parsed.totalTrained) || 0,
        totalTimeSec: Number(parsed.totalTimeSec) || 0,
        xp: Number(parsed.xp) || 0,
        lastMissionDate: parsed.lastMissionDate || ''
      };
    } catch (_) {
      return defaultState();
    }
  }

  let gt = loadGT();
  function saveGT() {
    try { localStorage.setItem(GT_KEY, JSON.stringify(gt)); } catch (_) {}
  }

  function getPool() {
    if (typeof ALL_MOCK_POOL !== 'undefined' && Array.isArray(ALL_MOCK_POOL) && ALL_MOCK_POOL.length > 0) {
      return ALL_MOCK_POOL;
    }
    if (typeof QUESTIONS !== 'undefined' && Array.isArray(QUESTIONS)) {
      return QUESTIONS;
    }
    return [];
  }

  function getUnitsList() {
    if (typeof UNITS !== 'undefined' && Array.isArray(UNITS) && UNITS.length > 0) return UNITS;
    return Array.from({ length: 10 }, (_, i) => ({ id: i + 1, title: `ইউনিট ${i + 1}`, short: `ইউনিট ${i + 1}` }));
  }

  function qKeyOf(q) {
    return `${q.u || 0}_${q.id}`;
  }

  function findQuestionByKey(qKey) {
    const pool = getPool();
    for (let i = 0; i < pool.length; i++) {
      if (qKeyOf(pool[i]) === qKey) return pool[i];
    }
    return null;
  }

  function recordResult(q, isCorrect, elapsedSec) {
    if (!q) return;
    const u = Number(q.u) || 1;
    if (!gt.units[u]) gt.units[u] = { attempts: 0, correct: 0, totalSec: 0 };
    gt.units[u].attempts += 1;
    if (isCorrect) gt.units[u].correct += 1;
    const sec = Math.max(1, Math.min(180, Math.round(elapsedSec || 12)));
    gt.units[u].totalSec += sec;

    gt.totalTrained += 1;
    gt.totalTimeSec += sec;
    gt.xp += isCorrect ? 10 : 3;

    const k = qKeyOf(q);
    const now = todayMs();
    const cur = gt.srs[k];
    if (!isCorrect) {
      gt.srs[k] = {
        id: q.id,
        u: u,
        stage: 0,
        nextDueMs: now, // Due immediately for spaced-repetition rescue
        lapses: (cur ? cur.lapses : 0) + 1,
        lastSeenMs: Date.now()
      };
    } else if (cur) {
      const nextStage = Math.min(SM2_INTERVALS.length - 1, (cur.stage || 0) + 1);
      const days = SM2_INTERVALS[nextStage];
      gt.srs[k] = {
        id: q.id,
        u: u,
        stage: nextStage,
        nextDueMs: now + days * 86400000,
        lapses: cur.lapses || 0,
        lastSeenMs: Date.now()
      };
    }
    saveGT();
    renderHomeGeniusCard();
  }

  function rateSrsConfidence(q, quality) {
    // quality: 'again' | 'hard' | 'good' | 'easy'
    const k = qKeyOf(q);
    const now = todayMs();
    const cur = gt.srs[k] || { id: q.id, u: q.u || 1, stage: 0, lapses: 0 };
    let stage = cur.stage || 0;
    if (quality === 'again') stage = 0;
    else if (quality === 'hard') stage = Math.max(0, stage);
    else if (quality === 'good') stage = Math.min(SM2_INTERVALS.length - 1, stage + 1);
    else if (quality === 'easy') stage = Math.min(SM2_INTERVALS.length - 1, stage + 2);

    const days = quality === 'again' ? 0 : SM2_INTERVALS[stage];
    gt.srs[k] = {
      id: q.id,
      u: q.u || 1,
      stage: stage,
      nextDueMs: now + days * 86400000,
      lapses: cur.lapses + (quality === 'again' ? 1 : 0),
      lastSeenMs: Date.now()
    };
    saveGT();
    renderHomeGeniusCard();
  }

  function getDueSrsQuestions(limit) {
    const now = todayMs();
    const entries = Object.entries(gt.srs || {})
      .filter(([, v]) => v && (v.nextDueMs || 0) <= now)
      .sort((a, b) => (b[1].lapses || 0) - (a[1].lapses || 0) || (a[1].nextDueMs || 0) - (b[1].nextDueMs || 0));
    const out = [];
    for (let i = 0; i < entries.length && out.length < (limit || 20); i++) {
      const q = findQuestionByKey(entries[i][0]);
      if (q) out.push(q);
    }
    return out;
  }

  function computeAnalytics() {
    const units = getUnitsList();
    let totalAtt = 0;
    let totalCor = 0;
    let coveredUnits = 0;
    let lowestAcc = 100;
    let weakestUnit = units[0];

    const unitStats = units.map((u) => {
      const st = gt.units[u.id] || { attempts: 0, correct: 0, totalSec: 0 };
      const acc = st.attempts > 0 ? Math.round((st.correct / st.attempts) * 100) : null;
      const avgSec = st.attempts > 0 ? Math.round(st.totalSec / st.attempts) : 0;
      totalAtt += st.attempts;
      totalCor += st.correct;
      if (st.attempts >= 5) coveredUnits += 1;
      const effectiveScore = acc === null ? -1 : acc;
      if (acc !== null && acc < lowestAcc) {
        lowestAcc = acc;
        weakestUnit = u;
      }
      let tier = 'untested';
      if (acc !== null) {
        if (acc >= 80 && st.attempts >= 5) tier = 'mastered';
        else if (acc >= 60) tier = 'building';
        else tier = 'weak';
      }
      return { id: u.id, short: u.short || u.title, title: u.title, attempts: st.attempts, correct: st.correct, acc, avgSec, tier, effectiveScore };
    });

    // If no unit has been attempted yet, pick Unit 1; if some are untested and all tested are >= 80%, suggest first untested unit
    const weakTested = unitStats.filter((x) => x.acc !== null && x.acc < 80).sort((a, b) => a.acc - b.acc);
    const untested = unitStats.filter((x) => x.attempts < 5);
    const priorityUnit = weakTested[0] || untested[0] || unitStats.slice().sort((a, b) => (a.acc || 0) - (b.acc || 0))[0];

    const overallAcc = totalAtt > 0 ? Math.round((totalCor / totalAtt) * 100) : 0;
    const coveragePct = Math.round((coveredUnits / Math.max(1, units.length)) * 100);
    const dueCount = getDueSrsQuestions(200).length;
    const srsClearance = dueCount === 0 ? 100 : Math.max(0, 100 - dueCount * 4);
    const weakFloor = totalAtt > 0 ? (weakTested[0] ? weakTested[0].acc : lowestAcc) : 0;

    // Weighted Exam Readiness Score (0-100)
    const readiness = totalAtt === 0
      ? 0
      : Math.round(overallAcc * 0.45 + coveragePct * 0.25 + weakFloor * 0.20 + srsClearance * 0.10);

    // Predicted WBSSC SLST score out of 60 (conservative psychometric model)
    const predicted60 = totalAtt < 10
      ? Math.round((overallAcc / 100) * 60 * 0.82)
      : Math.min(60, Math.round((readiness / 100) * 60));

    let band = 'শুরু করুন (Baseline Needed)';
    let bandColor = 'text-slate-300';
    if (totalAtt >= 10) {
      if (predicted60 >= 52) { band = '🏆 Top-Rank Safe Zone (52+/60)'; bandColor = 'text-emerald-300'; }
      else if (predicted60 >= 46) { band = '✅ Qualification Zone (46–51/60)'; bandColor = 'text-cyan-300'; }
      else if (predicted60 >= 36) { band = '📈 Rising Contender (36–45/60)'; bandColor = 'text-amber-300'; }
      else { band = '🔥 Foundation Repair Mode (<36/60)'; bandColor = 'text-rose-300'; }
    }

    return { unitStats, priorityUnit, overallAcc, coveragePct, dueCount, readiness, predicted60, band, bandColor, totalAtt };
  }

  /* ---------- Interactive Genius Session State ---------- */
  let session = null;
  let sessionTick = null;

  function pickRandom(arr, count, excludeKeys) {
    const copy = arr.filter((q) => !excludeKeys.has(qKeyOf(q)));
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
    }
    const chosen = copy.slice(0, count);
    chosen.forEach((q) => excludeKeys.add(qKeyOf(q)));
    return chosen;
  }

  function buildSession(mode, unitId) {
    const pool = getPool();
    const used = new Set();
    let items = [];
    let title = '🧠 ডেইলি জিনিয়াস মিশন (১৫ প্রশ্ন)';

    if (mode === 'srs') {
      title = '🔁 স্মার্ট স্পেসড রিপিটিশন রিভিউ';
      const due = getDueSrsQuestions(15);
      items = due.map((q) => ({ q, phase: 'Mistake Rescue (SM-2)' }));
      if (!items.length) {
        items = pickRandom(pool, 10, used).map((q) => ({ q, phase: 'Retention Check' }));
      }
    } else if (mode === 'unit' && unitId) {
      const uObj = getUnitsList().find((x) => x.id === Number(unitId));
      title = `🎯 উইক-ইউনিট স্নাইপার: ${uObj ? uObj.short : 'ইউনিট ' + unitId}`;
      const uPool = pool.filter((q) => Number(q.u) === Number(unitId));
      items = pickRandom(uPool.length ? uPool : pool, 15, used).map((q) => ({ q, phase: uObj ? uObj.short : 'Unit Drill' }));
    } else if (mode === 'sprint') {
      title = '⚡ এক্সাম-স্পিড স্নাইপার (২০ প্রশ্ন • লক্ষ্য ৪৫ সে./প্রশ্ন)';
      items = pickRandom(pool, 20, used).map((q) => ({ q, phase: 'Exam-Speed Sprint' }));
    } else {
      // Adaptive 3-phase Daily Genius Mission
      const an = computeAnalytics();
      const due = getDueSrsQuestions(5);
      due.forEach((q) => { used.add(qKeyOf(q)); items.push({ q, phase: 'ধাপ ১: ভুল প্রশ্ন রিস্কিউ (SM-2)' }); });

      const targetUnitId = an.priorityUnit ? an.priorityUnit.id : 1;
      const uPool = pool.filter((q) => Number(q.u) === targetUnitId);
      const weakQs = pickRandom(uPool.length ? uPool : pool, 5, used);
      weakQs.forEach((q) => items.push({ q, phase: `ধাপ ২: দুর্বল ইউনিট ফিক্স (U-${targetUnitId})` }));

      const sprintNeed = Math.max(5, 15 - items.length);
      const sprintQs = pickRandom(pool, sprintNeed, used);
      sprintQs.forEach((q) => items.push({ q, phase: 'ধাপ ৩: এক্সাম-স্পিড মিক্সড স্প্রিন্ট' }));
    }

    return {
      mode,
      title,
      items,
      idx: 0,
      answered: false,
      selectedOpt: -1,
      correctCount: 0,
      wrongCount: 0,
      qStartMs: Date.now(),
      sessionStartMs: Date.now(),
      autopsyTagged: false,
      rated: false
    };
  }

  function stopSessionTimer() {
    if (sessionTick) { clearInterval(sessionTick); sessionTick = null; }
  }

  function startSessionTimer() {
    stopSessionTimer();
    sessionTick = setInterval(() => {
      if (!session) return;
      const el = document.getElementById('gt-q-timer');
      if (el && !session.answered) {
        const sec = Math.floor((Date.now() - session.qStartMs) / 1000);
        el.textContent = `⏱ ${sec} সে.`;
        el.className = sec > 45
          ? 'text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700'
          : 'text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800';
      }
    }, 500);
  }

  /* ---------- Render Home Genius Trainer Card ---------- */
  function renderHomeGeniusCard() {
    const home = document.getElementById('home-view');
    if (!home) return;
    let card = document.getElementById('v14-genius-home-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'v14-genius-home-card';
      card.className = 'relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B1120] via-[#1E1B4B] to-[#0F172A] text-white p-4 shadow-xl border border-cyan-400/30';
      const strip = document.getElementById('v13-dashboard-strip');
      if (strip && strip.nextSibling) home.insertBefore(card, strip.nextSibling);
      else home.insertBefore(card, home.children[1] || null);
    }

    const an = computeAnalytics();
    const weakLabel = an.priorityUnit ? `${an.priorityUnit.short}${an.priorityUnit.acc !== null ? ' (' + an.priorityUnit.acc + '%)' : ' (শুরু বাকি)'}` : 'ইউনিট ১';
    card.innerHTML = `
      <div class="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full bg-cyan-400/15 blur-3xl"></div>
      <div class="relative flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 via-indigo-500 to-fuchsia-500 flex items-center justify-center text-xl shadow-lg shrink-0">🧠</div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm sm:text-base font-extrabold tracking-tight text-white">GENIUS EXAM TRAINER</h3>
              <span class="px-2 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/40 text-cyan-200 text-[10px] font-extrabold">Adaptive SM-2 + Cutoff Predictor</span>
            </div>
            <p class="text-[11px] sm:text-xs text-slate-300 mt-0.5">
              সম্ভাব্য স্কোর: <strong class="text-white font-mono">${an.predicted60}/60</strong> •
              <span class="${an.bandColor} font-bold">${an.band}</span> •
              ফোকাস ইউনিট: <strong class="text-amber-300">${weakLabel}</strong>
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <div class="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-center">
            <div class="text-[9px] text-slate-300 font-bold uppercase">Readiness</div>
            <div class="text-sm font-black font-mono text-cyan-300">${an.readiness}%</div>
          </div>
          <div class="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-center">
            <div class="text-[9px] text-slate-300 font-bold uppercase">Due Review</div>
            <div class="text-sm font-black font-mono ${an.dueCount > 0 ? 'text-amber-300' : 'text-emerald-300'}">${an.dueCount}</div>
          </div>
          <button type="button" onclick="openGeniusTrainer('mission')" class="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 text-slate-950 text-xs font-black shadow-lg cursor-pointer transition whitespace-nowrap">
            ▶ আজকের মিশন শুরু
          </button>
          <button type="button" onclick="openGeniusTrainer('dashboard')" class="px-3 py-2 rounded-xl bg-white/12 hover:bg-white/22 border border-white/20 text-white text-xs font-bold cursor-pointer transition whitespace-nowrap">
            📊 রেডার ও প্ল্যান
          </button>
        </div>
      </div>
    `;
  }

  /* ---------- Genius Trainer Modal UI ---------- */
  function ensureGeniusModal() {
    if (document.getElementById('v14-genius-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'v14-genius-modal';
    modal.className = 'hidden fixed inset-0 z-[92] bg-slate-950/88 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Genius Exam Trainer');
    modal.innerHTML = `
      <div class="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-indigo-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        <div class="bg-gradient-to-r from-[#0B1120] via-[#1E1B4B] to-[#312E81] text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-cyan-400/20 border border-cyan-300/40 flex items-center justify-center text-lg shrink-0">🧠</span>
            <div class="min-w-0">
              <div class="text-sm sm:text-base font-extrabold truncate">WBSLST GENIUS EXAM TRAINER</div>
              <div class="text-[10px] text-cyan-200 truncate">Adaptive Weakness Radar • SM-2 Spaced Repetition • Cutoff Predictor</div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="renderGeniusDashboard()" class="px-2.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/22 text-[11px] font-bold text-white cursor-pointer">📊 ড্যাশবোর্ড</button>
            <button type="button" onclick="closeGeniusTrainer()" class="px-2.5 py-1.5 rounded-lg bg-rose-500/85 hover:bg-rose-500 text-[11px] font-extrabold text-white cursor-pointer">✕ বন্ধ</button>
          </div>
        </div>
        <div id="v14-genius-body" class="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1"></div>
      </div>
    `;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeGeniusTrainer(); });
    document.body.appendChild(modal);
  }

  window.openGeniusTrainer = function (startMode, unitId) {
    ensureGeniusModal();
    const modal = document.getElementById('v14-genius-modal');
    if (modal) modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (startMode === 'mission' || startMode === 'srs' || startMode === 'unit' || startMode === 'sprint') {
      startGeniusSession(startMode, unitId);
    } else {
      renderGeniusDashboard();
    }
  };

  window.closeGeniusTrainer = function () {
    stopSessionTimer();
    const modal = document.getElementById('v14-genius-modal');
    if (modal) modal.classList.add('hidden');
    document.body.style.overflow = '';
    renderHomeGeniusCard();
  };

  window.renderGeniusDashboard = function () {
    stopSessionTimer();
    session = null;
    const body = document.getElementById('v14-genius-body');
    if (!body) return;
    const an = computeAnalytics();
    const totalAutopsy = Object.values(gt.autopsy).reduce((a, b) => a + b, 0);

    body.innerHTML = `
      <!-- Top Readiness & Cutoff Predictor -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="rounded-2xl bg-gradient-to-br from-indigo-950 to-slate-900 text-white p-4 border border-indigo-400/30">
          <div class="text-[10px] font-bold uppercase text-cyan-300">Exam Readiness Score</div>
          <div class="flex items-baseline gap-2 mt-1">
            <span class="text-3xl font-black font-mono text-white">${an.readiness}</span>
            <span class="text-xs text-slate-300">/ 100</span>
          </div>
          <div class="w-full h-2 bg-white/10 rounded-full overflow-hidden mt-2">
            <div class="h-full bg-gradient-to-r from-rose-400 via-amber-400 to-emerald-400 rounded-full" style="width:${an.readiness}%"></div>
          </div>
          <div class="text-[11px] font-bold mt-2 ${an.bandColor}">${an.band}</div>
        </div>

        <div class="rounded-2xl bg-slate-50 p-4 border border-slate-200 space-y-1.5">
          <div class="text-[10px] font-bold uppercase text-slate-500">Predicted WBSSC Score</div>
          <div class="text-3xl font-black font-mono text-indigo-950">${an.predicted60}<span class="text-sm text-slate-500">/60</span></div>
          <div class="text-[11px] text-slate-600">লক্ষ্য (Safe Cutoff): <strong class="text-emerald-700">৫২+/৬০</strong></div>
          <div class="text-[11px] text-slate-600">সঠিকতার হার: <strong class="text-indigo-700">${an.overallAcc}%</strong> (${an.totalAtt}টি প্রশ্ন)</div>
        </div>

        <div class="rounded-2xl bg-amber-50/70 p-4 border border-amber-200 space-y-1.5">
          <div class="text-[10px] font-bold uppercase text-amber-800">SM-2 Spaced Repetition Queue</div>
          <div class="text-3xl font-black font-mono text-amber-900">${an.dueCount} <span class="text-xs font-sans font-bold">বকেয়া</span></div>
          <div class="text-[11px] text-amber-900">ভুল প্রশ্নগুলো ১→৩→৭→১৪→৩০ দিন পরপর মনে করিয়ে দেবে।</div>
          <button type="button" onclick="startGeniusSession('srs')" class="mt-1 w-full py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold cursor-pointer">
            🔁 বকেয়া রিভিউ শুরু করুন
          </button>
        </div>
      </div>

      <!-- 3 Adaptive Training Launchers -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button type="button" onclick="startGeniusSession('mission')" class="text-left p-3.5 rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-600 text-white shadow-md hover:brightness-105 cursor-pointer transition">
          <div class="text-xs font-black">🚀 ডেইলি জিনিয়াস মিশন (১৫ Q)</div>
          <div class="text-[11px] text-indigo-100 mt-0.5">ভুল রিস্কিউ + দুর্বল ইউনিট + স্পিড স্প্রিন্ট</div>
        </button>
        <button type="button" onclick="startGeniusSession('unit', ${an.priorityUnit ? an.priorityUnit.id : 1})" class="text-left p-3.5 rounded-2xl bg-gradient-to-br from-rose-600 to-orange-500 text-white shadow-md hover:brightness-105 cursor-pointer transition">
          <div class="text-xs font-black">🎯 উইক-ইউনিট স্নাইপার</div>
          <div class="text-[11px] text-rose-100 mt-0.5">সর্বোচ্চ গুরুত্ব: ${an.priorityUnit ? an.priorityUnit.short : 'ইউনিট ১'}</div>
        </button>
        <button type="button" onclick="startGeniusSession('sprint')" class="text-left p-3.5 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-md hover:brightness-105 cursor-pointer transition">
          <div class="text-xs font-black">⚡ এক্সাম-স্পিড স্প্রিন্ট (২০ Q)</div>
          <div class="text-[11px] text-emerald-100 mt-0.5">লক্ষ্য: প্রতি প্রশ্নে ≤ ৪৫ সেকেন্ড</div>
        </button>
      </div>

      <!-- 10-Unit Mastery Heatmap -->
      <div class="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs sm:text-sm font-extrabold text-indigo-950">🧭 ১০-ইউনিট মাস্টারি হিটম্যাপ (ক্লিক করে সরাসরি প্র্যাকটিস করুন)</div>
          <span class="text-[10px] font-bold text-slate-500">কভারেজ: ${an.coveragePct}%</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${an.unitStats.map((u) => {
            const cls = u.tier === 'mastered'
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
              : u.tier === 'building'
                ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                : u.tier === 'weak'
                  ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700';
            const badge = u.acc === null ? 'শুরু হয়নি' : `${u.acc}% (${u.attempts} Q)`;
            return `
              <button type="button" onclick="startGeniusSession('unit', ${u.id})" class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${cls} hover:shadow-sm cursor-pointer text-left transition">
                <div class="min-w-0">
                  <div class="text-xs font-extrabold truncate">U${u.id}: ${u.short}</div>
                  <div class="text-[10px] opacity-80">${u.avgSec > 0 ? 'গড় সময়: ' + u.avgSec + ' সে.' : 'ক্লিক করে ডায়াগনস্টিক শুরু করুন'}</div>
                </div>
                <span class="text-[11px] font-mono font-black shrink-0">${badge}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Mistake Autopsy Breakdown -->
      <div class="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs font-extrabold text-indigo-950">🔬 ভুলের কারণ বিশ্লেষণ (Mistake Autopsy)</div>
        <div class="flex flex-wrap gap-1.5">
          ${AUTOPSY_TAGS.map((t) => {
            const n = gt.autopsy[t.id] || 0;
            const pct = totalAutopsy > 0 ? Math.round((n / totalAutopsy) * 100) : 0;
            return `<span class="px-2.5 py-1 rounded-full bg-white border border-indigo-200 text-[10px] font-bold text-indigo-900">${t.label}: <strong>${n}</strong> (${pct}%)</span>`;
          }).join('')}
        </div>
      </div>
    `;
  };

  window.startGeniusSession = function (mode, unitId) {
    session = buildSession(mode, unitId);
    if (!session.items.length) {
      if (typeof v13Toast === 'function') v13Toast('প্রশ্ন ব্যাংক লোড হয়নি', 'warn');
      return;
    }
    renderGeniusQuestion();
    startSessionTimer();
  };

  function renderGeniusQuestion() {
    const body = document.getElementById('v14-genius-body');
    if (!body || !session) return;

    if (session.idx >= session.items.length) {
      stopSessionTimer();
      gt.missionsCompleted += 1;
      gt.lastMissionDate = new Date().toISOString().slice(0, 10);
      saveGT();
      const total = session.items.length;
      const acc = Math.round((session.correctCount / Math.max(1, total)) * 100);
      const totalSec = Math.max(1, Math.round((Date.now() - session.sessionStartMs) / 1000));
      const avgSec = Math.round(totalSec / Math.max(1, total));
      body.innerHTML = `
        <div class="text-center py-6 space-y-4">
          <div class="text-4xl">${acc >= 80 ? '🏆' : acc >= 60 ? '🎯' : '💪'}</div>
          <h3 class="text-xl font-black text-indigo-950">সেশন সম্পন্ন!</h3>
          <div class="grid grid-cols-3 gap-3 max-w-md mx-auto">
            <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
              <div class="text-[10px] font-bold text-emerald-700">সঠিকতা</div>
              <div class="text-2xl font-black font-mono text-emerald-900">${acc}%</div>
            </div>
            <div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200">
              <div class="text-[10px] font-bold text-indigo-700">স্কোর</div>
              <div class="text-2xl font-black font-mono text-indigo-900">${session.correctCount}/${total}</div>
            </div>
            <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200">
              <div class="text-[10px] font-bold text-amber-700">গড় গতি</div>
              <div class="text-2xl font-black font-mono text-amber-900">${avgSec}s</div>
            </div>
          </div>
          <p class="text-xs text-slate-600 max-w-md mx-auto">
            ${session.wrongCount > 0
              ? `ভুল হওয়া ${session.wrongCount}টি প্রশ্ন স্বয়ংক্রিয়ভাবে SM-2 Spaced Repetition কিউতে যোগ হয়েছে যাতে আপনি আর কখনো না ভোলেন।`
              : 'অসাধারণ! প্রতিটি প্রশ্নের উত্তর সঠিক হয়েছে — আপনার Exam Readiness Score বেড়েছে!'}
          </p>
          <div class="flex flex-wrap justify-center gap-2 pt-2">
            <button type="button" onclick="renderGeniusDashboard()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer">📊 রেডার ও স্কোর দেখুন</button>
            <button type="button" onclick="startGeniusSession('mission')" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer">🔄 নতুন মিশন শুরু</button>
          </div>
        </div>
      `;
      renderHomeGeniusCard();
      return;
    }

    const item = session.items[session.idx];
    const q = item.q;
    const pct = Math.round(((session.idx + (session.answered ? 1 : 0)) / session.items.length) * 100);

    body.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900 text-[11px] font-extrabold">${item.phase}</span>
          <div class="flex items-center gap-2">
            <span id="gt-q-timer" class="text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">⏱ 0 সে.</span>
            <span class="text-xs font-mono font-black text-slate-700">${session.idx + 1} / ${session.items.length}</span>
          </div>
        </div>

        <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
          <div class="h-full bg-gradient-to-r from-indigo-500 via-cyan-500 to-emerald-500 transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div class="text-sm sm:text-base font-extrabold text-slate-900 leading-relaxed">${q.q}</div>
        </div>

        <div class="grid grid-cols-1 gap-2">
          ${(q.o || []).map((opt, oi) => {
            let style = 'bg-white border-slate-200 hover:border-indigo-400 text-slate-800';
            if (session.answered) {
              if (oi === q.a) style = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-extrabold';
              else if (oi === session.selectedOpt) style = 'bg-rose-50 border-rose-500 text-rose-950';
              else style = 'bg-slate-50 border-slate-200 text-slate-500 opacity-75';
            }
            return `
              <button type="button" ${session.answered ? 'disabled' : ''} onclick="answerGeniusQ(${oi})" class="w-full text-left px-3.5 py-2.5 rounded-xl border-2 ${style} text-xs sm:text-sm font-semibold flex items-start gap-2.5 cursor-pointer transition">
                <span class="w-6 h-6 rounded-lg bg-slate-100 text-slate-800 font-mono text-xs font-black flex items-center justify-center shrink-0">${OPT_LETTERS[oi] || oi + 1}</span>
                <span class="flex-1">${opt}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${session.answered ? `
          <div class="rounded-2xl border ${session.selectedOpt === q.a ? 'border-emerald-200 bg-emerald-50/80' : 'border-amber-200 bg-amber-50/80'} p-3.5 space-y-2.5">
            <div class="text-xs font-extrabold ${session.selectedOpt === q.a ? 'text-emerald-900' : 'text-amber-950'}">
              ${session.selectedOpt === q.a ? '✅ একদম সঠিক উত্তর!' : `❌ সঠিক উত্তর: ${OPT_LETTERS[q.a] || ''}) ${(q.o || [])[q.a] || ''}`}
            </div>
            ${q.e ? `<div class="text-xs text-slate-800 leading-relaxed"><strong>ব্যাখ্যা:</strong> ${q.e}</div>` : ''}

            ${session.selectedOpt !== q.a && !session.autopsyTagged ? `
              <div class="pt-1 border-t border-amber-200/80">
                <div class="text-[10px] font-extrabold text-amber-900 mb-1.5">🔬 ভুলের কারণ ট্যাগ করুন (অটো-লগ):</div>
                <div class="flex flex-wrap gap-1.5">
                  ${AUTOPSY_TAGS.map((t) => `<button type="button" onclick="tagGeniusAutopsy('${t.id}')" class="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[10px] font-bold text-amber-950 cursor-pointer">${t.label}</button>`).join('')}
                </div>
              </div>
            ` : ''}

            <div class="pt-1 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1">
                <span class="text-[10px] font-bold text-slate-600 mr-1">স্মৃতি রেটিং (SM-2):</span>
                <button type="button" onclick="rateGeniusConfidence('again')" class="px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-[10px] font-extrabold cursor-pointer">আবার</button>
                <button type="button" onclick="rateGeniusConfidence('hard')" class="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[10px] font-extrabold cursor-pointer">কঠিন</button>
                <button type="button" onclick="rateGeniusConfidence('good')" class="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[10px] font-extrabold cursor-pointer">ভালো</button>
                <button type="button" onclick="rateGeniusConfidence('easy')" class="px-2 py-1 rounded-lg bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-[10px] font-extrabold cursor-pointer">সহজ</button>
              </div>
              <button type="button" onclick="nextGeniusQ()" class="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer">
                ${session.idx + 1 < session.items.length ? 'পরবর্তী প্রশ্ন →' : 'ফলাফল দেখুন ✓'}
              </button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  window.answerGeniusQ = function (optIdx) {
    if (!session || session.answered) return;
    const item = session.items[session.idx];
    const q = item.q;
    const elapsed = Math.max(1, Math.round((Date.now() - session.qStartMs) / 1000));
    const isCorrect = optIdx === q.a;
    session.answered = true;
    session.selectedOpt = optIdx;
    if (isCorrect) session.correctCount += 1;
    else session.wrongCount += 1;
    recordResult(q, isCorrect, elapsed);
    renderGeniusQuestion();
  };

  window.tagGeniusAutopsy = function (tagId) {
    if (!session || session.autopsyTagged) return;
    gt.autopsy[tagId] = (gt.autopsy[tagId] || 0) + 1;
    session.autopsyTagged = true;
    saveGT();
    if (typeof v13Toast === 'function') v13Toast('🔬 ভুলের কারণ লগ করা হয়েছে', 'ok');
    renderGeniusQuestion();
  };

  window.rateGeniusConfidence = function (quality) {
    if (!session) return;
    const item = session.items[session.idx];
    rateSrsConfidence(item.q, quality);
    if (typeof v13Toast === 'function') v13Toast('🔁 SM-2 রিভিউ শিডিউল আপডেট হয়েছে', 'ok');
    nextGeniusQ();
  };

  window.nextGeniusQ = function () {
    if (!session) return;
    session.idx += 1;
    session.answered = false;
    session.selectedOpt = -1;
    session.autopsyTagged = false;
    session.rated = false;
    session.qStartMs = Date.now();
    renderGeniusQuestion();
  };

  /* ---------- Passive Sync with Main Practice / Mock & Full Backup ---------- */
  function hookMainApp() {
    if (typeof window.selectOption === 'function' && !window.selectOption._v14Wrapped) {
      const orig = window.selectOption;
      const wrapped = function (optIdx) {
        let q = null;
        try {
          if (typeof getCurrentList === 'function' && typeof getCurrentIdx === 'function') {
            const list = getCurrentList();
            const idx = getCurrentIdx();
            if (Array.isArray(list) && list[idx]) q = list[idx];
          }
        } catch (_) {}
        const res = orig.apply(this, arguments);
        if (q && typeof optIdx === 'number') {
          recordResult(q, optIdx === q.a, 15);
        }
        return res;
      };
      wrapped._v14Wrapped = true;
      window.selectOption = wrapped;
    }

    if (typeof window.buildFullSyncPayload === 'function' && !window.buildFullSyncPayload._v14Wrapped) {
      const orig = window.buildFullSyncPayload;
      const wrapped = function () {
        const p = orig.apply(this, arguments) || {};
        try { p.v14Genius = JSON.parse(localStorage.getItem(GT_KEY) || 'null'); } catch (_) {}
        return p;
      };
      wrapped._v14Wrapped = true;
      window.buildFullSyncPayload = wrapped;
    }

    if (typeof window.applyFullSyncPayload === 'function' && !window.applyFullSyncPayload._v14Wrapped) {
      const orig = window.applyFullSyncPayload;
      const wrapped = function (data) {
        const ok = orig.apply(this, arguments);
        try {
          if (data && data.v14Genius && typeof data.v14Genius === 'object') {
            localStorage.setItem(GT_KEY, JSON.stringify(data.v14Genius));
            gt = loadGT();
            renderHomeGeniusCard();
          }
        } catch (_) {}
        return ok;
      };
      wrapped._v14Wrapped = true;
      window.applyFullSyncPayload = wrapped;
    }

    if (typeof CMD_ITEMS !== 'undefined' && Array.isArray(CMD_ITEMS)) {
      const cmds = [
        { icon: '🧠', title: 'Genius Exam Trainer — রেডার ও কাটঅফ প্রেডিক্টর', cat: 'v14 GENIUS', fn: () => openGeniusTrainer('dashboard') },
        { icon: '🚀', title: 'আজকের জিনিয়াস মিশন (১৫ প্রশ্ন অ্যাডাপ্টিভ)', cat: 'v14 GENIUS', fn: () => openGeniusTrainer('mission') },
        { icon: '🔁', title: 'SM-2 স্পেসড রিপিটিশন রিভিউ', cat: 'v14 GENIUS', fn: () => openGeniusTrainer('srs') }
      ];
      cmds.forEach((c) => {
        if (!CMD_ITEMS.some((x) => x.title === c.title)) CMD_ITEMS.unshift(c);
      });
    }

    // Add quick Genius button into nav-drawer footer if available
    const tools = document.getElementById('v13-drawer-tools');
    if (tools && !document.getElementById('v14-drawer-genius-btn')) {
      const b = document.createElement('button');
      b.id = 'v14-drawer-genius-btn';
      b.type = 'button';
      b.className = 'v13-pill-btn !py-1 !px-2 !text-[10px] !bg-cyan-400 !text-slate-950';
      b.title = 'Genius Exam Trainer';
      b.textContent = '🧠';
      b.onclick = () => {
        if (typeof closeNavDrawer === 'function') closeNavDrawer();
        openGeniusTrainer('dashboard');
      };
      tools.insertBefore(b, tools.firstChild);
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const m = document.getElementById('v14-genius-modal');
      if (m && !m.classList.contains('hidden')) closeGeniusTrainer();
    }
  });

  function initV14() {
    renderHomeGeniusCard();
    hookMainApp();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(initV14, 40));
  } else {
    setTimeout(initV14, 40);
  }
})();
