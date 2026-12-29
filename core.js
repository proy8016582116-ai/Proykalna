/* ============================================================================
 * WBSLST Education Pro — Enterprise Core Utilities (v23)
 * Modular Vanilla JS utility layer:
 *   - Strict HTML escaping & prototype-pollution-safe JSON validation
 *   - Safe localStorage / sessionStorage helpers with quota recovery
 *   - Sliding-window RateLimiter
 *   - Centralized Error Boundary & accessible toast feedback
 *   - Low-end Android performance & reduced-motion adaptation
 * ============================================================================ */
(function (global) {
  'use strict';

  const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB hard cap
  const MAX_RECURSION_DEPTH = 10;
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  /* ---------- 1. HTML Escaping & Input Sanitization ---------- */
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeText(input, maxLen) {
    if (typeof input !== 'string') return '';
    let out = input
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta|base|form|svg|math)[^>]*>/gi, '')
      .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(?:java|vb)script\s*:/gi, '')
      .trim();
    if (typeof maxLen === 'number' && maxLen > 0 && out.length > maxLen) {
      out = out.slice(0, maxLen);
    }
    return out;
  }

  function hasDangerousKeys(obj, depth) {
    const d = depth || 0;
    if (!obj || typeof obj !== 'object' || d > MAX_RECURSION_DEPTH) return false;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        if (hasDangerousKeys(obj[i], d + 1)) return true;
      }
      return false;
    }
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (DANGEROUS_KEYS.has(k)) return true;
      if (hasDangerousKeys(obj[k], d + 1)) return true;
    }
    return false;
  }

  function safeJsonParse(rawText, maxBytes) {
    const limit = maxBytes || MAX_IMPORT_BYTES;
    if (typeof rawText !== 'string') {
      return { ok: false, reason: 'অবৈধ ইনপুট ডেটা।' };
    }
    if (rawText.length > limit) {
      return { ok: false, reason: 'ফাইলের সাইজ সীমার বাইরে (সর্বোচ্চ 5MB)।' };
    }
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      return { ok: false, reason: 'অবৈধ JSON ফরম্যাট।' };
    }
    if (parsed && typeof parsed === 'object' && hasDangerousKeys(parsed, 0)) {
      return { ok: false, reason: 'অনিরাপদ কী (Prototype Pollution) পাওয়া গেছে—অপারেশন বাতিল করা হলো।' };
    }
    return { ok: true, data: parsed };
  }

  /* ---------- 2. Constant-Time String Comparison ---------- */
  function timingSafeEqual(a, b) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    const len = Math.max(s1.length, s2.length);
    let diff = s1.length ^ s2.length;
    for (let i = 0; i < len; i++) {
      diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
    }
    return diff === 0;
  }

  /* ---------- 3. Safe Storage Layer ---------- */
  const safeStorage = {
    getRaw: function (key, useSession) {
      try {
        const store = useSession ? global.sessionStorage : global.localStorage;
        return store ? store.getItem(key) : null;
      } catch (e) {
        return null;
      }
    },
    setRaw: function (key, value, useSession) {
      try {
        const store = useSession ? global.sessionStorage : global.localStorage;
        if (!store) return false;
        store.setItem(key, String(value));
        return true;
      } catch (e) {
        if (e && (e.name === 'QuotaExceededError' || e.code === 22)) {
          notify('⚠️ স্টোরেজ পূর্ণ! পুরনো অস্থায়ী লগ পরিষ্কার করে আবার চেষ্টা করা হচ্ছে।', 'warn');
          try {
            if (!useSession && global.localStorage) {
              global.localStorage.removeItem('wbslst_v22_sec_log');
              global.localStorage.setItem(key, String(value));
              return true;
            }
          } catch (_) {}
        }
        return false;
      }
    },
    getJson: function (key, fallback, useSession) {
      const raw = this.getRaw(key, useSession);
      if (raw == null) return fallback;
      const res = safeJsonParse(raw, MAX_IMPORT_BYTES);
      return res.ok ? res.data : fallback;
    },
    setJson: function (key, value, useSession) {
      try {
        return this.setRaw(key, JSON.stringify(value), useSession);
      } catch (e) {
        return false;
      }
    },
    remove: function (key, useSession) {
      try {
        const store = useSession ? global.sessionStorage : global.localStorage;
        if (store) store.removeItem(key);
        return true;
      } catch (e) {
        return false;
      }
    }
  };

  /* ---------- 4. Sliding-Window Rate Limiter ---------- */
  function createRateLimiter(maxCalls, windowMs) {
    const timestamps = [];
    return {
      check: function () {
        const now = Date.now();
        while (timestamps.length && (now - timestamps[0]) >= windowMs) {
          timestamps.shift();
        }
        if (timestamps.length >= maxCalls) {
          const retrySec = Math.max(1, Math.ceil((windowMs - (now - timestamps[0])) / 1000));
          return { allowed: false, retrySec: retrySec };
        }
        timestamps.push(now);
        return { allowed: true, retrySec: 0 };
      },
      reset: function () {
        timestamps.length = 0;
      }
    };
  }

  /* ---------- 5. Accessible Operation Feedback Toast ---------- */
  let toastTimer = null;
  function notify(message, level) {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      let el = document.getElementById('ent-toast-banner');
      if (!el) {
        el = document.createElement('div');
        el.id = 'ent-toast-banner';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.className = 'ent-toast';
        document.body.appendChild(el);
      }
      const lvl = level === 'error' ? 'ent-toast-error' : (level === 'warn' ? 'ent-toast-warn' : 'ent-toast-ok');
      el.className = 'ent-toast ent-toast-visible ' + lvl;
      el.textContent = sanitizeText(String(message || ''), 180);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        if (el) el.classList.remove('ent-toast-visible');
      }, 3600);
    } catch (e) {}
  }

  /* ---------- 6. Performance Utilities & Low-End Android Detection ---------- */
  function debounce(fn, delay) {
    let timer = null;
    return function () {
      const ctx = this;
      const args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, delay);
    };
  }

  function detectLowEndDevice() {
    try {
      const mem = navigator.deviceMemory || 0;
      const cores = navigator.hardwareConcurrency || 0;
      const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isLowEnd = (mem > 0 && mem <= 2) || (cores > 0 && cores <= 2) || !!reducedMotion;
      if (isLowEnd && document.documentElement) {
        document.documentElement.classList.add('ent-low-power');
      }
      return isLowEnd;
    } catch (e) {
      return false;
    }
  }

  /* ---------- 7. Centralized Safe Execution Wrapper ---------- */
  function safeRun(label, fn, fallbackVal) {
    try {
      return fn();
    } catch (err) {
      if (typeof global.v22LogEvent === 'function') {
        global.v22LogEvent('SAFE_RUN_ERR', label + ': ' + (err && err.message ? err.message : String(err)));
      }
      return fallbackVal;
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', detectLowEndDevice);
    } else {
      detectLowEndDevice();
    }
  }

  global.WBSLSTCore = Object.freeze({
    version: '23.0.0-enterprise',
    MAX_IMPORT_BYTES: MAX_IMPORT_BYTES,
    escapeHtml: escapeHtml,
    sanitizeText: sanitizeText,
    hasDangerousKeys: hasDangerousKeys,
    safeJsonParse: safeJsonParse,
    timingSafeEqual: timingSafeEqual,
    safeStorage: safeStorage,
    createRateLimiter: createRateLimiter,
    notify: notify,
    debounce: debounce,
    detectLowEndDevice: detectLowEndDevice,
    safeRun: safeRun
  });
})(typeof window !== 'undefined' ? window : globalThis);
