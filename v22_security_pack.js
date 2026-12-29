/* ==================== WBSLST Education Pro v22 — FRONTEND SECURITY PACK ====================
 * Features:
 * - #6 Input Validation & XSS / Prototype-Pollution Sanitization
 * - #7 HTTPS Enforcement Check + CSP/Referrer Meta Hardening (in index.html)
 * - #9 SHA-256 Checksum Signed Backup & Recovery + Auto-Snapshot Protection
 * - #10 Global Safe Error Handling & Local Security Audit Log
 * - #4, #5, #8 Optional Local App-Lock (Salted SHA-256 Hash, 5-Attempt Rate Limit, 30-Min Session Timeout)
 * ============================================================================================ */
(function () {
  'use strict';

  const LOG_KEY = 'wbslst_v22_sec_log';
  const LOCK_KEY = 'wbslst_v22_lock_cfg';
  const SNAP_KEY = 'wbslst_v22_auto_snapshot';
  const SESSION_KEY = 'wbslst_v22_unlocked_at';
  const MAX_LOG = 50;
  const MAX_FAILS = 5;
  const COOLDOWN_MS = 60 * 1000;
  const SESSION_TTL_MS = 30 * 60 * 1000;
  const BACKUP_KEYS = [
    'wbslst_prosenjit_quiz_v2',
    'wbslst_v13_prefs_v1',
    'wbslst_v13_prefs',
    'wbslst_v20_theme',
    'si_schools_read_progress_v1',
    'wbslst_nasa_pro_v1',
    'wbslst_personal_notes_v1',
    'wbslst_extra_pro_v1',
    'wbslst_pr_studio_prefs_v1',
    'wbslst_genius_trainer_v14',
    'wbpsc_si_25_mixed_v2',
    'wbslst_ebook_pro_progress_v1'
  ];

  /* ---------- #10 Safe Security Audit Logger ---------- */
  function readLog() {
    try {
      const raw = localStorage.getItem(LOG_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function logEvent(type, detail) {
    try {
      const arr = readLog();
      arr.unshift({
        ts: new Date().toISOString().slice(0, 19).replace('T', ' '),
        type: String(type || 'INFO').slice(0, 40),
        detail: sanitizeText(String(detail || '')).slice(0, 140)
      });
      if (arr.length > MAX_LOG) arr.length = MAX_LOG;
      localStorage.setItem(LOG_KEY, JSON.stringify(arr));
    } catch (e) {}
  }
  window.v22LogEvent = logEvent;
  window.v22GetSecurityLog = readLog;

  /* ---------- #6 Input Validation & XSS Sanitization ---------- */
  function sanitizeText(input) {
    if (typeof input !== 'string') return '';
    return input
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta|base|form)[^>]*>/gi, '')
      .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript\s*:/gi, '')
      .trim();
  }
  window.v22SanitizeText = sanitizeText;

  function hasDangerousKeys(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 8) return false;
    if (Array.isArray(obj)) return obj.some((x) => hasDangerousKeys(x, depth + 1));
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
      if (hasDangerousKeys(obj[k], depth + 1)) return true;
    }
    return false;
  }

  function sanitizeDeepObject(obj, depth) {
    if (depth > 8) return null;
    if (typeof obj === 'string') return sanitizeText(obj);
    if (typeof obj === 'number' || typeof obj === 'boolean' || obj === null) return obj;
    if (Array.isArray(obj)) return obj.map((x) => sanitizeDeepObject(x, depth + 1));
    if (typeof obj === 'object') {
      const out = {};
      Object.keys(obj).forEach((k) => {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        out[k] = sanitizeDeepObject(obj[k], depth + 1);
      });
      return out;
    }
    return null;
  }
  window.v22ValidateBackupPayload = function (rawText) {
    if (typeof rawText !== 'string' || rawText.length > 5 * 1024 * 1024) {
      return { ok: false, reason: 'ফাইলের সাইজ সীমার বাইরে (সর্বোচ্চ 5MB)।' };
    }
    let parsed;
    try { parsed = JSON.parse(rawText); } catch (e) {
      return { ok: false, reason: 'অবৈধ JSON ফরম্যাট।' };
    }
    if (!parsed || typeof parsed !== 'object' || hasDangerousKeys(parsed, 0)) {
      logEvent('BLOCKED_UNSAFE_IMPORT', 'Prototype pollution or malformed object blocked');
      return { ok: false, reason: 'অনিরাপদ কী (Prototype Pollution) পাওয়া গেছে—ইম্পোর্ট বাতিল করা হলো।' };
    }
    return { ok: true, data: parsed };
  };

  /* ---------- #5 Crypto SHA-256 (Web Crypto + Pure-JS Fallback) ---------- */
  function fallbackHashHex(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hex = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
    return 'fb_' + hex;
  }

  async function sha256Hex(str) {
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    return fallbackHashHex(str);
  }
  window.v22Sha256Hex = sha256Hex;

  function randomSaltHex() {
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const arr = new Uint8Array(16);
        crypto.getRandomValues(arr);
        return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    return 's_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  /* ---------- #9 Signed Checksum Backup & Auto-Snapshot Recovery ---------- */
  function collectBackupPayload() {
    const payload = {};
    BACKUP_KEYS.forEach((k) => {
      try {
        const val = localStorage.getItem(k);
        if (val !== null) {
          payload[k] = (k === 'wbslst_pr_studio_prefs_v1' && window.WBSLSTSecurity)
            ? window.WBSLSTSecurity.scrubSensitiveFromPrPrefs(val)
            : val;
        }
      } catch (e) {}
    });
    return payload;
  }

  async function createSignedBackupObject() {
    const payload = collectBackupPayload();
    const canonical = JSON.stringify(payload);
    const checksum = await sha256Hex('wbslst_v22|' + canonical);
    return {
      schema: 'wbslst_signed_backup_v22',
      createdAt: new Date().toISOString(),
      checksum: checksum,
      payload: payload
    };
  }
  window.v22CreateSignedBackupObject = createSignedBackupObject;

  window.v22DownloadSignedBackup = async function () {
    try {
      const obj = await createSignedBackupObject();
      const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'WBSLST_Pro_Secure_Backup_' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
      logEvent('BACKUP_CREATED', 'Signed SHA-256 backup downloaded');
      if (typeof renderSettingsView === 'function') renderSettingsView();
    } catch (e) {
      logEvent('BACKUP_ERROR', e.message || 'Download failed');
    }
  };

  async function verifyAndRestoreSignedBackup(rawText) {
    const check = window.v22ValidateBackupPayload(rawText);
    if (!check.ok) return check;
    const obj = check.data;
    if (obj.schema !== 'wbslst_signed_backup_v22' || !obj.payload || typeof obj.checksum !== 'string') {
      logEvent('BLOCKED_UNSAFE_IMPORT', 'Invalid backup schema');
      return { ok: false, reason: 'এটি ভেরিফায়েড v22 সিকিউর ব্যাকআপ ফাইল নয়।' };
    }
    const expected = await sha256Hex('wbslst_v22|' + JSON.stringify(obj.payload));
    if (expected !== obj.checksum) {
      logEvent('TAMPER_DETECTED', 'Backup checksum mismatch');
      return { ok: false, reason: 'চেকসাম মেলেনি—ফাইলটি পরিবর্তিত বা করাপ্ট হয়েছে!' };
    }
    // Save current state as emergency snapshot before overwriting
    try { localStorage.setItem(SNAP_KEY, JSON.stringify({ ts: new Date().toISOString(), payload: collectBackupPayload() })); } catch (e) {}
    let restored = 0;
    BACKUP_KEYS.forEach((k) => {
      if (typeof obj.payload[k] === 'string') {
        try {
          localStorage.setItem(k, obj.payload[k]);
          restored++;
        } catch (e) {}
      }
    });
    logEvent('BACKUP_RESTORED', 'Verified checksum OK (' + restored + ' stores restored)');
    return { ok: true, restored: restored };
  }
  window.v22VerifyAndRestoreBackup = verifyAndRestoreSignedBackup;

  window.v22HandleBackupFile = function (inputEl) {
    if (!inputEl || !inputEl.files || !inputEl.files[0]) return;
    const file = inputEl.files[0];
    const reader = new FileReader();
    reader.onload = async function () {
      const res = await verifyAndRestoreSignedBackup(String(reader.result || ''));
      const msgEl = document.getElementById('v22-sec-status');
      if (res.ok) {
        if (msgEl) msgEl.textContent = '✅ চেকসাম যাচাই সফল! ব্যাকআপ রিস্টোর হয়েছে—পেজ রিলোড হচ্ছে...';
        setTimeout(() => { try { location.reload(); } catch (e) {} }, 800);
      } else {
        if (msgEl) msgEl.textContent = '⛔ ' + res.reason;
      }
    };
    reader.readAsText(file);
  };

  function saveAutoSnapshot() {
    try {
      const p = collectBackupPayload();
      if (Object.keys(p).length > 0) {
        localStorage.setItem(SNAP_KEY, JSON.stringify({ ts: new Date().toISOString(), payload: p }));
      }
    } catch (e) {}
  }

  window.v22RestoreAutoSnapshot = function () {
    try {
      const raw = localStorage.getItem(SNAP_KEY);
      if (!raw) return false;
      const snap = JSON.parse(raw);
      if (!snap || !snap.payload) return false;
      BACKUP_KEYS.forEach((k) => {
        if (typeof snap.payload[k] === 'string') localStorage.setItem(k, snap.payload[k]);
      });
      logEvent('SNAPSHOT_RECOVERED', 'Restored auto-snapshot from ' + (snap.ts || 'local'));
      return true;
    } catch (e) { return false; }
  };

  /* ---------- #4, #5, #8 Optional Local App-Lock (Salted SHA-256 + Rate Limit + Session) ---------- */
  function readLockCfg() {
    try {
      const raw = localStorage.getItem(LOCK_KEY);
      return raw ? JSON.parse(raw) : { enabled: false, salt: '', hash: '', fails: 0, lockedUntil: 0 };
    } catch (e) { return { enabled: false, salt: '', hash: '', fails: 0, lockedUntil: 0 }; }
  }
  function saveLockCfg(cfg) {
    try { localStorage.setItem(LOCK_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  window.v22EnablePinLock = async function (pin) {
    const clean = String(pin || '').trim();
    if (!/^\d{4,8}$/.test(clean)) {
      return { ok: false, reason: '৪ থেকে ৮ সংখ্যার পিন দিন (শুধু ডিজিট)।' };
    }
    const salt = randomSaltHex();
    const hash = await sha256Hex(salt + ':' + clean);
    saveLockCfg({ enabled: true, salt: salt, hash: hash, fails: 0, lockedUntil: 0 });
    try { sessionStorage.setItem(SESSION_KEY, String(Date.now())); } catch (e) {}
    logEvent('LOCK_ENABLED', 'Salted SHA-256 App PIN lock enabled');
    return { ok: true };
  };

  window.v22DisablePinLock = function () {
    saveLockCfg({ enabled: false, salt: '', hash: '', fails: 0, lockedUntil: 0 });
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
    logEvent('LOCK_DISABLED', 'App PIN lock disabled');
    const ov = document.getElementById('v22-lock-overlay');
    if (ov) ov.remove();
  };

  window.v22LockNow = function () {
    const cfg = readLockCfg();
    if (!cfg.enabled) return;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
    logEvent('SESSION_LOCKED', 'User manually locked session');
    showLockOverlay();
  };

  window.v22VerifyPinAttempt = async function (pin) {
    const cfg = readLockCfg();
    if (!cfg.enabled) return { ok: true };
    const now = Date.now();
    if (cfg.lockedUntil && now < cfg.lockedUntil) {
      const sec = Math.ceil((cfg.lockedUntil - now) / 1000);
      return { ok: false, rateLimited: true, reason: 'বারবার ভুল পিন! ' + sec + ' সেকেন্ড পরে আবার চেষ্টা করুন।' };
    }
    const hash = await sha256Hex(cfg.salt + ':' + String(pin || '').trim());
    if (hash === cfg.hash) {
      cfg.fails = 0;
      cfg.lockedUntil = 0;
      saveLockCfg(cfg);
      try { sessionStorage.setItem(SESSION_KEY, String(now)); } catch (e) {}
      logEvent('UNLOCK_OK', 'Session unlocked via verified SHA-256 PIN');
      const ov = document.getElementById('v22-lock-overlay');
      if (ov) ov.remove();
      return { ok: true };
    }
    cfg.fails = (cfg.fails || 0) + 1;
    if (cfg.fails >= MAX_FAILS) {
      cfg.lockedUntil = now + COOLDOWN_MS;
      cfg.fails = 0;
      saveLockCfg(cfg);
      logEvent('LOCK_RATE_LIMITED', '5 failed attempts — 60s cooldown triggered');
      return { ok: false, rateLimited: true, reason: '৫ বার ভুল পিন! নিরাপত্তার জন্য ৬০ সেকেন্ড লক করা হলো।' };
    }
    saveLockCfg(cfg);
    logEvent('LOCK_FAILED_ATTEMPT', 'Invalid PIN attempt #' + cfg.fails);
    return { ok: false, rateLimited: false, reason: 'ভুল পিন! বাকি চেষ্টা: ' + (MAX_FAILS - cfg.fails) + ' বার।' };
  };

  function isSessionValid() {
    try {
      const ts = Number(sessionStorage.getItem(SESSION_KEY) || 0);
      return ts > 0 && (Date.now() - ts) < SESSION_TTL_MS;
    } catch (e) { return false; }
  }

  function showLockOverlay() {
    if (document.getElementById('v22-lock-overlay')) return;
    const ov = document.createElement('div');
    ov.id = 'v22-lock-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.96);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
    ov.innerHTML = `
      <div style="width:100%;max-width:340px;background:#ffffff;color:#0f172a;border-radius:20px;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,0.45);text-align:center;">
        <div style="font-size:28px;margin-bottom:6px;">🔐</div>
        <div style="font-size:16px;font-weight:900;">WBSLST Education Pro লক করা আছে</div>
        <div style="font-size:12px;color:#475569;margin:4px 0 14px;">চালিয়ে যেতে আপনার ৪–৮ সংখ্যার পিন দিন</div>
        <input id="v22-pin-input" type="password" inputmode="numeric" maxlength="8" placeholder="••••" style="width:100%;padding:10px 12px;border:2px solid #cbd5e1;border-radius:12px;font-size:18px;font-weight:800;text-align:center;letter-spacing:6px;outline:none;" />
        <div id="v22-pin-err" style="font-size:11.5px;color:#dc2626;font-weight:700;min-height:18px;margin-top:8px;"></div>
        <button id="v22-pin-submit" type="button" style="width:100%;margin-top:8px;padding:10px;border:none;border-radius:12px;background:#4f46e5;color:#fff;font-size:13px;font-weight:800;cursor:pointer;">আনলক করুন</button>
      </div>`;
    document.body.appendChild(ov);
    const inp = document.getElementById('v22-pin-input');
    const err = document.getElementById('v22-pin-err');
    const btn = document.getElementById('v22-pin-submit');
    async function submitPin() {
      const res = await window.v22VerifyPinAttempt(inp ? inp.value : '');
      if (!res.ok && err) err.textContent = res.reason;
    }
    if (btn) btn.addEventListener('click', submitPin);
    if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitPin(); });
  }

  /* ---------- Settings Panel UI (Inside ⚙️ Settings ONLY — Zero Dashboard Clutter) ---------- */
  window.v22PromptEnablePin = async function () {
    const inp = document.getElementById('v22-new-pin');
    const msgEl = document.getElementById('v22-sec-status');
    const res = await window.v22EnablePinLock(inp ? inp.value : '');
    if (res.ok) {
      if (msgEl) msgEl.textContent = '✅ SHA-256 পিন লক চালু হয়েছে (৫ বার ভুল চেষ্টায় ৬০ সেকেন্ড লকআউট)।';
      if (typeof renderSettingsView === 'function') renderSettingsView();
    } else if (msgEl) {
      msgEl.textContent = '⚠️ ' + res.reason;
    }
  };

  window.v22ClearSecurityLog = function () {
    try { localStorage.removeItem(LOG_KEY); } catch (e) {}
    if (typeof renderSettingsView === 'function') renderSettingsView();
  };

  function renderSecurityCardHtml() {
    const cfg = readLockCfg();
    const logs = readLog().slice(0, 8);
    const isHttps = (typeof location !== 'undefined' && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'));
    return `
      <div id="v22-security-panel" class="bg-white rounded-2xl border-2 border-emerald-200 p-4 sm:p-5 space-y-4 shadow-sm text-xs sm:text-sm mt-4">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <div class="font-extrabold text-emerald-950 text-sm sm:text-base">🛡️ এন্টারপ্রাইজ সিকিউরিটি ও ভেরিফায়েড ব্যাকআপ (v23)</div>
            <div class="text-xs text-slate-500">XSS ফিল্টার • CSP হেডার • SHA-256 চেকসাম ব্যাকআপ • পিন লক ও অডিট লগ</div>
          </div>
          <span class="text-[11px] font-extrabold px-2.5 py-1 rounded-full ${isHttps ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${isHttps ? '🔒 HTTPS সুরক্ষিত' : '⚠️ লোকাল মোড'}</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="font-extrabold text-slate-900">💾 ভেরিফায়েড SHA-256 ব্যাকআপ ও রিকভারি</div>
            <div class="text-[11px] text-slate-600">চেকসাম যাচাই ছাড়া কোনো পরিবর্তিত বা করাপ্ট ফাইল রিস্টোর হবে না।</div>
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" onclick="v22DownloadSignedBackup()" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer">⬇️ সিকিউর ব্যাকআপ</button>
              <label class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold cursor-pointer">⬆️ রিস্টোর <input type="file" accept=".json" onchange="v22HandleBackupFile(this)" class="hidden" /></label>
              <button type="button" onclick="if(v22RestoreAutoSnapshot()) location.reload();" class="px-2.5 py-1.5 rounded-xl bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">♻️ অটো-স্ন্যাপশট</button>
            </div>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="font-extrabold text-slate-900">🔐 ঐচ্ছিক অ্যাপ পিন লক (Rate-Limited)</div>
            <div class="text-[11px] text-slate-600">Salted SHA-256 হ্যাশ • ৫ বার ভুল করলে ৬০ সেকেন্ড লক • ৩০ মিনিট সেশন।</div>
            ${cfg.enabled
              ? `<div class="flex flex-wrap gap-1.5 pt-1">
                  <button type="button" onclick="v22LockNow()" class="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold cursor-pointer">🔒 এখনই লক করুন</button>
                  <button type="button" onclick="(async()=>{const p=prompt('পিন লক বন্ধ করতে বর্তমান পিন দিন:');if(p===null)return;const r=await v22VerifyPinAttempt(p);if(r.ok){v22DisablePinLock();renderSettingsView();}else{const s=document.getElementById('v22-sec-status');if(s)s.textContent='⛔ '+r.reason;}})()" class="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold cursor-pointer">🔓 পিন লক বন্ধ করুন</button>
                </div>`
              : `<div class="flex items-center gap-1.5 pt-1">
                  <input id="v22-new-pin" type="password" inputmode="numeric" maxlength="8" placeholder="৪–৮ ডিজিট পিন" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold" />
                  <button type="button" onclick="v22PromptEnablePin()" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap">চালু করুন</button>
                </div>`
            }
          </div>
        </div>

        <div id="v22-sec-status" class="text-xs font-bold text-indigo-700 min-h-[16px]"></div>

        <details class="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <summary class="cursor-pointer font-extrabold text-xs text-slate-800">📋 সিকিউরিটি অডিট লগ (${logs.length}টি সাম্প্রতিক ইভেন্ট)</summary>
          <div class="mt-2 space-y-1 max-h-40 overflow-y-auto text-[11px] font-mono">
            ${logs.length ? logs.map((l) => { const esc = (window.WBSLSTCore && window.WBSLSTCore.escapeHtml) || (s => String(s||'').replace(/[&<>"']/g, '')); return `<div class="p-1.5 rounded bg-white border border-slate-100"><span class="text-slate-400">${esc(l.ts)}</span> <strong class="text-indigo-700">[${esc(l.type)}]</strong> ${esc(l.detail)}</div>`; }).join('') : '<div class="text-slate-500">কোনো লগ নেই।</div>'}
          </div>
          <button type="button" onclick="v22ClearSecurityLog()" class="mt-2 px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer">লগ পরিষ্কার করুন</button>
        </details>
      </div>`;
  }

  function wireSecurityHooks() {
    /* #10 Global Safe Error Handling */
    if (!window.__v22ErrHooked) {
      window.__v22ErrHooked = true;
      window.addEventListener('error', function (e) {
        logEvent('RUNTIME_ERROR_CAUGHT', (e && e.message) ? e.message : 'Script error');
      });
      window.addEventListener('unhandledrejection', function (e) {
        const msg = (e && e.reason && e.reason.message) ? e.reason.message : String(e && e.reason || 'Promise rejection');
        logEvent('PROMISE_ERROR_CAUGHT', msg);
      });
    }

    /* #7 Enforce HTTPS on non-local production hosts */
    try {
      if (typeof location !== 'undefined' && location.protocol === 'http:' &&
          location.hostname && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        location.replace('https://' + location.host + location.pathname + location.search + location.hash);
      }
    } catch (e) {}

    /* Wrap renderSettingsView to inject v22 Security panel cleanly */
    if (typeof window.renderSettingsView === 'function' && !window.renderSettingsView._v22Wrapped) {
      const origSettings = window.renderSettingsView;
      const wrapped = function () {
        const res = origSettings.apply(this, arguments);
        const box = document.getElementById('settings-content');
        if (box && !document.getElementById('v22-security-panel')) {
          box.insertAdjacentHTML('beforeend', renderSecurityCardHtml());
        }
        return res;
      };
      wrapped._v22Wrapped = true;
      window.renderSettingsView = wrapped;
    }

    /* Auto-snapshot on boot & check optional PIN lock */
    saveAutoSnapshot();
    const cfg = readLockCfg();
    if (cfg.enabled && !isSessionValid()) {
      showLockOverlay();
    }
    logEvent('BOOT_OK', 'v22 Frontend Security Pack active');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireSecurityHooks);
  } else {
    wireSecurityHooks();
  }
})();
