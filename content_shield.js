/* ============================================================================
   PR TET Studio v41 — Full Content Shield & PR_TET_ENC_V1 Runtime Decryptor
   - Synchronous decryptSync() for inline app.js banks + Async decryptPayload()
   - Zero eval() | Hardened Copy/Select/Print/Shortcut/Clipboard Protection
   - Input-Safe | Dynamic Watermark | Anti-Iframe | Configurable Domain Lock
   ============================================================================ */
(function () {
  'use strict';

  // Optional Domain Lock: Add your exact GitHub Pages host (e.g. 'yourname.github.io')
  const ALLOWED_HOSTS = [];

  const SHIELD_SEED = [80, 82, 95, 84, 69, 84, 95, 83, 84, 85, 68, 73, 79, 95, 86, 52, 48, 95, 83, 72, 73, 69, 76, 68];

  function deriveKeystreamByte(idx, saltByte) {
    const s = SHIELD_SEED[idx % SHIELD_SEED.length];
    return (s ^ ((idx * 31 + 17) & 0xff) ^ saltByte) & 0xff;
  }

  function decodeBase64ToBytes(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function sha256Hex(bytes) {
    if (!window.crypto || !window.crypto.subtle) return null;
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Synchronous decryptor for encrypted inline question banks inside app.js.
   */
  function decryptSync(b64, saltByte) {
    const encBytes = decodeBase64ToBytes(b64);
    const s = Number(saltByte || 0) & 0xff;
    const plainBytes = new Uint8Array(encBytes.length);
    for (let i = 0; i < encBytes.length; i++) {
      plainBytes[i] = encBytes[i] ^ deriveKeystreamByte(i, s);
    }
    const text = new TextDecoder('utf-8').decode(plainBytes);
    return JSON.parse(text);
  }

  /**
   * Async decryptor with SHA-256 integrity check for the 14 lazy-loaded JSON packs.
   */
  async function decryptPayload(data) {
    if (!data || typeof data !== 'object' || data.v !== 'PR_TET_ENC_V1' || typeof data.payload !== 'string') {
      return data;
    }
    const encBytes = decodeBase64ToBytes(data.payload);
    const saltByte = Number(data.salt || 0) & 0xff;
    const plainBytes = new Uint8Array(encBytes.length);
    for (let i = 0; i < encBytes.length; i++) {
      plainBytes[i] = encBytes[i] ^ deriveKeystreamByte(i, saltByte);
    }
    if (data.sha256 && window.crypto && window.crypto.subtle) {
      const actual = await sha256Hex(plainBytes);
      if (actual && actual !== data.sha256) {
        throw new Error('PR_TET_ENC_V1 integrity check failed');
      }
    }
    const text = new TextDecoder('utf-8').decode(plainBytes);
    return JSON.parse(text);
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable;
  }

  function showShieldToast(msg) {
    const toast = document.getElementById('copy-toast');
    if (!toast) return;
    toast.textContent = msg || '🔒 কপি করা সুরক্ষিত! প্রশ্ন ও উত্তর কপি করা যাবে না।';
    toast.classList.remove('hidden');
    clearTimeout(window.__prShieldToastTimer);
    window.__prShieldToastTimer = setTimeout(() => toast.classList.add('hidden'), 2200);
  }

  function mountWatermark() {
    if (document.getElementById('pr-shield-watermark')) return;
    const wm = document.createElement('div');
    wm.id = 'pr-shield-watermark';
    wm.setAttribute('aria-hidden', 'true');
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='280' height='180'><text x='20' y='95' transform='rotate(-24 140 90)' fill='#4f46e5' font-family='sans-serif' font-size='15' font-weight='800' letter-spacing='1.5'>PR TET STUDIO • PROTECTED</text></svg>`;
    wm.style.backgroundImage = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
    document.body.appendChild(wm);
  }

  function enforceAntiIframe() {
    try {
      if (window.top !== window.self) {
        window.top.location = window.self.location;
      }
    } catch (_) {
      document.documentElement.innerHTML = '<div style="font-family:sans-serif;padding:2rem;text-align:center;"><h2>🔒 PR TET Studio</h2><p>নিরাপত্তার কারণে এই অ্যাপটি অন্য কোনো ওয়েবসাইটের iframe-এ চালানো যাবে না।</p></div>';
    }
  }

  function enforceDomainLock() {
    if (!ALLOWED_HOSTS.length) return true;
    const host = (window.location.hostname || '').toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1') return true;
    return ALLOWED_HOSTS.some(h => host === h.toLowerCase() || host.endsWith('.' + h.toLowerCase()));
  }

  function initShield() {
    enforceAntiIframe();
    if (!enforceDomainLock()) {
      document.body.innerHTML = '<div style="font-family:sans-serif;padding:2rem;text-align:center;"><h2>🔒 Unauthorized Domain</h2><p>PR TET Studio is locked to its official host.</p></div>';
      return;
    }

    document.body.classList.add('pr-shield-active');
    mountWatermark();

    // 1. Hardened Copy Protection + Clipboard Guard (Input-Safe)
    document.addEventListener('copy', (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      if (e.clipboardData) {
        try { e.clipboardData.setData('text/plain', '🔒 PR TET Studio — Protected Content'); } catch (_) {}
      }
      showShieldToast('🔒 কন্টেন্ট শিল্ড সক্রিয়: প্রশ্ন ও নোটস কপি করা সুরক্ষিত।');
    });

    document.addEventListener('cut', (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    });

    document.addEventListener('contextmenu', (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      showShieldToast('🔒 রাইট-ক্লিক সুরক্ষিত।');
    });

    document.addEventListener('dragstart', (e) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    });

    // 2. Auto-clear accidental non-input text selections
    document.addEventListener('selectionchange', () => {
      const active = document.activeElement;
      if (isEditableTarget(active)) return;
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && sel.toString().trim().length > 0) {
        const anchorEl = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
        if (!isEditableTarget(anchorEl)) {
          try { sel.removeAllRanges(); } catch (_) {}
        }
      }
    });

    // 3. Hardened Keyboard Shortcut & PrintScreen Guard
    document.addEventListener('keydown', (e) => {
      if (isEditableTarget(e.target)) return;
      const key = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (
        e.key === 'F12' ||
        e.key === 'PrintScreen' ||
        (ctrl && ['a', 'c', 'p', 's', 'u', 'x'].includes(key)) ||
        (ctrl && e.shiftKey && ['i', 'j', 'c', 's'].includes(key))
      ) {
        e.preventDefault();
        showShieldToast('🔒 নিরাপত্তার কারণে কপি, প্রিন্ট ও সোর্স শর্টকাট নিষ্ক্রিয় রাখা হয়েছে।');
      }
    });
  }

  window.PRShield = {
    version: 'v41',
    decryptSync,
    decryptPayload,
    isEditableTarget,
    showShieldToast,
    initShield
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShield);
  } else {
    initShield();
  }
})();
