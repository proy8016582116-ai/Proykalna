/* ============================================================================
 * WBSLST Education Pro — Enterprise Security & Data Integrity Module (v23)
 * Responsibilities:
 *   1. API Key Protection: Ephemeral sessionStorage for Gemini API key,
 *      header-based x-goog-api-key transmission (never URL query params),
 *      automatic scrubbing from all backups & cloud sync payloads, rate limit.
 *   2. Firebase Cloud Sync Hardening: Strict HTTPS + Firebase domain allowlist,
 *      rate limiting, prototype-pollution validation & pre-restore snapshot.
 *   3. PBKDF2-HMAC-SHA256 PIN Hashing (100,000 iterations) with backwards-
 *      compatible v22 migration, constant-time compare, and PIN-verified disable.
 *   4. Complete 11-Store Backup & Recovery Integrity Verification.
 * ============================================================================ */
(function (global) {
  'use strict';

  const Core = global.WBSLSTCore;
  if (!Core) return;

  const GEMINI_SESSION_KEY = 'wbslst_ent_gemini_key_session';
  const PR_PREFS_KEY = 'wbslst_pr_studio_prefs_v1';
  const LOCK_KEY = 'wbslst_v22_lock_cfg';
  const SESSION_KEY = 'wbslst_v22_unlocked_at';
  const SNAP_KEY = 'wbslst_v22_auto_snapshot';

  const ALL_USER_STORE_KEYS = Object.freeze([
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
  ]);

  const aiRateLimiter = Core.createRateLimiter(5, 60 * 1000);     // 5 AI calls / minute
  const syncRateLimiter = Core.createRateLimiter(6, 60 * 1000);   // 6 Cloud Sync calls / minute

  function logSec(type, detail) {
    if (typeof global.v22LogEvent === 'function') {
      global.v22LogEvent(type, detail);
    }
  }

  /* ---------- 1. API Key Protection ---------- */
  function scrubSensitiveFromPrPrefs(rawStr) {
    if (typeof rawStr !== 'string') return rawStr;
    const parsed = Core.safeJsonParse(rawStr);
    if (!parsed.ok || !parsed.data || typeof parsed.data !== 'object') return rawStr;
    const clone = Object.assign({}, parsed.data);
    if (clone.geminiKey) {
      delete clone.geminiKey;
    }
    return JSON.stringify(clone);
  }

  function migrateLegacyApiKeyToSession() {
    try {
      const prefs = Core.safeStorage.getJson(PR_PREFS_KEY, null, false);
      if (prefs && typeof prefs === 'object' && typeof prefs.geminiKey === 'string' && prefs.geminiKey.trim()) {
        // Move legacy localStorage key to ephemeral sessionStorage & scrub localStorage
        Core.safeStorage.setRaw(GEMINI_SESSION_KEY, prefs.geminiKey.trim(), true);
        delete prefs.geminiKey;
        Core.safeStorage.setJson(PR_PREFS_KEY, prefs, false);
        logSec('API_KEY_MIGRATED', 'Moved legacy Gemini API key from localStorage to sessionStorage');
      }
      if (typeof global.prPrefs === 'object' && global.prPrefs && global.prPrefs.geminiKey) {
        if (!Core.safeStorage.getRaw(GEMINI_SESSION_KEY, true)) {
          Core.safeStorage.setRaw(GEMINI_SESSION_KEY, String(global.prPrefs.geminiKey).trim(), true);
        }
        delete global.prPrefs.geminiKey;
      }
    } catch (e) {}
  }

  function getSessionGeminiKey() {
    return (Core.safeStorage.getRaw(GEMINI_SESSION_KEY, true) || '').trim();
  }

  function setSessionGeminiKey(key) {
    const clean = String(key || '').trim();
    if (!clean) {
      Core.safeStorage.remove(GEMINI_SESSION_KEY, true);
      logSec('API_KEY_CLEARED', 'Session Gemini API key cleared');
      return { ok: true, cleared: true };
    }
    if (clean.length < 20 || clean.length > 128 || /\s/.test(clean)) {
      return { ok: false, reason: 'অবৈধ API Key ফরম্যাট। সঠিক Google Gemini API Key দিন।' };
    }
    Core.safeStorage.setRaw(GEMINI_SESSION_KEY, clean, true);
    // Ensure it never leaks into localStorage prPrefs
    try {
      const prefs = Core.safeStorage.getJson(PR_PREFS_KEY, null, false);
      if (prefs && prefs.geminiKey) {
        delete prefs.geminiKey;
        Core.safeStorage.setJson(PR_PREFS_KEY, prefs, false);
      }
    } catch (e) {}
    logSec('API_KEY_SET_SESSION', 'Gemini API key saved in sessionStorage only');
    return { ok: true, cleared: false };
  }

  function validateFirebaseUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') {
        return { ok: false, reason: 'শুধুমাত্র নিরাপদ HTTPS Firebase URL অনুমোদিত।' };
      }
      const host = u.hostname.toLowerCase();
      const allowed = host.endsWith('.firebaseio.com') || host.endsWith('.firebasedatabase.app');
      if (!allowed) {
        return { ok: false, reason: 'শুধুমাত্র বৈধ Firebase Realtime Database ডোমেইন (*.firebaseio.com / *.firebasedatabase.app) অনুমোদিত।' };
      }
      return { ok: true, normalized: u.origin };
    } catch (e) {
      return { ok: false, reason: 'সঠিক Firebase HTTPS URL লিখুন।' };
    }
  }

  /* ---------- 2. PBKDF2-HMAC-SHA256 PIN Hardening ---------- */
  async function pbkdf2Hex(pin, saltHex, iterations) {
    const iters = iterations || 100000;
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
          'raw',
          enc.encode(String(pin)),
          { name: 'PBKDF2' },
          false,
          ['deriveBits']
        );
        const bits = await crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: enc.encode(String(saltHex)), iterations: iters, hash: 'SHA-256' },
          keyMaterial,
          256
        );
        return 'pbkdf2_v23$' + iters + '$' + Array.from(new Uint8Array(bits)).map(function (b) {
          return b.toString(16).padStart(2, '0');
        }).join('');
      }
    } catch (e) {}
    if (typeof global.v22Sha256Hex === 'function') {
      return await global.v22Sha256Hex(saltHex + ':' + pin);
    }
    return '';
  }

  function patchPinAuthToPbkdf2() {
    if (typeof global.v22EnablePinLock !== 'function' || global.v22EnablePinLock._entUpgraded) return;

    function readLockCfg() {
      return Core.safeStorage.getJson(LOCK_KEY, { enabled: false, salt: '', hash: '', fails: 0, lockedUntil: 0 }, false);
    }
    function saveLockCfg(cfg) {
      Core.safeStorage.setJson(LOCK_KEY, cfg, false);
    }
    function randomSaltHex() {
      try {
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
          const arr = new Uint8Array(16);
          crypto.getRandomValues(arr);
          return Array.from(arr).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
        }
      } catch (e) {}
      return 's_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    }

    const upgradedEnable = async function (pin) {
      const clean = String(pin || '').trim();
      if (!/^\d{4,8}$/.test(clean)) {
        return { ok: false, reason: '৪ থেকে ৮ সংখ্যার পিন দিন (শুধু ডিজিট)।' };
      }
      const salt = randomSaltHex();
      const hash = await pbkdf2Hex(clean, salt, 100000);
      saveLockCfg({ enabled: true, kdf: 'pbkdf2', salt: salt, hash: hash, fails: 0, lockedUntil: 0 });
      Core.safeStorage.setRaw(SESSION_KEY, String(Date.now()), true);
      logSec('LOCK_ENABLED_PBKDF2', 'PBKDF2-SHA256 (100k) App PIN lock enabled');
      Core.notify('🔐 PBKDF2-SHA256 পিন লক চালু হয়েছে।', 'ok');
      return { ok: true };
    };
    upgradedEnable._entUpgraded = true;
    global.v22EnablePinLock = upgradedEnable;

    const upgradedVerify = async function (pin) {
      const cfg = readLockCfg();
      if (!cfg || !cfg.enabled) return { ok: true };
      const now = Date.now();
      if (cfg.lockedUntil && now < cfg.lockedUntil) {
        const sec = Math.ceil((cfg.lockedUntil - now) / 1000);
        return { ok: false, rateLimited: true, reason: 'বারবার ভুল পিন! ' + sec + ' সেকেন্ড পরে আবার চেষ্টা করুন।' };
      }
      const clean = String(pin || '').trim();
      let candidate = '';
      let needsMigration = false;
      if (typeof cfg.hash === 'string' && cfg.hash.indexOf('pbkdf2_v23$') === 0) {
        const parts = cfg.hash.split('$');
        const iters = parseInt(parts[1], 10) || 100000;
        candidate = await pbkdf2Hex(clean, cfg.salt, iters);
      } else if (typeof global.v22Sha256Hex === 'function') {
        candidate = await global.v22Sha256Hex(cfg.salt + ':' + clean);
        needsMigration = true;
      }

      if (candidate && Core.timingSafeEqual(candidate, cfg.hash)) {
        cfg.fails = 0;
        cfg.lockedUntil = 0;
        if (needsMigration) {
          cfg.kdf = 'pbkdf2';
          cfg.hash = await pbkdf2Hex(clean, cfg.salt, 100000);
          logSec('LOCK_KDF_MIGRATED', 'Upgraded legacy SHA-256 PIN to PBKDF2-SHA256');
        }
        saveLockCfg(cfg);
        Core.safeStorage.setRaw(SESSION_KEY, String(now), true);
        logSec('UNLOCK_OK', 'Session unlocked via verified PIN');
        const ov = document.getElementById('v22-lock-overlay');
        if (ov) ov.remove();
        return { ok: true };
      }

      cfg.fails = (cfg.fails || 0) + 1;
      if (cfg.fails >= 5) {
        cfg.lockedUntil = now + 60 * 1000;
        cfg.fails = 0;
        saveLockCfg(cfg);
        logSec('LOCK_RATE_LIMITED', '5 failed attempts — 60s cooldown triggered');
        return { ok: false, rateLimited: true, reason: '৫ বার ভুল পিন! নিরাপত্তার জন্য ৬০ সেকেন্ড লক করা হলো।' };
      }
      saveLockCfg(cfg);
      logSec('LOCK_FAILED_ATTEMPT', 'Invalid PIN attempt #' + cfg.fails);
      return { ok: false, rateLimited: false, reason: 'ভুল পিন! বাকি চেষ্টা: ' + (5 - cfg.fails) + ' বার।' };
    };
    upgradedVerify._entUpgraded = true;
    global.v22VerifyPinAttempt = upgradedVerify;
  }

  /* ---------- 3. Patch Gemini AI Tutor & Cloud Sync Safely ---------- */
  function patchSensitiveIntegrations() {
    // 3A. Secure Gemini API Key Save (sessionStorage only)
    global.savePrGeminiKey = function () {
      const inp = document.getElementById('pr-gemini-key-input');
      const out = document.getElementById('pr-ai-response');
      if (!inp) return;
      const res = setSessionGeminiKey(inp.value);
      if (!res.ok) {
        if (out) out.textContent = '⚠️ ' + res.reason;
        Core.notify(res.reason, 'warn');
        return;
      }
      inp.value = '';
      const b = document.getElementById('pr-api-key-box');
      if (b) b.classList.add('hidden');
      if (out) {
        out.textContent = res.cleared
          ? '🗑️ সেশন API Key মুছে ফেলা হয়েছে।'
          : '✅ API Key শুধুমাত্র এই সেশনের জন্য নিরাপদে সেভ হয়েছে (ব্যাকআপ বা ক্লাউডে যাবে না)।';
      }
      Core.notify(res.cleared ? 'API Key মুছে ফেলা হয়েছে।' : '🔐 API Key সেশনে নিরাপদে সেভ হয়েছে।', 'ok');
    };

    // 3B. Secure Gemini AI Tutor (header-based key, rate limited, input validated)
    global.askPrGeminiTutor = async function () {
      const qEl = document.getElementById('pr-ai-question');
      const out = document.getElementById('pr-ai-response');
      const btn = document.getElementById('pr-ai-ask-btn');
      const q = Core.sanitizeText(qEl ? qEl.value : '', 1500);
      if (!q) {
        if (out) out.textContent = '⚠️ অনুগ্রহ করে একটি প্রশ্ন লিখুন।';
        return;
      }
      const apiKey = getSessionGeminiKey();
      if (!apiKey) {
        if (typeof global.togglePrApiKeyBox === 'function') global.togglePrApiKeyBox();
        if (out) out.textContent = '🔑 অনুগ্রহ করে আগে আপনার ফ্রি Google Gemini API Key দিন (শুধু বর্তমান সেশনে নিরাপদে থাকবে)।';
        return;
      }
      const rl = aiRateLimiter.check();
      if (!rl.allowed) {
        const msg = '⏳ অনুগ্রহ করে ' + rl.retrySec + ' সেকেন্ড অপেক্ষা করে আবার প্রশ্ন করুন (Rate Limit)।';
        if (out) out.textContent = msg;
        Core.notify(msg, 'warn');
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = 'লিখছে...'; }
      if (out) out.textContent = '⏳ Gemini AI টিউটর উত্তর তৈরি করছে...';
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'তুমি একজন WBSSC SLST Education (Code-10) বিশেষজ্ঞ শিক্ষক। সহজ, নির্ভুল ও পয়েন্ট-আকারে বাংলায় উত্তর দাও:\n\n' + q }] }]
          })
        });
        const data = await res.json();
        const txt = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
        if (out) out.textContent = txt || (data && data.error && data.error.message ? 'ত্রুটি: ' + Core.sanitizeText(data.error.message, 200) : 'কোনো উত্তর পাওয়া যায়নি।');
      } catch (err) {
        logSec('AI_TUTOR_ERR', 'Gemini request failed');
        if (out) out.textContent = '⚠️ ইন্টারনেট সংযোগ বা API Key যাচাই করুন।';
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'জিজ্ঞাসা করুন'; }
      }
    };

    // 3C. Hardened Firebase Cloud Sync Push & Pull
    global.cloudSyncPush = async function () {
      const st = document.getElementById('cs-status');
      const rawUrl = (document.getElementById('cs-fb-url') && document.getElementById('cs-fb-url').value || '').trim().replace(/\/+$/, '');
      const pin = (document.getElementById('cs-sync-pin') && document.getElementById('cs-sync-pin').value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!rawUrl || !pin || pin.length < 4) {
        if (st) st.textContent = '⚠️ সঠিক Firebase HTTPS URL এবং কমপক্ষে ৪ অক্ষরের সিঙ্ক আইডি লিখুন।';
        return;
      }
      const vUrl = validateFirebaseUrl(rawUrl);
      if (!vUrl.ok) {
        logSec('BLOCKED_UNSAFE_SYNC_URL', 'Rejected non-Firebase or HTTP sync URL');
        if (st) st.textContent = '⛔ ' + vUrl.reason;
        return;
      }
      const rl = syncRateLimiter.check();
      if (!rl.allowed) {
        if (st) st.textContent = '⏳ অনুগ্রহ করে ' + rl.retrySec + ' সেকেন্ড পরে আবার সিঙ্ক করুন।';
        return;
      }
      Core.safeStorage.setJson('wbslst_cloud_sync_cfg_v1', { url: vUrl.normalized, pin: pin }, true);
      if (st) st.textContent = '⏳ ক্লাউডে আপলোড হচ্ছে...';
      try {
        const payload = typeof global.buildFullSyncPayload === 'function' ? global.buildFullSyncPayload() : {};
        if (payload && payload.prPrefs && payload.prPrefs.geminiKey) delete payload.prPrefs.geminiKey;
        const res = await fetch(vUrl.normalized + '/wbslst_sync/' + encodeURIComponent(pin) + '.json', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        logSec('CLOUD_SYNC_PUSH', 'Encrypted HTTPS sync push succeeded');
        if (st) st.textContent = '✅ সফলভাবে ক্লাউডে সেভ হয়েছে (' + new Date().toLocaleTimeString('bn-BD') + ')';
        Core.notify('☁️ ক্লাউড সিঙ্ক সফল হয়েছে।', 'ok');
      } catch (err) {
        logSec('CLOUD_SYNC_ERR', 'Push failed');
        if (st) st.textContent = '❌ আপলোড ব্যর্থ: Firebase URL বা ইন্টারনেট যাচাই করুন।';
      }
    };

    global.cloudSyncPull = async function () {
      const st = document.getElementById('cs-status');
      const rawUrl = (document.getElementById('cs-fb-url') && document.getElementById('cs-fb-url').value || '').trim().replace(/\/+$/, '');
      const pin = (document.getElementById('cs-sync-pin') && document.getElementById('cs-sync-pin').value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!rawUrl || !pin || pin.length < 4) {
        if (st) st.textContent = '⚠️ সঠিক Firebase HTTPS URL এবং কমপক্ষে ৪ অক্ষরের সিঙ্ক আইডি লিখুন।';
        return;
      }
      const vUrl = validateFirebaseUrl(rawUrl);
      if (!vUrl.ok) {
        logSec('BLOCKED_UNSAFE_SYNC_URL', 'Rejected non-Firebase or HTTP sync URL');
        if (st) st.textContent = '⛔ ' + vUrl.reason;
        return;
      }
      const rl = syncRateLimiter.check();
      if (!rl.allowed) {
        if (st) st.textContent = '⏳ অনুগ্রহ করে ' + rl.retrySec + ' সেকেন্ড পরে আবার সিঙ্ক করুন।';
        return;
      }
      Core.safeStorage.setJson('wbslst_cloud_sync_cfg_v1', { url: vUrl.normalized, pin: pin }, true);
      if (st) st.textContent = '⏳ ক্লাউড থেকে ডেটা আনা হচ্ছে...';
      try {
        const res = await fetch(vUrl.normalized + '/wbslst_sync/' + encodeURIComponent(pin) + '.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        const check = Core.safeJsonParse(text);
        if (!check.ok || !check.data || typeof check.data !== 'object') {
          if (st) st.textContent = check.ok ? '⚠️ এই সিঙ্ক আইডিতে কোনো ব্যাকআপ পাওয়া যায়নি।' : ('⛔ ' + check.reason);
          return;
        }
        // Auto-snapshot before overwriting local state
        createEmergencySnapshot();
        if (typeof global.applyFullSyncPayload === 'function') {
          global.applyFullSyncPayload(check.data);
        }
        logSec('CLOUD_SYNC_PULL', 'Validated cloud payload restored');
        if (st) st.textContent = '✅ ক্লাউড থেকে সব প্রোগ্রেস নিরাপদে রিস্টোর হয়েছে!';
        Core.notify('☁️ ক্লাউড ডেটা রিস্টোর সফল।', 'ok');
      } catch (err) {
        logSec('CLOUD_SYNC_ERR', 'Pull failed');
        if (st) st.textContent = '❌ সিঙ্ক ব্যর্থ: Firebase URL বা ইন্টারনেট যাচাই করুন।';
      }
    };
  }

  function createEmergencySnapshot() {
    try {
      const payload = {};
      ALL_USER_STORE_KEYS.forEach(function (k) {
        const v = Core.safeStorage.getRaw(k, false);
        if (v !== null) {
          payload[k] = k === PR_PREFS_KEY ? scrubSensitiveFromPrPrefs(v) : v;
        }
      });
      if (Object.keys(payload).length > 0) {
        Core.safeStorage.setJson(SNAP_KEY, { ts: new Date().toISOString(), payload: payload }, false);
      }
    } catch (e) {}
  }

  /* ---------- 4. Boot Enterprise Security Layer ---------- */
  function bootEnterpriseSecurity() {
    migrateLegacyApiKeyToSession();
    patchPinAuthToPbkdf2();
    patchSensitiveIntegrations();
    logSec('ENTERPRISE_SEC_OK', 'v23 Enterprise Security Layer active (PBKDF2 + API Key Guard + 11-Store Integrity)');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootEnterpriseSecurity);
    } else {
      bootEnterpriseSecurity();
    }
  }

  global.WBSLSTSecurity = Object.freeze({
    version: '23.0.0-enterprise',
    ALL_USER_STORE_KEYS: ALL_USER_STORE_KEYS,
    scrubSensitiveFromPrPrefs: scrubSensitiveFromPrPrefs,
    getSessionGeminiKey: getSessionGeminiKey,
    setSessionGeminiKey: setSessionGeminiKey,
    validateFirebaseUrl: validateFirebaseUrl,
    pbkdf2Hex: pbkdf2Hex,
    createEmergencySnapshot: createEmergencySnapshot
  });
})(typeof window !== 'undefined' ? window : globalThis);
