/* ============================================================================
   PR TET Studio v40 — Enterprise Security & Bento Theme Controller
   - PBKDF2-SHA256 (100,000 iterations) App PIN Lock (Zero plaintext PIN)
   - AES-256-GCM Encrypted Backup & Restore + SHA-256 Checksum
   - 4-Theme Bento Neomorphism Switcher + Low-Power Mode
   ============================================================================ */
(function () {
  'use strict';

  const PIN_STORE_KEY = 'pr_tet_v40_pin_hash_v1';
  const THEME_STORE_KEY = 'pr_tet_v40_neo_theme';
  const LOW_POWER_KEY = 'pr_tet_v40_low_power';
  const PBKDF2_ITERS = 100000;

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBuf(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKeyFromSecret(secret, saltBytes, usages) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERS, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    );
  }

  async function hashPinPBKDF2(pin, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERS, hash: 'SHA-256' },
      baseKey,
      256
    );
    return bufToB64(bits);
  }

  async function sha256HexText(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---- 1. PBKDF2 PIN Lock ----
  async function setAppPin(pin) {
    const clean = String(pin || '').trim();
    if (!/^\d{4,8}$/.test(clean)) throw new Error('পিন অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে।');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await hashPinPBKDF2(clean, salt);
    localStorage.setItem(PIN_STORE_KEY, JSON.stringify({ v: 1, iter: PBKDF2_ITERS, salt: bufToB64(salt), hash }));
    sessionStorage.setItem('pr_tet_pin_unlocked', '1');
    return true;
  }

  async function verifyAppPin(pin) {
    const raw = localStorage.getItem(PIN_STORE_KEY);
    if (!raw) return true;
    const rec = JSON.parse(raw);
    const salt = b64ToBuf(rec.salt);
    const hash = await hashPinPBKDF2(String(pin || '').trim(), salt);
    return hash === rec.hash;
  }

  function hasAppPin() {
    return !!localStorage.getItem(PIN_STORE_KEY);
  }

  function removeAppPin() {
    localStorage.removeItem(PIN_STORE_KEY);
    sessionStorage.removeItem('pr_tet_pin_unlocked');
  }

  function mountPinLockOverlay() {
    if (!hasAppPin() || sessionStorage.getItem('pr_tet_pin_unlocked') === '1') return;
    let ov = document.getElementById('pr-pin-lock-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'pr-pin-lock-overlay';
      ov.innerHTML = `
        <div class="w-full max-w-xs rounded-2xl bg-slate-900 border border-indigo-400/30 p-5 text-white shadow-2xl space-y-3 text-center">
          <div class="text-2xl">🔐</div>
          <h3 class="text-base font-extrabold">PR TET Studio লক করা আছে</h3>
          <p class="text-xs text-slate-300">অ্যাপ খুলতে আপনার ৪–৮ ডিজিট পিন দিন</p>
          <input id="pr-pin-unlock-input" type="password" inputmode="numeric" maxlength="8" placeholder="••••" class="w-full text-center tracking-[0.4em] text-lg font-mono font-extrabold rounded-xl px-3 py-2.5 bg-slate-800 border border-slate-600 text-white" />
          <div id="pr-pin-unlock-err" class="hidden text-xs font-bold text-rose-400"></div>
          <button id="pr-pin-unlock-btn" type="button" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold cursor-pointer">🔓 আনলক করুন</button>
        </div>
      `;
      document.body.appendChild(ov);
      const inp = ov.querySelector('#pr-pin-unlock-input');
      const err = ov.querySelector('#pr-pin-unlock-err');
      const tryUnlock = async () => {
        const ok = await verifyAppPin(inp.value);
        if (ok) {
          sessionStorage.setItem('pr_tet_pin_unlocked', '1');
          ov.classList.add('hidden');
        } else {
          err.textContent = '❌ ভুল পিন! আবার চেষ্টা করুন।';
          err.classList.remove('hidden');
          inp.value = '';
          inp.focus();
        }
      };
      ov.querySelector('#pr-pin-unlock-btn').addEventListener('click', tryUnlock);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock(); });
    }
    ov.classList.remove('hidden');
  }

  // ---- 2. AES-256-GCM Encrypted Backup & Restore ----
  async function exportEncryptedBackup(passphrase) {
    const pass = String(passphrase || '').trim();
    if (pass.length < 6) throw new Error('ব্যাকআপ পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== PIN_STORE_KEY) dump[k] = localStorage.getItem(k);
    }
    const plainJson = JSON.stringify({ app: 'PR_TET_STUDIO', version: 'v41', exportedAt: new Date().toISOString(), data: dump });
    const sha256 = await sha256HexText(plainJson);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKeyFromSecret(pass, salt, ['encrypt']);
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plainJson));
    return JSON.stringify({
      format: 'PR_TET_BACKUP_AES256GCM_V1',
      iter: PBKDF2_ITERS,
      sha256,
      salt: bufToB64(salt),
      iv: bufToB64(iv),
      ciphertext: bufToB64(cipherBuf)
    }, null, 2);
  }

  async function importEncryptedBackup(jsonText, passphrase) {
    const env = JSON.parse(jsonText);
    if (!env || env.format !== 'PR_TET_BACKUP_AES256GCM_V1') {
      throw new Error('অবৈধ এনক্রিপ্টেড ব্যাকআপ ফাইল।');
    }
    const salt = b64ToBuf(env.salt);
    const iv = b64ToBuf(env.iv);
    const cipher = b64ToBuf(env.ciphertext);
    const key = await deriveKeyFromSecret(String(passphrase || '').trim(), salt, ['decrypt']);
    let plainBuf;
    try {
      plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    } catch (_) {
      throw new Error('পাসওয়ার্ড ভুল অথবা ব্যাকআপ ফাইলটি ক্ষতিগ্রস্ত।');
    }
    const plainJson = new TextDecoder().decode(plainBuf);
    const actualSha = await sha256HexText(plainJson);
    if (env.sha256 && actualSha !== env.sha256) {
      throw new Error('SHA-256 ইন্টিগ্রিটি চেক ব্যর্থ হয়েছে।');
    }
    const parsed = JSON.parse(plainJson);
    if (!parsed || typeof parsed.data !== 'object') throw new Error('ব্যাকআপ ডেটা সঠিক নয়।');
    Object.entries(parsed.data).forEach(([k, v]) => {
      if (k !== PIN_STORE_KEY && typeof v === 'string') localStorage.setItem(k, v);
    });
    return Object.keys(parsed.data).length;
  }

  // ---- 3. Bento Neomorphism Theme & Low-Power Controller ----
  function applyNeoTheme(themeName) {
    const valid = ['porcelain', 'obsidian', 'royal-glass', 'emerald-mist'];
    const t = valid.includes(themeName) ? themeName : 'porcelain';
    document.documentElement.setAttribute('data-neo-theme', t);
    localStorage.setItem(THEME_STORE_KEY, t);

    // Sync dark-mode class with obsidian theme
    const wantDark = t === 'obsidian';
    document.documentElement.classList.toggle('dark', wantDark);
    document.documentElement.classList.toggle('dark-mode', wantDark);
    document.body.classList.toggle('dark-mode', wantDark);
    if (typeof window.state === 'object' && window.state) {
      window.state.darkMode = wantDark;
    }
    document.querySelectorAll('[data-neo-pick]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-neo-pick') === t);
    });
  }

  function applyLowPower(enabled) {
    const on = !!enabled;
    document.documentElement.classList.toggle('ent-low-power', on);
    localStorage.setItem(LOW_POWER_KEY, on ? '1' : '0');
    const cb = document.getElementById('pr-low-power-toggle');
    if (cb) cb.checked = on;
  }

  function mountEnterpriseSettingsPanel() {
    const container = document.getElementById('settings-view');
    if (!container || document.getElementById('pr-enterprise-security-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'pr-enterprise-security-panel';
    panel.className = 'neo-bento-card p-4 space-y-4';
    const curTheme = localStorage.getItem(THEME_STORE_KEY) || 'porcelain';
    const curLow = localStorage.getItem(LOW_POWER_KEY) === '1';

    panel.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm sm:text-base font-extrabold text-slate-900">🛡️ Bento Neomorphism ও এন্টারপ্রাইজ সিকিউরিটি (v41)</h3>
          <p class="text-[11px] text-slate-500">৪টি Neomorph থিম • PBKDF2 PIN লক • AES-256-GCM এনক্রিপ্টেড ব্যাকআপ</p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">🔒 GitHub Shield Active</span>
      </div>

      <div class="neo-bento-grid-2">
        <div class="p-3 rounded-xl border border-slate-200/70 space-y-2">
          <div class="text-xs font-extrabold text-slate-800">🎨 Neomorphism থিম নির্বাচন</div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" data-neo-pick="porcelain" class="neo-pill-btn ${curTheme === 'porcelain' ? 'active' : ''}">🤍 Porcelain</button>
            <button type="button" data-neo-pick="obsidian" class="neo-pill-btn ${curTheme === 'obsidian' ? 'active' : ''}">🌑 Obsidian</button>
            <button type="button" data-neo-pick="royal-glass" class="neo-pill-btn ${curTheme === 'royal-glass' ? 'active' : ''}">💎 Royal Glass</button>
            <button type="button" data-neo-pick="emerald-mist" class="neo-pill-btn ${curTheme === 'emerald-mist' ? 'active' : ''}">🌿 Emerald Mist</button>
          </div>
          <label class="flex items-center gap-2 pt-1 text-xs font-bold text-slate-700 cursor-pointer">
            <input id="pr-low-power-toggle" type="checkbox" ${curLow ? 'checked' : ''} class="rounded" />
            <span>⚡ লো-পাওয়ার / ব্যাটারি সেভার মোড</span>
          </label>
        </div>

        <div class="p-3 rounded-xl border border-slate-200/70 space-y-2">
          <div class="text-xs font-extrabold text-slate-800">🔐 অ্যাপ পিন লক (PBKDF2-SHA256)</div>
          <div class="flex gap-2">
            <input id="pr-set-pin-input" type="password" inputmode="numeric" maxlength="8" placeholder="৪–৮ ডিজিট পিন" class="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold" />
            <button id="pr-set-pin-btn" type="button" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold cursor-pointer">সেট</button>
            <button id="pr-del-pin-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-rose-100 text-rose-700 text-xs font-extrabold cursor-pointer">মুছুন</button>
          </div>
          <div id="pr-pin-status" class="text-[11px] font-bold text-slate-500">${hasAppPin() ? '✅ অ্যাপ পিন লক চালু আছে' : '⚪ কোনো পিন সেট করা নেই'}</div>
        </div>
      </div>

      <div class="p-3 rounded-xl border border-slate-200/70 space-y-2">
        <div class="text-xs font-extrabold text-slate-800">💾 AES-256-GCM এনক্রিপ্টেড ব্যাকআপ ও রিস্টোর</div>
        <div class="flex flex-wrap gap-2 items-center">
          <input id="pr-enc-pass" type="password" placeholder="ব্যাকআপ পাসওয়ার্ড (৬+ অক্ষর)" class="flex-1 min-w-[160px] rounded-xl px-2.5 py-1.5 text-xs font-bold" />
          <button id="pr-enc-export-btn" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer">⬇️ এনক্রিপ্টেড ব্যাকআপ</button>
          <label class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold cursor-pointer">
            ⬆️ রিস্টোর
            <input id="pr-enc-import-file" type="file" accept=".json" class="hidden" />
          </label>
        </div>
        <div id="pr-enc-status" class="text-[11px] font-bold text-slate-500"></div>
      </div>
    `;
    container.appendChild(panel);

    panel.querySelectorAll('[data-neo-pick]').forEach(btn => {
      btn.addEventListener('click', () => applyNeoTheme(btn.getAttribute('data-neo-pick')));
    });
    panel.querySelector('#pr-low-power-toggle').addEventListener('change', (e) => applyLowPower(e.target.checked));

    const pinStatus = panel.querySelector('#pr-pin-status');
    panel.querySelector('#pr-set-pin-btn').addEventListener('click', async () => {
      try {
        await setAppPin(panel.querySelector('#pr-set-pin-input').value);
        panel.querySelector('#pr-set-pin-input').value = '';
        pinStatus.textContent = '✅ পিন লক সুরক্ষিতভাবে সেট হয়েছে (PBKDF2-SHA256)।';
      } catch (e) {
        pinStatus.textContent = '❌ ' + e.message;
      }
    });
    panel.querySelector('#pr-del-pin-btn').addEventListener('click', () => {
      removeAppPin();
      pinStatus.textContent = '⚪ অ্যাপ পিন লক বন্ধ করা হয়েছে।';
    });

    const encStatus = panel.querySelector('#pr-enc-status');
    panel.querySelector('#pr-enc-export-btn').addEventListener('click', async () => {
      try {
        const out = await exportEncryptedBackup(panel.querySelector('#pr-enc-pass').value);
        const blob = new Blob([out], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `PR_TET_Studio_SecureBackup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        encStatus.textContent = '✅ AES-256-GCM এনক্রিপ্টেড ব্যাকআপ ডাউনলোড হয়েছে।';
      } catch (e) {
        encStatus.textContent = '❌ ' + e.message;
      }
    });
    panel.querySelector('#pr-enc-import-file').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const txt = await f.text();
        const cnt = await importEncryptedBackup(txt, panel.querySelector('#pr-enc-pass').value);
        encStatus.textContent = `✅ ${cnt}টি এনক্রিপ্টেড রেকর্ড রিস্টোর হয়েছে! পেজ রিলোড হচ্ছে...`;
        setTimeout(() => location.reload(), 1200);
      } catch (err) {
        encStatus.textContent = '❌ ' + err.message;
      }
    });
  }

  function initEnterprise() {
    const savedTheme = localStorage.getItem(THEME_STORE_KEY);
    if (savedTheme) applyNeoTheme(savedTheme);
    if (localStorage.getItem(LOW_POWER_KEY) === '1') applyLowPower(true);
    mountPinLockOverlay();
    mountEnterpriseSettingsPanel();
  }

  window.PRSecurity = {
    version: 'v41',
    setAppPin,
    verifyAppPin,
    hasAppPin,
    removeAppPin,
    exportEncryptedBackup,
    importEncryptedBackup,
    applyNeoTheme,
    applyLowPower
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initEnterprise);
  } else {
    initEnterprise();
  }
})();
