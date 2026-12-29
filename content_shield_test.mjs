import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadShieldSandbox() {
  const listeners = {};
  const ctx = {
    console,
    Date,
    Math,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    Buffer,
    crypto: webcrypto,
    location: { protocol: 'https:', hostname: 'prasenjitroy.github.io' },
    document: {
      readyState: 'complete',
      body: {
        classList: { add() {} },
        appendChild() {},
      },
      getElementById() { return null; },
      createElement() { return { setAttribute() {}, innerHTML: '' }; },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    },
    WBSLSTCore: { showToast() {} },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(rootDir, 'enterprise/content_shield.js'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'enterprise/content_shield.js' });
  return { ctx, listeners };
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}\n         ${err.message}`);
  }
}

console.log('=== WBSLST Education Pro v24 — Content Shield & Encryption Test Suite ===\n');

await test('1. Stream cipher encrypts & decrypts Bengali Unicode round-trip cleanly', () => {
  const { ctx } = loadShieldSandbox();
  const sample = JSON.stringify({ q: 'RPwD Act 2016 অনুযায়ী ২১ ধরনের প্রতিবন্ধকতা', a: 2 });
  const enc = ctx.WBSLSTShield.encryptPayload(sample);
  assert.ok(enc.startsWith('WBSLST_ENC_V1:'));
  assert.ok(!enc.includes('প্রতিবন্ধকতা'), 'Encrypted envelope must not leak plaintext Bengali');
  const dec = ctx.WBSLSTShield.decryptPayload(enc);
  assert.equal(dec, sample);
});

await test('2. Stream cipher rejects tampered encrypted payload via FNV-1a checksum', () => {
  const { ctx } = loadShieldSandbox();
  const enc = ctx.WBSLSTShield.encryptPayload('{"id":2451,"ok":true}');
  const parts = enc.split(':');
  const tampered = parts[0] + ':' + parts[1] + ':AAAA' + parts[2].slice(4);
  assert.throws(() => ctx.WBSLSTShield.decryptPayload(tampered), /integrity/i);
});

await test('3. v24_question_setter_pack.js has 0 plaintext Bengali MCQs on disk yet decrypts 120 MCQs & 50 One-Liners at runtime', () => {
  const rawPack = fs.readFileSync(path.join(rootDir, 'v24_question_setter_pack.js'), 'utf8');
  assert.ok(rawPack.includes('WBSLST_ENC_V1:'), 'Pack must contain encrypted bundle');
  assert.ok(!rawPack.includes('RPwD Act 2016 অনুযায়ী ভারতে মোট'), 'Plaintext Bengali MCQ stem must not appear in file');
  assert.ok(!rawPack.includes('Type I (α) ও Type II (β) ত্রুটি কী?'), 'Plaintext Bengali One-Liner must not appear in file');

  const { ctx } = loadShieldSandbox();
  ctx.QUESTIONS = [];
  ctx.ALL_MOCK_POOL = [];
  ctx.ALL_MOCK_MAP = new Map();
  ctx.ONELINERS_DATA = [];
  vm.runInContext(rawPack, ctx, { filename: 'v24_question_setter_pack.js' });

  assert.equal(ctx.QUESTIONS.length, 120, 'Must decrypt & inject all 120 MCQs');
  assert.equal(ctx.QUESTIONS[0].id, 2451);
  assert.equal(ctx.QUESTIONS[119].id, 2570);
  assert.equal(ctx.ONELINERS_DATA.length, 50, 'Must decrypt & inject all 50 One-Liners');
});

await test('4. AES-256-GCM backup encryption round-trip & wrong-passphrase rejection', async () => {
  const { ctx } = loadShieldSandbox();
  const secretBackup = JSON.stringify({ notes: ['শিক্ষাবিজ্ঞান নোটস'], bookmarks: [2451, 2570] });
  const enc = await ctx.WBSLSTShield.encryptAESGCM(secretBackup, 'Prasenjit#2026');
  assert.ok(enc.includes('WBSLST_AES256_GCM_V1'));
  assert.ok(!enc.includes('শিক্ষাবিজ্ঞান নোটস'));
  const dec = await ctx.WBSLSTShield.decryptAESGCM(enc, 'Prasenjit#2026');
  assert.equal(dec, secretBackup);
  await assert.rejects(() => ctx.WBSLSTShield.decryptAESGCM(enc, 'WrongPass123'));
});

await test('5. Copy protection blocks copy/contextmenu/Ctrl+C/F12 on study cards', () => {
  const { ctx } = loadShieldSandbox();
  const studyDiv = { tagName: 'DIV', isContentEditable: false };

  let blockedCopy = false;
  ctx.WBSLSTShield.handleProtectedEvent({ type: 'copy', target: studyDiv, preventDefault() { blockedCopy = true; } });
  assert.equal(blockedCopy, true);

  let blockedCtx = false;
  ctx.WBSLSTShield.handleProtectedEvent({ type: 'contextmenu', target: studyDiv, preventDefault() { blockedCtx = true; } });
  assert.equal(blockedCtx, true);

  let blockedCtrlC = false;
  ctx.WBSLSTShield.handleProtectedKeydown({ key: 'c', ctrlKey: true, target: studyDiv, preventDefault() { blockedCtrlC = true; } });
  assert.equal(blockedCtrlC, true);

  let blockedF12 = false;
  ctx.WBSLSTShield.handleProtectedKeydown({ key: 'F12', target: studyDiv, preventDefault() { blockedF12 = true; } });
  assert.equal(blockedF12, true);
});

await test('6. Copy protection ALLOWS copy/paste inside <input> and <textarea> (notes/search stay usable)', () => {
  const { ctx } = loadShieldSandbox();
  const textArea = { tagName: 'TEXTAREA', isContentEditable: false };
  const inputBox = { tagName: 'INPUT', isContentEditable: false };

  let blockedTextArea = false;
  ctx.WBSLSTShield.handleProtectedEvent({ type: 'copy', target: textArea, preventDefault() { blockedTextArea = true; } });
  assert.equal(blockedTextArea, false);

  let blockedInputCtrlC = false;
  ctx.WBSLSTShield.handleProtectedKeydown({ key: 'c', ctrlKey: true, target: inputBox, preventDefault() { blockedInputCtrlC = true; } });
  assert.equal(blockedInputCtrlC, false);
});

console.log(`\nCONTENT SHIELD SUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
