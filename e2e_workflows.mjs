/**
 * WBSLST Education Pro v23 — Full End-to-End (E2E) User Workflow Test Suite
 * Boots the REAL production index.html + all 11 production JS modules in a
 * zero-dependency Node.js DOM runtime and verifies the final visible result
 * of all 12 complete user workflows with realistic Bengali study data.
 *
 * Run with: node tests/e2e_workflows.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/* ==================== Lightweight Live DOM Runtime for Real index.html ==================== */
class MiniClassList {
  constructor(el, initial = '') {
    this._el = el;
    this._set = new Set(String(initial || '').split(/\s+/).filter(Boolean));
  }
  add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._sync(); }
  remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._sync(); }
  contains(c) { return this._set.has(c); }
  toggle(c, force) {
    if (force === undefined) {
      if (this._set.has(c)) { this._set.delete(c); this._sync(); return false; }
      this._set.add(c); this._sync(); return true;
    }
    if (force) this._set.add(c); else this._set.delete(c);
    this._sync();
    return !!force;
  }
  _sync() { this._el._attrs.class = Array.from(this._set).join(' '); }
  toString() { return Array.from(this._set).join(' '); }
}

class MiniNode {
  constructor(tag, doc) {
    this.nodeName = tag.toUpperCase();
    this.tagName = this.nodeName;
    this.nodeType = tag === '#text' ? 3 : (tag === '#fragment' ? 11 : 1);
    this.ownerDocument = doc;
    this.parentNode = null;
    this.children = [];
    this.childNodes = this.children;
    this._attrs = {};
    this._text = '';
    this._innerHTML = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.selected = false;
    this.style = {
      _props: {},
      setProperty(k, v) { this._props[k] = String(v); },
      getPropertyValue(k) { return this._props[k] || ''; }
    };
    this.dataset = {};
    this._listeners = {};
    this.classList = new MiniClassList(this);
    this.clientWidth = 640;
    this.scrollHeight = 4800;
  }
  get id() { return this._attrs.id || ''; }
  set id(v) {
    if (this._attrs.id && this.ownerDocument) this.ownerDocument._byId.delete(this._attrs.id);
    this._attrs.id = String(v || '');
    if (this._attrs.id && this.ownerDocument) this.ownerDocument._byId.set(this._attrs.id, this);
  }
  get className() { return this.classList.toString(); }
  set className(v) { this.classList = new MiniClassList(this, String(v || '')); }
  get firstElementChild() { return this.children.find((c) => c.nodeType === 1) || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get options() { return this.children.filter((c) => c.tagName === 'OPTION'); }
  get textContent() {
    if (this.nodeType === 3) return this._text;
    if (this.children.length > 0) return this.children.map((c) => c.textContent).join('');
    if (this._innerHTML) return this._innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return this._text;
  }
  set textContent(v) {
    this.children = [];
    this.childNodes = this.children;
    this._innerHTML = '';
    this._text = String(v == null ? '' : v);
  }
  get innerHTML() {
    const childHtml = this.children.length ? this.children.map((c) => c.outerHTML || c.textContent).join('') : '';
    if (this._innerHTML || childHtml) return (this._innerHTML || '') + childHtml;
    return this._text;
  }
  set innerHTML(v) {
    this._innerHTML = String(v == null ? '' : v);
    this._text = '';
    this.children = [];
    this.childNodes = this.children;
    // Register any id="..." created inside innerHTML so getElementById finds dynamically rendered elements!
    if (this.ownerDocument) {
      const re = /<([a-zA-Z0-9-]+)\b([^>]*?)\bid=["']([^"']+)["']([^>]*)>/g;
      let m;
      while ((m = re.exec(this._innerHTML)) !== null) {
        const tag = m[1];
        const id = m[3];
        const attrStr = (m[2] || '') + ' ' + (m[4] || '');
        if (!this.ownerDocument._byId.has(id)) {
          const el = new MiniNode(tag, this.ownerDocument);
          el.id = id;
          const cls = attrStr.match(/\bclass=["']([^"']*)["']/);
          if (cls) el.className = cls[1];
          this.ownerDocument._byId.set(id, el);
        }
      }
    }
  }
  get outerHTML() {
    if (this.nodeType === 3) return this._text;
    return `<${this.tagName.toLowerCase()}>${this.innerHTML}</${this.tagName.toLowerCase()}>`;
  }
  setAttribute(k, v) {
    this._attrs[k] = String(v);
    if (k === 'id') this.id = v;
    if (k === 'class') this.className = v;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
  appendChild(child) {
    if (child.nodeType === 11) {
      child.children.slice().forEach((c) => this.appendChild(c));
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  prepend(child) {
    child.parentNode = this;
    this.children.unshift(child);
    return child;
  }
  insertBefore(child, ref) {
    child.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  insertAdjacentHTML(_pos, html) {
    this._innerHTML = (this._innerHTML || '') + String(html || '');
    // Trigger id registration
    const prev = this._innerHTML;
    this.innerHTML = prev;
  }
  remove() {
    if (this.parentNode) {
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    }
    if (this.id && this.ownerDocument) this.ownerDocument._byId.delete(this.id);
  }
  replaceChild(newChild, oldChild) {
    const i = this.children.indexOf(oldChild);
    if (i >= 0) {
      newChild.parentNode = this;
      this.children[i] = newChild;
    }
    return oldChild;
  }
  normalize() {}
  addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); }
  removeEventListener(ev, fn) {
    if (this._listeners[ev]) this._listeners[ev] = this._listeners[ev].filter((f) => f !== fn);
  }
  click() { (this._listeners.click || []).forEach((fn) => fn({ target: this, preventDefault() {} })); }
  focus() {}
  blur() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, left: 0, width: 640, height: 100 }; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const s = String(sel || '').trim();
    if (s.startsWith('#')) {
      const hit = this.ownerDocument && this.ownerDocument._byId.get(s.slice(1));
      return hit ? [hit] : [];
    }
    const clsMatch = s.startsWith('.') ? s.slice(1) : null;
    const walk = (node) => {
      for (const c of node.children) {
        if (clsMatch && c.classList && c.classList.contains(clsMatch)) out.push(c);
        else if (!clsMatch && c.tagName && c.tagName.toLowerCase() === s.toLowerCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function buildLiveDocumentFromIndexHtml(html) {
  const doc = {
    readyState: 'complete',
    _byId: new Map(),
    _listeners: {},
    fullscreenElement: null,
    createElement(tag) { return new MiniNode(tag, doc); },
    createTextNode(txt) { const n = new MiniNode('#text', doc); n._text = String(txt || ''); return n; },
    createDocumentFragment() { return new MiniNode('#fragment', doc); },
    getElementById(id) { return doc._byId.get(String(id)) || null; },
    querySelector(sel) {
      if (sel.startsWith('#')) return doc.getElementById(sel.slice(1));
      return doc.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      if (sel.startsWith('#')) {
        const x = doc.getElementById(sel.slice(1));
        return x ? [x] : [];
      }
      const out = [];
      const clsMatch = sel.startsWith('.') ? sel.slice(1) : null;
      if (clsMatch) {
        for (const el of doc._byId.values()) {
          if (el.classList.contains(clsMatch)) out.push(el);
        }
      }
      return out;
    },
    addEventListener(ev, fn) { (doc._listeners[ev] = doc._listeners[ev] || []).push(fn); },
    createTreeWalker() { return { nextNode: () => false, currentNode: null }; },
    exitFullscreen: async () => {}
  };
  doc.documentElement = new MiniNode('html', doc);
  doc.head = new MiniNode('head', doc);
  doc.body = new MiniNode('body', doc);

  // Parse all elements with id="..." from real index.html
  const tagRe = /<([a-zA-Z0-9-]+)\b([^>]*?)>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1];
    const attrs = m[2] || '';
    const idM = attrs.match(/\bid=["']([^"']+)["']/);
    if (!idM) continue;
    const id = idM[1];
    if (doc._byId.has(id)) continue;
    const el = new MiniNode(tag, doc);
    el.id = id;
    const clsM = attrs.match(/\bclass=["']([^"']*)["']/);
    if (clsM) el.className = clsM[1];
    const valM = attrs.match(/\bvalue=["']([^"']*)["']/);
    if (valM) el.value = valM[1];
    doc.body.appendChild(el);
  }
  return doc;
}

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

function bootProductionApp() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const doc = buildLiveDocumentFromIndexHtml(html);
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  const scrollHistory = [];
  const activeIntervals = [];
  const activeTimeouts = [];

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setInterval: (fn, ms) => { const h = { fn, ms }; activeIntervals.push(h); return h; },
    clearInterval: () => {},
    setTimeout: (fn, ms) => {
      if (ms <= 200) { try { fn(); } catch (e) {} }
      const h = { fn, ms }; activeTimeouts.push(h); return h;
    },
    clearTimeout: () => {},
    requestAnimationFrame: (fn) => { try { fn(); } catch (e) {} return 1; },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map, Promise,
    Uint8Array, TextEncoder, TextDecoder, atob, btoa, Blob, URL, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN, isFinite,
    crypto: webcrypto,
    localStorage,
    sessionStorage,
    document: doc,
    innerWidth: 1024,
    innerHeight: 800,
    scrollY: 0,
    scrollTo: (arg) => {
      const y = typeof arg === 'object' ? (arg.top || 0) : (Number(arg) || 0);
      sandbox.scrollY = y;
      scrollHistory.push(y);
    },
    history: { pushState() {}, replaceState() {} },
    location: { protocol: 'https:', host: 'example.github.io', hostname: 'example.github.io', pathname: '/PR-SLST-EDUCATION/', search: '', hash: '', origin: 'https://example.github.io', reload() {}, replace() {} },
    navigator: { userAgent: 'Mozilla/5.0 Android', deviceMemory: 4, hardwareConcurrency: 4, onLine: true, clipboard: { writeText: async () => {} } },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    alert() {},
    confirm: () => true,
    prompt: () => null,
    speechSynthesis: { cancel() {}, speak() {}, getVoices: () => [] },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    AudioContext: undefined
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);

  const loadOrder = [
    'app.js',
    'v15_content_pack.js',
    'v18_exam_hit_pack.js',
    'v19_rank_decider_pack.js',
    'enterprise/content_shield.js',
    'v24_question_setter_pack.js',
    'v13_upgrade.js',
    'v14_genius_trainer.js',
    'v20_ultra_design.js',
    'enterprise/core.js',
    'v22_security_pack.js',
    'enterprise/security.js',
    'enterprise/ebook_reader.js'
  ];

  const bootErrors = [];
  for (const rel of loadOrder) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    try {
      vm.runInContext(code, sandbox, { filename: rel });
    } catch (err) {
      bootErrors.push(`${rel}: ${err.message}`);
    }
  }

  return { sb: sandbox, doc, scrollHistory, bootErrors };
}

/* ==================== Execute All 12 End-to-End User Scenarios ==================== */
console.log('=== WBSLST Education Pro v23 — End-to-End (E2E) Workflow Suite ===\n');

const { sb, doc, scrollHistory, bootErrors } = bootProductionApp();
const results = [];

async function scenario(num, title, fn) {
  try {
    const visibleProof = await fn();
    results.push({ num, title, pass: true, proof: visibleProof });
    console.log(`  [PASS] #${num} ${title}\n         Visible result -> ${visibleProof}`);
  } catch (err) {
    results.push({ num, title, pass: false, err: err.message });
    console.error(`  [FAIL] #${num} ${title}: ${err.message}`);
  }
}

// 1. Open application
await scenario(1, 'Open application', () => {
  assert.equal(bootErrors.length, 0, 'Boot errors: ' + bootErrors.join('; '));
  const home = doc.getElementById('home-view');
  const kpiPool = doc.getElementById('dash-kpi-pool');
  const bento = doc.getElementById('v18-exam-hit-bar');
  assert.ok(home && !home.classList.contains('hidden'), 'Home view must be visible on launch');
  assert.ok(kpiPool && kpiPool.textContent.trim().length > 0, 'KPI pool counter must be visible');
  assert.ok(bento && bento.innerHTML.includes('Bento Vault'), 'Bento Vault must render on Home');
  return `Home visible, KPI Pool = "${kpiPool.textContent.trim()}", Bento Vault rendered, 0 boot errors`;
});

// 2. Navigate between sections
await scenario(2, 'Navigate between sections', () => {
  const visited = [];
  for (const [mode, viewId] of [['practice', 'workspace-view'], ['notes', 'notes-view'], ['stats', 'stats-view'], ['settings', 'settings-view'], ['home', 'home-view']]) {
    sb.switchMode(mode);
    const active = doc.getElementById(viewId);
    assert.ok(active && !active.classList.contains('hidden'), `${viewId} should be visible after switchMode('${mode}')`);
    visited.push(`${mode}→#${viewId}(visible)`);
  }
  return visited.join(', ');
});

// 3. Search study materials
await scenario(3, 'Search study materials', () => {
  sb.openGlobalSearch();
  const modal = doc.getElementById('global-search-modal');
  assert.ok(modal && !modal.classList.contains('hidden'), 'Global search modal must open');
  sb.runGlobalSearch('প্লেটো');
  const out = doc.getElementById('global-search-results');
  assert.ok(out && out.innerHTML.includes('প্লেটো') && out.innerHTML.length > 200, 'Search results must show matching Plato study cards');
  const matchCount = (out.innerHTML.match(/প্লেটো/g) || []).length;
  sb.closeGlobalSearch();
  return `Query "প্লেটো" rendered ${matchCount} visible occurrences (${out.innerHTML.length} chars HTML)`;
});

// 4. Open an MCQ test
await scenario(4, 'Open an MCQ test', () => {
  sb.startNewMockAndOpen();
  const quizView = doc.getElementById('workspace-view');
  const qText = doc.getElementById('q-text');
  const st = vm.runInContext('state', sb);
  assert.ok(quizView && !quizView.classList.contains('hidden'), 'Quiz/Mock view must be visible');
  assert.equal(st.mock.active, true);
  assert.equal(st.mock.qIds.length, 60);
  assert.ok(qText && qText.textContent.trim().length > 5, 'Question 1 text must be visibly rendered');
  return `60-MCQ Mock active, visible Q1: "${qText.textContent.trim().slice(0, 65)}..."`;
});

// 5. Answer questions
await scenario(5, 'Answer questions', () => {
  const st = vm.runInContext('state', sb);
  const map = vm.runInContext('ALL_MOCK_MAP', sb);
  // Answer 10 questions realistically: 7 correct, 3 wrong
  for (let i = 0; i < 10; i++) {
    const qid = st.mock.qIds[i];
    const q = map.get(qid);
    assert.ok(q, `Question ${qid} must exist in ALL_MOCK_MAP`);
    const chosen = i < 7 ? q.a : ((q.a + 1) % 4);
    st.mock.answers[qid] = chosen;
  }
  sb.saveState();
  sb.renderAll();
  const answeredCount = Object.keys(st.mock.answers).length;
  assert.equal(answeredCount, 10);
  return `Answered ${answeredCount}/60 questions (7 correct, 3 incorrect) persisted to state`;
});

// 6. Submit the test
await scenario(6, 'Submit the test', () => {
  sb.submitMock();
  const st = vm.runInContext('state', sb);
  assert.equal(st.mock.active, false);
  assert.equal(st.mock.submitted, true);
  return `Mock submitted cleanly (active=false, submitted=true)`;
});

// 7. Review results
await scenario(7, 'Review results', () => {
  const scoreEl = doc.getElementById('mock-score-text');
  const subEl = doc.getElementById('mock-score-sub');
  const bdEl = doc.getElementById('mock-unit-breakdown');
  assert.equal(scoreEl.textContent.trim(), '7 / 60');
  assert.ok(subEl.textContent.includes('12%'), 'Expected 12% accuracy in result subtitle');
  assert.ok(bdEl.children.length > 0, 'Category breakdown cards must be rendered');
  return `Visible score="${scoreEl.textContent.trim()}", accuracy="${subEl.textContent.slice(0, 26)}", ${bdEl.children.length} breakdown cards`;
});

// 8. Save bookmarks
await scenario(8, 'Save bookmarks', () => {
  sb.switchMode('practice');
  sb.toggleBookmark();
  const st = vm.runInContext('state', sb);
  assert.ok(Object.keys(st.bookmarks).length >= 1, 'Practice MCQ bookmark must be saved');

  sb.switchMode('notes');
  sb.selectNotesUnit(2);
  sb.scrollY = 900;
  const bm = sb.WBSLSTEbook.addBookmark();
  const bmList = doc.getElementById('ent-bm-list');
  assert.ok(bmList && bmList.innerHTML.includes('ইউনিট 2'), 'eBook bookmark chip must be visible in #ent-bm-list');
  return `MCQ bookmarks=${Object.keys(st.bookmarks).length}, visible eBook chip: "🔖 ${bm.label}"`;
});

// 9. Create notes (realistic Bengali text + XSS payload check)
await scenario(9, 'Create notes', () => {
  // 9A. Personal Study Note
  doc.getElementById('pn-unit').value = 'ইউনিট I';
  doc.getElementById('pn-title').value = 'ভাববাদ ও প্লেটো <script>alert(1)</script>';
  doc.getElementById('pn-body').value = 'প্লেটোর রিপাবলিক গ্রন্থে আদর্শ রাষ্ট্র ও শিক্ষার দর্শন আলোচিত হয়েছে।';
  sb.addPersonalNote();
  const pnList = doc.getElementById('pn-list');
  assert.ok(pnList.innerHTML.includes('ভাববাদ ও প্লেটো'), 'Personal note title must render visibly');
  assert.ok(!pnList.innerHTML.includes('<script>'), 'XSS script tag must be escaped in personal notes');

  // 9B. Custom Coaching Note
  doc.getElementById('cn-title').value = 'ভাইগটস্কি ZPD নোটস <img src=x onerror=alert(2)>';
  doc.getElementById('cn-source').value = 'ক্লাস লেকচার';
  doc.getElementById('cn-body').value = 'Scaffolding হলো সাময়িক সহায়তা।';
  sb.addCustomNote();
  const cnList = doc.getElementById('custom-notes-list');
  assert.ok(cnList.innerHTML.includes('ভাইগটস্কি ZPD নোটস'), 'Custom note must render visibly');
  assert.ok(!cnList.innerHTML.includes('<img src=x'), 'XSS img tag must be escaped in custom notes');
  return `Personal & Custom notes rendered visibly in #pn-list & #custom-notes-list with XSS tags escaped`;
});

// 10. Open an eBook
await scenario(10, 'Open an eBook', () => {
  sb.switchMode('notes');
  sb.selectNotesUnit(2);
  const notesView = doc.getElementById('notes-view');
  const content = doc.getElementById('notes-content');
  assert.ok(!notesView.classList.contains('hidden'), '#notes-view must be visible');
  assert.equal(doc.getElementById('notes-unit-select').value, '2');
  assert.ok(content && content.textContent.trim().length > 500, 'Unit 2 eBook chapter content must be visible');
  return `Unit 2 eBook open & visible (${content.textContent.trim().length} chars of Bengali textbook content)`;
});

// 11. Restore reading progress
await scenario(11, 'Restore reading progress', () => {
  sb.scrollY = 1450;
  sb.WBSLSTEbook.saveCurrentChapterProgress();
  const badge = doc.getElementById('ent-unit-pct-badge');
  assert.ok(badge && badge.textContent.includes('% পড়া'), 'Reading % badge must update visibly');

  // Simulate user reopening later at top of page
  sb.scrollY = 0;
  const restored = sb.WBSLSTEbook.restoreLast(2);
  assert.equal(restored, true);
  assert.equal(sb.scrollY, 1450, 'scrollY must be restored to 1450px');
  return `Saved & restored Unit 2 scrollY=1450px, visible badge="${badge.textContent}"`;
});

// 12. Export a backup (with realistic user data + API key scrub + restore round-trip)
await scenario(12, 'Export a backup', async () => {
  sb.WBSLSTSecurity.setSessionGeminiKey(['AIza', 'SyFakeSessionKeyMustNeverExport99999'].join(''));
  const backup = await sb.v22CreateSignedBackupObject();
  assert.equal(backup.schema, 'wbslst_signed_backup_v22');
  assert.match(backup.checksum, /^[a-f0-9]{64}$/, 'Must have 64-char SHA-256 checksum');
  const raw = JSON.stringify(backup);
  assert.ok(raw.includes('ভাববাদ ও প্লেটো'), 'Backup must contain saved personal notes');
  assert.ok(raw.includes('wbslst_ebook_pro_progress_v1'), 'Backup must contain eBook reading progress & bookmarks');
  assert.ok(!raw.includes(['AIza', 'SyFakeSessionKeyMustNeverExport99999'].join('')), 'Backup must NEVER leak Gemini API key');

  // Wipe localStorage and verify signed restore brings everything back
  sb.localStorage.clear();
  const res = await sb.v22VerifyAndRestoreBackup(raw);
  assert.equal(res.ok, true);
  assert.ok(res.restored >= 4, `Expected >=4 stores restored, got ${res.restored}`);
  assert.ok(sb.localStorage.getItem('wbslst_personal_notes_v1').includes('ভাববাদ ও প্লেটো'));
  assert.ok(sb.localStorage.getItem('wbslst_ebook_pro_progress_v1').includes('1450'));
  return `SHA-256 signed backup (${raw.length} bytes, ${res.restored} stores, 0 API-key leak) exported & verified via clean restore`;
});

const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;
console.log(`\nE2E WORKFLOW SUMMARY: ${passed}/${results.length} scenarios passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
