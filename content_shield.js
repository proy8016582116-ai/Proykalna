/* ============================================================================
 * WBSLST Education Pro — Content Shield & Runtime Encryption Engine (v24)
 * Features:
 *  1. Zero-eval keyed stream cipher + FNV-1a integrity verification for packs
 *  2. AES-256-GCM (PBKDF2-SHA256, 100k iter) passphrase backup encryption
 *  3. Input-safe copy/cut/contextmenu/drag/shortcut protection
 *  4. Print/PDF dump protection + subtle diagonal ownership watermark
 *  5. Soft origin verification helper for authorized deployment hosts
 * ============================================================================ */
(function (global) {
  'use strict';

  const DEFAULT_KEY_SEED = 'PR-WBSLST-EDU-PRO-v24-SHIELD-2026#CODE10';
  const AES_ITERATIONS = 100000;
  let lastToastAt = 0;

  // ---------- Byte & Base64 helpers (Browser + Node compatible) ----------
  function utf8ToBytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str));
    }
    const encoded = unescape(encodeURIComponent(String(str)));
    const out = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) out[i] = encoded.charCodeAt(i);
    return out;
  }

  function bytesToUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder().decode(bytes);
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(bin));
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      return new Uint8Array(Buffer.from(String(b64), 'base64'));
    }
    const bin = atob(String(b64));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ---------- Fast FNV-1a 32-bit Integrity Checksum ----------
  function fnv1aHex(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  // ---------- Synchronous Keyed Stream Cipher (CSP-safe, zero eval) ----------
  function xorStreamTransform(inputBytes, keySeed) {
    const keyBytes = utf8ToBytes(keySeed || DEFAULT_KEY_SEED);
    const out = new Uint8Array(inputBytes.length);
    let state = 0x9e3779b9;
    for (let i = 0; i < keyBytes.length; i++) {
      state = (Math.imul(state ^ keyBytes[i], 0x45d9f3b) + i) >>> 0;
    }
    for (let i = 0; i < inputBytes.length; i++) {
      state = (Math.imul(state ^ (i & 0xff), 1664525) + 1013904223) >>> 0;
      const kByte = keyBytes[i % keyBytes.length];
      const mask = ((state >>> 16) ^ kByte ^ ((i * 31) & 0xff)) & 0xff;
      out[i] = inputBytes[i] ^ mask;
    }
    return out;
  }

  function encryptPayload(plainText, keySeed) {
    const raw = utf8ToBytes(plainText);
    const checksum = fnv1aHex(raw);
    const cipher = xorStreamTransform(raw, keySeed);
    return 'WBSLST_ENC_V1:' + checksum + ':' + bytesToBase64(cipher);
  }

  function decryptPayload(envelope, keySeed) {
    if (typeof envelope !== 'string' || !envelope.startsWith('WBSLST_ENC_V1:')) {
      throw new Error('Invalid encrypted payload format');
    }
    const parts = envelope.split(':');
    if (parts.length !== 3) throw new Error('Malformed encrypted envelope');
    const expectedHash = parts[1];
    const cipherBytes = base64ToBytes(parts[2]);
    const plainBytes = xorStreamTransform(cipherBytes, keySeed);
    const actualHash = fnv1aHex(plainBytes);
    if (actualHash !== expectedHash) {
      throw new Error('Encrypted payload integrity check failed');
    }
    return bytesToUtf8(plainBytes);
  }

  // ---------- AES-256-GCM Web Crypto Backup Encryption ----------
  function getSubtle() {
    if (global.crypto && global.crypto.subtle) return global.crypto.subtle;
    throw new Error('Web Crypto API unavailable');
  }

  async function deriveAesKey(passphrase, saltBytes) {
    const subtle = getSubtle();
    const baseKey = await subtle.importKey(
      'raw',
      utf8ToBytes(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: AES_ITERATIONS,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptAESGCM(plainText, passphrase) {
    if (!passphrase || String(passphrase).length < 6) {
      throw new Error('পাসফ্রেজ কমপক্ষে ৬ অক্ষরের হতে হবে।');
    }
    const subtle = getSubtle();
    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    global.crypto.getRandomValues(salt);
    global.crypto.getRandomValues(iv);
    const key = await deriveAesKey(passphrase, salt);
    const cipherBuf = await subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      utf8ToBytes(plainText)
    );
    return JSON.stringify({
      format: 'WBSLST_AES256_GCM_V1',
      iterations: AES_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    });
  }

  async function decryptAESGCM(encryptedJson, passphrase) {
    const obj = typeof encryptedJson === 'string' ? JSON.parse(encryptedJson) : encryptedJson;
    if (!obj || obj.format !== 'WBSLST_AES256_GCM_V1') {
      throw new Error('অবৈধ এনক্রিপ্টেড ব্যাকআপ ফরম্যাট।');
    }
    const subtle = getSubtle();
    const salt = base64ToBytes(obj.salt);
    const iv = base64ToBytes(obj.iv);
    const cipher = base64ToBytes(obj.ciphertext);
    const key = await deriveAesKey(passphrase, salt);
    const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, cipher);
    return bytesToUtf8(new Uint8Array(plainBuf));
  }

  // ---------- Input-Safe Copy & Shortcut Protection ----------
  function isEditableTarget(target) {
    if (!target) return false;
    const tag = (target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    if (typeof target.closest === 'function') {
      if (target.closest('input, textarea, select, [contenteditable="true"], .ent-allow-copy')) {
        return true;
      }
    }
    return false;
  }

  function showShieldWarning(msg) {
    const now = Date.now();
    if (now - lastToastAt < 1800) return;
    lastToastAt = now;
    if (global.WBSLSTCore && typeof global.WBSLSTCore.showToast === 'function') {
      global.WBSLSTCore.showToast(msg || '🔒 কন্টেন্ট কপি সুরক্ষিত — WBSLST Education Pro', 'warn');
    }
  }

  function handleProtectedEvent(e) {
    if (isEditableTarget(e.target)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (e.type === 'copy' || e.type === 'cut' || e.type === 'contextmenu') {
      showShieldWarning('🔒 কন্টেন্ট কপি সুরক্ষিত — WBSLST Education Pro');
    }
  }

  function handleProtectedKeydown(e) {
    if (isEditableTarget(e.target)) return;
    const key = (e.key || '').toLowerCase();
    const mod = !!(e.ctrlKey || e.metaKey);

    // Block F12
    if (key === 'f12' || e.keyCode === 123) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      showShieldWarning('🔒 সোর্স ইন্সপেকশন সুরক্ষিত।');
      return;
    }

    // Block Ctrl/Cmd + C, X, S, U, P
    if (mod && !e.shiftKey && (key === 'c' || key === 'x' || key === 's' || key === 'u' || key === 'p')) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      showShieldWarning('🔒 কন্টেন্ট কপি/সেভ/প্রিন্ট সুরক্ষিত।');
      return;
    }

    // Block Ctrl/Cmd + Shift + I, J, C (DevTools shortcuts)
    if (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      showShieldWarning('🔒 সোর্স ইন্সপেকশন সুরক্ষিত।');
    }
  }

  function verifyOrigin(customAllowlist) {
    try {
      const loc = global.location;
      if (!loc) return { ok: true, host: 'headless' };
      if (loc.protocol === 'file:') return { ok: true, host: 'local-file' };
      const host = String(loc.hostname || '').toLowerCase();
      const defaults = [
        'localhost',
        '127.0.0.1',
        '.github.io',
        '.pages.dev',
        '.vercel.app',
        '.netlify.app',
      ];
      const list = Array.isArray(customAllowlist) && customAllowlist.length ? customAllowlist : defaults;
      const matched = list.some((entry) =>
        entry.startsWith('.') ? host.endsWith(entry) : host === entry
      );
      return { ok: matched, host: host };
    } catch (e) {
      return { ok: true, host: 'unknown' };
    }
  }

  function mountVisualShield() {
    if (typeof document === 'undefined' || !document.body) return;
    if (document.body.classList && typeof document.body.classList.add === 'function') {
      document.body.classList.add('ent-shield-active');
    }
    if (!document.getElementById('ent-ownership-watermark') && typeof document.createElement === 'function') {
      const wm = document.createElement('div');
      wm.id = 'ent-ownership-watermark';
      wm.setAttribute('aria-hidden', 'true');
      document.body.appendChild(wm);
    }
    if (!document.getElementById('ent-print-block-notice') && typeof document.createElement === 'function') {
      const pn = document.createElement('div');
      pn.id = 'ent-print-block-notice';
      pn.setAttribute('aria-hidden', 'true');
      pn.innerHTML =
        '<h2>🔒 কন্টেন্ট সুরক্ষিত</h2>' +
        '<p>© প্রসেনজিৎ রায় — WBSLST Education Pro (Code-10)। এই অ্যাপের প্রশ্নব্যাংক ও ই-বুক প্রিন্ট বা কপি করা অনুমোদিত নয়।</p>';
      document.body.appendChild(pn);
    }
  }

  function installCopyProtection() {
    if (global.__wbslstShieldInstalled) return;
    global.__wbslstShieldInstalled = true;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;

    ['contextmenu', 'copy', 'cut', 'dragstart', 'selectstart'].forEach((evt) => {
      document.addEventListener(evt, handleProtectedEvent, true);
    });
    document.addEventListener('keydown', handleProtectedKeydown, true);

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountVisualShield);
    } else {
      mountVisualShield();
    }
  }

  global.WBSLSTShield = {
    version: '25.0.0',
    encryptPayload: encryptPayload,
    decryptPayload: decryptPayload,
    encryptAESGCM: encryptAESGCM,
    decryptAESGCM: decryptAESGCM,
    isEditableTarget: isEditableTarget,
    handleProtectedEvent: handleProtectedEvent,
    handleProtectedKeydown: handleProtectedKeydown,
    verifyOrigin: verifyOrigin,
    installCopyProtection: installCopyProtection,
  };

  installCopyProtection();
})(typeof window !== 'undefined' ? window : globalThis);
