/**
 * WBSLST Education Pro — eBook & PDF Reader Automated Test Suite (v23.1)
 * Tests: PDF loading, corrupted/unsupported files, page nav, zoom, fullscreen,
 *        search, bookmarks, reading progress, last-page restoration, mobile
 *        gestures, offline fallback, memory cleanup, and progress-loss guard.
 * Run with: node tests/ebook_reader_test_suite.mjs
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
    get length() { return map.size; }
  };
}

function makeFakeFile(name, bytes, type = 'application/pdf', sizeOverride = null) {
  const arr = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(bytes);
  return {
    name,
    type,
    size: sizeOverride != null ? sizeOverride : arr.length,
    lastModified: 1700000000000,
    arrayBuffer: async () => arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength)
  };
}

function createReaderSandbox(opts = {}) {
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  const listeners = {};
  const revokedUrls = [];
  let fullscreenRequested = false;
  let focusFallbackCalled = false;
  let nextUnitCalls = 0;
  let prevUnitCalls = 0;
  let scrollToY = null;

  const canvasMock = {
    width: 0,
    height: 0,
    style: {},
    parentElement: { clientWidth: 600 },
    getContext: () => ({})
  };
  const elements = {
    'notes-view': {
      id: 'notes-view',
      classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
      requestFullscreen: opts.noFullscreen ? undefined : async () => { fullscreenRequested = true; },
      addEventListener: (ev, fn) => { listeners[ev] = fn; },
      prepend() {},
      insertBefore() {}
    },
    'notes-unit-select': { value: '3' },
    'ent-pdf-panel': { classList: { add() {}, remove() {} } },
    'ent-pdf-canvas-wrap': { classList: { add() {}, remove() {} } },
    'ent-pdf-fallback-frame': { src: '', classList: { add() {}, remove() {} } },
    'ent-pdf-canvas': canvasMock,
    'ent-pdf-status': { textContent: '' },
    'ent-pdf-page-input': { value: '1' },
    'ent-pdf-total-pages': { textContent: '' },
    'ent-pdf-zoom-lbl': { textContent: '' },
    'ent-pdf-progress-fill': { style: { width: '0%' } },
    'ent-pdf-search-res': { textContent: '' },
    'ent-bm-list': { innerHTML: '' },
    'ent-unit-pct-badge': { textContent: '' }
  };

  const sandbox = {
    console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error,
    Uint8Array, TextEncoder, Blob,
    URL: {
      createObjectURL: () => 'blob:mock-pdf-1',
      revokeObjectURL: (u) => { revokedUrls.push(u); }
    },
    crypto: webcrypto,
    localStorage,
    sessionStorage,
    devicePixelRatio: 3.0,
    innerHeight: 800,
    scrollY: 1200,
    scrollTo: (o) => { scrollToY = typeof o === 'object' ? o.top : o; },
    navigator: { deviceMemory: 2, hardwareConcurrency: 2 },
    location: { protocol: 'https:', host: 'example.github.io', hostname: 'example.github.io', pathname: '/PR-SLST-EDUCATION/', search: '', hash: '', origin: 'https://example.github.io' },
    document: {
      readyState: 'complete',
      fullscreenElement: null,
      exitFullscreen: async () => {},
      documentElement: {
        scrollHeight: 4800,
        classList: {
          _set: new Set(['ent-low-power']),
          add(c) { this._set.add(c); },
          remove(c) { this._set.delete(c); },
          toggle(c, f) { f ? this._set.add(c) : this._set.delete(c); },
          contains(c) { return this._set.has(c); }
        }
      },
      head: { appendChild(sc) { if (sc.onerror) setTimeout(() => sc.onerror(), 5); } },
      body: { appendChild() {}, classList: { toggle() {} } },
      getElementById: (id) => elements[id] || null,
      createElement: () => ({ id: '', className: '', innerHTML: '', style: {}, setAttribute() {}, remove() {}, classList: { add() {}, remove() {} }, addEventListener() {} }),
      addEventListener() {}
    },
    addEventListener() {},
    matchMedia: () => ({ matches: false }),
    v13ReaderFocus: () => { focusFallbackCalled = true; },
    nextNotesUnit: () => { nextUnitCalls++; },
    prevNotesUnit: () => { prevUnitCalls++; }
  };

  // Optional mock PDF.js library
  let pageCleanupCount = 0;
  let docDestroyed = false;
  let renderCancelled = false;
  if (!opts.offlineNoPdfJs) {
    sandbox.pdfjsLib = {
      GlobalWorkerOptions: {},
      getDocument: () => ({
        promise: opts.throwPdfError
          ? Promise.reject(opts.throwPdfError)
          : Promise.resolve({
              numPages: 120,
              destroy: () => { docDestroyed = true; },
              getPage: async (p) => ({
                getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
                render: () => ({
                  cancel: () => { renderCancelled = true; },
                  promise: Promise.resolve()
                }),
                getTextContent: async () => ({
                  items: [{ str: p === 7 || p === 42 ? 'WBSLST Education Plato Idealism' : 'Other content page ' + p }]
                }),
                cleanup: () => { pageCleanupCount++; }
              })
            })
      })
    };
  }

  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const rel of ['enterprise/core.js', 'v22_security_pack.js', 'enterprise/security.js', 'enterprise/ebook_reader.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }

  return {
    sb: sandbox,
    canvasMock,
    listeners,
    revokedUrls,
    getStats: () => ({ fullscreenRequested, focusFallbackCalled, nextUnitCalls, prevUnitCalls, scrollToY, pageCleanupCount, docDestroyed, renderCancelled })
  };
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push({ name, pass: false, err: err.message });
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

console.log('=== WBSLST Education Pro v23.1 — eBook & PDF Reader Test Suite ===\n');

await test('1. Corrupted & unsupported files rejected gracefully', async () => {
  const { sb } = createReaderSandbox();
  assert.equal((await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('virus.exe', 'MZ...', 'application/octet-stream'))).ok, false);
  assert.equal((await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('empty.pdf', '', 'application/pdf', 0))).ok, false);
  assert.equal((await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('huge.pdf', '%PDF-1.7', 'application/pdf', 130 * 1024 * 1024))).ok, false);
  assert.equal((await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('corrupt.pdf', 'NOT_A_REAL_PDF_HEADER_12345'))).ok, false);
});

await test('2. Password-protected & structurally invalid PDFs handled without crash', async () => {
  const errPass = Object.assign(new Error('No password given'), { name: 'PasswordException' });
  const { sb: sb1 } = createReaderSandbox({ throwPdfError: errPass });
  const r1 = await sb1.WBSLSTEbook.openLocalPdfFile(makeFakeFile('locked.pdf', '%PDF-1.7 encrypted'));
  assert.equal(r1.ok, false);

  const errBad = Object.assign(new Error('Invalid PDF structure'), { name: 'InvalidPDFException' });
  const { sb: sb2 } = createReaderSandbox({ throwPdfError: errBad });
  const r2 = await sb2.WBSLSTEbook.openLocalPdfFile(makeFakeFile('broken.pdf', '%PDF-1.7 broken'));
  assert.equal(r2.ok, false);
});

await test('3. Valid large PDF loads, navigates pages, zooms, and caps DPR for low-RAM devices', async () => {
  const { sb, canvasMock, getStats } = createReaderSandbox();
  const pdfFile = makeFakeFile('WBSLST_Notes_120p.pdf', '%PDF-1.7 valid body');
  const res = await sb.WBSLSTEbook.openLocalPdfFile(pdfFile);
  assert.equal(res.ok, true);
  assert.equal(res.pages, 120);
  assert.equal(res.restoredPage, 1);
  // Low-power DPR cap (devicePixelRatio=3.0 capped to 1.25 -> width <= 800)
  assert.ok(canvasMock.width > 0 && canvasMock.width <= 800, 'Expected low-RAM DPR capped canvas width');

  // Page navigation & bounds clamping
  sb.WBSLSTEbook.gotoPdfPage(45);
  assert.equal(sb.WBSLSTEbook.getPdfState().page, 45);
  sb.WBSLSTEbook.gotoPdfPage(999);
  assert.equal(sb.WBSLSTEbook.getPdfState().page, 120);

  // Zoom in, out, clamp & reset
  sb.WBSLSTEbook.stepPdfZoom(0.4);
  assert.equal(sb.WBSLSTEbook.getPdfState().zoom, 1.4);
  sb.WBSLSTEbook.stepPdfZoom(5.0);
  assert.equal(sb.WBSLSTEbook.getPdfState().zoom, 2.5);
  sb.WBSLSTEbook.stepPdfZoom(0);
  assert.equal(sb.WBSLSTEbook.getPdfState().zoom, 1.0);
  assert.ok(getStats().pageCleanupCount >= 1);
});

await test('4. Last-page & zoom restoration across PDF reopen + memory release on close', async () => {
  const { sb, canvasMock, getStats } = createReaderSandbox();
  const pdfFile = makeFakeFile('SI_Guide.pdf', '%PDF-1.7 valid');
  await sb.WBSLSTEbook.openLocalPdfFile(pdfFile);
  sb.WBSLSTEbook.gotoPdfPage(37);
  await new Promise((r) => setTimeout(r, 10));
  sb.WBSLSTEbook.stepPdfZoom(0.2);
  await new Promise((r) => setTimeout(r, 10));

  // Close releases PDF.js doc & zeroes canvas RAM
  sb.WBSLSTEbook.closePdf();
  assert.equal(getStats().docDestroyed, true);
  assert.equal(canvasMock.width, 0);
  assert.equal(canvasMock.height, 0);

  // Reopen same file restores page 37 and zoom 1.2
  const res2 = await sb.WBSLSTEbook.openLocalPdfFile(pdfFile);
  assert.equal(res2.restoredPage, 37);
  assert.equal(sb.WBSLSTEbook.getPdfState().zoom, 1.2);
});

await test('5. Offline native PDF fallback & Blob URL revocation on close', async () => {
  const { sb, revokedUrls } = createReaderSandbox({ offlineNoPdfJs: true });
  const res = await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('offline.pdf', '%PDF-1.7 offline'));
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'native-fallback');
  sb.WBSLSTEbook.closePdf();
  assert.equal(revokedUrls.length, 1);
});

await test('6. PDF text search finds matching pages sequentially & cycles matches', async () => {
  const { sb } = createReaderSandbox();
  await sb.WBSLSTEbook.openLocalPdfFile(makeFakeFile('SearchTest.pdf', '%PDF-1.7 body'));
  const matches = await sb.WBSLSTEbook.searchInsidePdf('Plato');
  assert.deepEqual(Array.from(matches), [7, 42]);
  assert.equal(sb.WBSLSTEbook.getPdfState().page, 7);
  sb.WBSLSTEbook.stepPdfSearchMatch(1);
  assert.equal(sb.WBSLSTEbook.getPdfState().page, 42);
});

await test('7. Fullscreen API + graceful fallback when Fullscreen API unavailable', () => {
  const r1 = createReaderSandbox();
  r1.sb.WBSLSTEbook.toggleFullscreen();
  assert.equal(r1.getStats().fullscreenRequested, true);

  const r2 = createReaderSandbox({ noFullscreen: true });
  r2.sb.WBSLSTEbook.toggleFullscreen();
  assert.equal(r2.getStats().focusFallbackCalled, true);
});

await test('8. Bookmarks, chapter progress auto-save & last-position restoration', async () => {
  const { sb, getStats } = createReaderSandbox();
  sb.WBSLSTEbook.saveCurrentChapterProgress();
  const bm = sb.WBSLSTEbook.addBookmark();
  assert.equal(bm.type, 'unit');
  assert.equal(bm.page, 3);
  assert.equal(sb.WBSLSTEbook.loadStore().bookmarks.length, 1);

  const restored = sb.WBSLSTEbook.restoreLast(3);
  assert.equal(restored, true);
  await new Promise((r) => setTimeout(r, 170));
  assert.equal(getStats().scrollToY, 1200);
});

await test('9. Mobile swipe gestures turn chapters without false triggers on vertical scroll', () => {
  const { listeners, getStats } = createReaderSandbox();
  // Horizontal left swipe -> next unit
  listeners.touchstart({ touches: [{ clientX: 300, clientY: 200 }] });
  listeners.touchend({ changedTouches: [{ clientX: 160, clientY: 210 }], touches: [] });
  assert.equal(getStats().nextUnitCalls, 1);

  // Vertical scroll -> MUST NOT trigger chapter turn
  listeners.touchstart({ touches: [{ clientX: 200, clientY: 400 }] });
  listeners.touchend({ changedTouches: [{ clientX: 110, clientY: 200 }], touches: [] });
  assert.equal(getStats().nextUnitCalls, 1);
  assert.equal(getStats().prevUnitCalls, 0);
});

await test('10. Never lose saved reading progress without warning + emergency snapshot on reset', () => {
  const { sb } = createReaderSandbox();
  sb.WBSLSTEbook.saveCurrentChapterProgress();
  sb.WBSLSTEbook.addBookmark();
  assert.equal(sb.WBSLSTEbook.loadStore().bookmarks.length, 1);

  // User cancels warning -> progress preserved 100%
  const cancelled = sb.WBSLSTEbook.clearProgress(() => false);
  assert.equal(cancelled, false);
  assert.equal(sb.WBSLSTEbook.loadStore().bookmarks.length, 1);

  // User confirms warning -> emergency snapshot saved first, then cleared
  const confirmed = sb.WBSLSTEbook.clearProgress(() => true);
  assert.equal(confirmed, true);
  assert.equal(sb.WBSLSTEbook.loadStore().bookmarks.length, 0);
  const snap = JSON.parse(sb.localStorage.getItem('wbslst_v22_auto_snapshot'));
  assert.ok(snap && snap.payload && snap.payload.wbslst_ebook_pro_progress_v1, 'Expected pre-reset emergency snapshot');
});

const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;
console.log(`\nEBOOK READER SUMMARY: ${passed}/${results.length} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
