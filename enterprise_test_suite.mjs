/**
 * WBSLST Education Pro — Enterprise Automated Test Suite (v23)
 * Covers: Unit, Integration, Security, Auth/PBKDF2, Backup/Restore, Rate Limiting
 * Run with: node tests/enterprise_test_suite.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createStorageMock() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    clear: () => { map.clear(); },
    get length() { return map.size; },
    _dump: () => Object.fromEntries(map.entries())
  };
}

function createSandbox() {
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Uint8Array,
    TextEncoder,
    URL,
    crypto: webcrypto,
    localStorage,
    sessionStorage,
    navigator: { deviceMemory: 4, hardwareConcurrency: 4 },
    location: { protocol: 'https:', host: 'example.github.io', hostname: 'example.github.io', pathname: '/PR-SLST-EDUCATION/', search: '', hash: '', origin: 'https://example.github.io' },
    document: {
      readyState: 'complete',
      documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
      body: { appendChild() {}, classList: { toggle() {} } },
      getElementById: () => null,
      createElement: () => ({ setAttribute() {}, remove() {}, style: {}, classList: { add() {}, remove() {} }, addEventListener() {} }),
      addEventListener() {}
    },
    addEventListener() {},
    matchMedia: () => ({ matches: false })
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const rel of ['enterprise/core.js', 'v22_security_pack.js', 'enterprise/security.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }
  return sandbox;
}

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push({ name, pass: false, err: err.message });
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

console.log('=== WBSLST Education Pro v23 — Automated Test Suite ===\n');

await runTest('1. XSS HTML escaping encodes &, <, >, ", single-quote', () => {
  const sb = createSandbox();
  const raw = `<img src=x onerror="alert('xss')">&`;
  const escaped = sb.WBSLSTCore.escapeHtml(raw);
  assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;');
});

await runTest('2. Input sanitizer strips script/svg/event handlers/javascript: URI', () => {
  const sb = createSandbox();
  const dirty = '<script>alert(1)</script><svg onload=evil()>javascript:alert(2)Hello';
  const clean = sb.WBSLSTCore.sanitizeText(dirty, 100);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onload'));
  assert.ok(!clean.toLowerCase().includes('javascript:'));
  assert.ok(clean.includes('Hello'));
});

await runTest('3. Prototype pollution payloads are rejected by safeJsonParse', () => {
  const sb = createSandbox();
  const r1 = sb.WBSLSTCore.safeJsonParse('{"__proto__":{"polluted":true}}');
  const r2 = sb.WBSLSTCore.safeJsonParse('{"nested":{"constructor":{"prototype":{"x":1}}}}');
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
});

await runTest('4. Oversized JSON (>5MB) is rejected by safeJsonParse', () => {
  const sb = createSandbox();
  const big = '"' + 'a'.repeat(5 * 1024 * 1024 + 50) + '"';
  const r = sb.WBSLSTCore.safeJsonParse(big);
  assert.equal(r.ok, false);
});

await runTest('5. Constant-time comparison (timingSafeEqual)', () => {
  const sb = createSandbox();
  assert.equal(sb.WBSLSTCore.timingSafeEqual('abcdef1234', 'abcdef1234'), true);
  assert.equal(sb.WBSLSTCore.timingSafeEqual('abcdef1234', 'abcdef1235'), false);
  assert.equal(sb.WBSLSTCore.timingSafeEqual('short', 'longer'), false);
});

await runTest('6. Sliding-window rate limiter enforces quota & returns retrySec', () => {
  const sb = createSandbox();
  const rl = sb.WBSLSTCore.createRateLimiter(3, 60000);
  assert.equal(rl.check().allowed, true);
  assert.equal(rl.check().allowed, true);
  assert.equal(rl.check().allowed, true);
  const blocked = rl.check();
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retrySec >= 1);
  rl.reset();
  assert.equal(rl.check().allowed, true);
});

await runTest('7. Firebase URL allowlist blocks HTTP and non-Firebase domains', () => {
  const sb = createSandbox();
  assert.equal(sb.WBSLSTSecurity.validateFirebaseUrl('https://wbslst-edu.firebaseio.com').ok, true);
  assert.equal(sb.WBSLSTSecurity.validateFirebaseUrl('https://wbslst-edu.asia-southeast1.firebasedatabase.app').ok, true);
  assert.equal(sb.WBSLSTSecurity.validateFirebaseUrl('http://wbslst-edu.firebaseio.com').ok, false);
  assert.equal(sb.WBSLSTSecurity.validateFirebaseUrl('https://evil.example.com').ok, false);
  assert.equal(sb.WBSLSTSecurity.validateFirebaseUrl('javascript:alert(1)').ok, false);
});

await runTest('8. API Key Protection: sessionStorage only, legacy localStorage migration & scrubbing', () => {
  const sb = createSandbox();
  // Set valid key
  const res = sb.WBSLSTSecurity.setSessionGeminiKey(['AIza', 'SyFakeTestKeyForUnitVerification12345'].join(''));
  assert.equal(res.ok, true);
  assert.equal(sb.WBSLSTSecurity.getSessionGeminiKey(), ['AIza', 'SyFakeTestKeyForUnitVerification12345'].join(''));
  // Verify NOT in localStorage
  const dumpedLocal = JSON.stringify(sb.localStorage._dump());
  assert.ok(!dumpedLocal.includes(['AIza', 'SyFakeTestKeyForUnitVerification12345'].join('')));
  // Verify scrubbing function strips geminiKey from prPrefs
  const scrubbed = JSON.parse(sb.WBSLSTSecurity.scrubSensitiveFromPrPrefs(JSON.stringify({ geminiKey: 'SECRET_KEY', reviewMarks: [1, 2] })));
  assert.equal(scrubbed.geminiKey, undefined);
  assert.deepEqual(scrubbed.reviewMarks, [1, 2]);
  // Reject malformed key
  assert.equal(sb.WBSLSTSecurity.setSessionGeminiKey('short').ok, false);
});

await runTest('9. PBKDF2-SHA256 PIN Lock: hash format, unlock, 5-attempt rate-limit lockout', async () => {
  const sb = createSandbox();
  assert.equal((await sb.v22EnablePinLock('12')).ok, false);
  assert.equal((await sb.v22EnablePinLock('abcd')).ok, false);
  const en = await sb.v22EnablePinLock('2468');
  assert.equal(en.ok, true);
  const stored = JSON.parse(sb.localStorage.getItem('wbslst_v22_lock_cfg'));
  assert.ok(stored.hash.startsWith('pbkdf2_v23$100000$'), 'Expected PBKDF2-SHA256 100k hash');

  // 4 wrong attempts -> not yet rate-limited
  for (let i = 1; i <= 4; i++) {
    const r = await sb.v22VerifyPinAttempt('0000');
    assert.equal(r.ok, false);
    assert.equal(r.rateLimited, false);
  }
  // 5th wrong attempt -> 60s lockout
  const fifth = await sb.v22VerifyPinAttempt('0000');
  assert.equal(fifth.ok, false);
  assert.equal(fifth.rateLimited, true);
  // Even correct PIN is blocked during cooldown
  const duringCooldown = await sb.v22VerifyPinAttempt('2468');
  assert.equal(duringCooldown.ok, false);
  assert.equal(duringCooldown.rateLimited, true);

  // Fast-forward cooldown and verify correct PIN unlocks
  const cfg = JSON.parse(sb.localStorage.getItem('wbslst_v22_lock_cfg'));
  cfg.lockedUntil = Date.now() - 1000;
  sb.localStorage.setItem('wbslst_v22_lock_cfg', JSON.stringify(cfg));
  const ok = await sb.v22VerifyPinAttempt('2468');
  assert.equal(ok.ok, true);
});

await runTest('10. 11-Store Signed Backup, API-Key Scrubbing, Tamper Rejection & Full Restore', async () => {
  const sb = createSandbox();
  const sampleStores = {
    wbslst_prosenjit_quiz_v2: JSON.stringify({ practiceAnswers: { 1: { sel: 1 } } }),
    wbslst_v13_prefs_v1: JSON.stringify({ dark: true, streak: 7, readerBookmarks: { 0: 420 } }),
    wbslst_v13_prefs: JSON.stringify({ dark: true }),
    wbslst_v20_theme: 'oled',
    si_schools_read_progress_v1: JSON.stringify({ page: 42 }),
    wbslst_nasa_pro_v1: JSON.stringify({ xp: 500 }),
    wbslst_personal_notes_v1: JSON.stringify([{ id: 1, title: 'Idealism', body: 'Plato' }]),
    wbslst_extra_pro_v1: JSON.stringify({ bookmarks: [10, 20] }),
    wbslst_pr_studio_prefs_v1: JSON.stringify({ geminiKey: 'LEAKED_SECRET_1234567890', reviewMarks: [5] }),
    wbslst_genius_trainer_v14: JSON.stringify({ mastery: 85 }),
    wbpsc_si_25_mixed_v2: JSON.stringify({ score: 22 })
  };
  for (const [k, v] of Object.entries(sampleStores)) sb.localStorage.setItem(k, v);

  const backup = await sb.v22CreateSignedBackupObject();
  assert.equal(Object.keys(backup.payload).length, 11);
  // Ensure geminiKey was scrubbed from backup!
  assert.ok(!JSON.stringify(backup).includes('LEAKED_SECRET_1234567890'));

  // Tampered backup MUST be rejected
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.payload.wbslst_v20_theme = 'sepia';
  const tamperRes = await sb.v22VerifyAndRestoreBackup(JSON.stringify(tampered));
  assert.equal(tamperRes.ok, false);

  // Clear localStorage and restore valid signed backup
  sb.localStorage.clear();
  const restoreRes = await sb.v22VerifyAndRestoreBackup(JSON.stringify(backup));
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restored, 11);
  assert.equal(sb.localStorage.getItem('wbslst_personal_notes_v1'), sampleStores.wbslst_personal_notes_v1);
  assert.equal(sb.localStorage.getItem('wbslst_v13_prefs_v1'), sampleStores.wbslst_v13_prefs_v1);
  assert.equal(sb.localStorage.getItem('wbslst_genius_trainer_v14'), sampleStores.wbslst_genius_trainer_v14);
});

const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;
console.log(`\nSUMMARY: ${passed}/${results.length} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
