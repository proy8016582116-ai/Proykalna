/* ============================================================================
 * WBSLST Education Pro — Enterprise eBook & PDF Reader Engine (v23.1)
 * Upgrades the existing eBook Reader (#notes-view) without altering navigation,
 * Home Screen, Glass UI, or any of the 10 Education Units:
 *   1. Local PDF Loading with strict %PDF- magic-byte & corruption validation
 *   2. Memory-optimized 1-page-at-a-time PDF rendering (DPR cap, renderTask
 *      cancellation, canvas zeroing, pdfDoc.destroy, Blob URL revocation)
 *   3. Chapter & PDF Page Navigation, Zoom (50%-250% + Reset), Fullscreen API
 *   4. XSS-safe DocumentFragment Search Highlighting with Prev/Next Match Jump
 *   5. Named Bookmarks & Auto-Saved Reading Progress (12th backup store)
 *   6. Last-Unit & Last-Page Restoration (by unit ID & PDF file fingerprint)
 *   7. Mobile Touch Gestures (horizontal swipe page/chapter turn + pinch zoom)
 *   8. Offline-First behavior & mandatory warning before clearing progress
 * ============================================================================ */
(function (global) {
  'use strict';

  const Core = global.WBSLSTCore;
  const PROG_KEY = 'wbslst_ebook_pro_progress_v1';
  const MAX_PDF_BYTES = 120 * 1024 * 1024; // 120 MB safety ceiling for browser RAM
  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 2.5;
  const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  function notify(msg, level) {
    if (Core && typeof Core.notify === 'function') Core.notify(msg, level);
  }

  function logEvt(type, detail) {
    if (typeof global.v22LogEvent === 'function') global.v22LogEvent(type, detail);
  }

  function esc(s) {
    return Core ? Core.escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, '');
  }

  /* ---------- 1. Persistent Progress & Bookmarks Store ---------- */
  function defaultStore() {
    return {
      version: 1,
      lastUnit: 1,
      unitProgress: {}, // { [unitId]: { y, pct, updatedAt } }
      pdfProgress: {},  // { [fingerprint]: { name, page, totalPages, zoom, updatedAt } }
      bookmarks: []     // [{ id, type:'unit'|'pdf', ref, label, page, y, pct, createdAt }]
    };
  }

  function loadStore() {
    try {
      const raw = Core ? Core.safeStorage.getJson(PROG_KEY, null, false) : JSON.parse(localStorage.getItem(PROG_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return defaultStore();
      return {
        version: 1,
        lastUnit: Math.max(1, Math.min(10, parseInt(raw.lastUnit, 10) || 1)),
        unitProgress: (raw.unitProgress && typeof raw.unitProgress === 'object') ? raw.unitProgress : {},
        pdfProgress: (raw.pdfProgress && typeof raw.pdfProgress === 'object') ? raw.pdfProgress : {},
        bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks.slice(0, 200) : []
      };
    } catch (e) {
      return defaultStore();
    }
  }

  function saveStore(store) {
    try {
      if (Core) return Core.safeStorage.setJson(PROG_KEY, store, false);
      localStorage.setItem(PROG_KEY, JSON.stringify(store));
      return true;
    } catch (e) {
      return false;
    }
  }

  function computePdfFingerprint(file) {
    if (!file) return '';
    return [
      String(file.name || 'document.pdf').slice(0, 80),
      Number(file.size || 0),
      Number(file.lastModified || 0)
    ].join('|');
  }

  /* ---------- 2. PDF File Validation (Magic Bytes & Corruption Guard) ---------- */
  function validatePdfHeaderBytes(bytes) {
    if (!bytes || bytes.length < 8) {
      return { ok: false, reason: 'ফাইলটি খালি বা অসম্পূর্ণ (কমপক্ষে ৮ বাইট প্রয়োজন)।' };
    }
    // Search first 1024 bytes for "%PDF-" (per PDF 1.7 spec Section 7.5.2)
    const limit = Math.min(bytes.length - 5, 1024);
    for (let i = 0; i <= limit; i++) {
      if (
        bytes[i] === 0x25 && // %
        bytes[i + 1] === 0x50 && // P
        bytes[i + 2] === 0x44 && // D
        bytes[i + 3] === 0x46 && // F
        bytes[i + 4] === 0x2D    // -
      ) {
        return { ok: true, offset: i };
      }
    }
    return { ok: false, reason: 'অবৈধ বা করাপ্ট PDF ফাইল (%PDF- হেডার পাওয়া যায়নি)।' };
  }

  function validatePdfFileMeta(file) {
    if (!file || typeof file !== 'object') {
      return { ok: false, reason: 'কোনো ফাইল নির্বাচন করা হয়নি।' };
    }
    const name = String(file.name || '').toLowerCase();
    const type = String(file.type || '').toLowerCase();
    const isPdfExt = name.endsWith('.pdf');
    const isPdfMime = type === 'application/pdf' || type === 'application/x-pdf' || type === '';
    if (!isPdfExt && !isPdfMime) {
      return { ok: false, reason: 'অসমর্থিত ফাইল ফরম্যাট! শুধুমাত্র .pdf ফাইল সমর্থিত।' };
    }
    if (!file.size || file.size < 8) {
      return { ok: false, reason: 'ফাইলটি খালি (0 bytes) বা ক্ষতিগ্রস্ত।' };
    }
    if (file.size > MAX_PDF_BYTES) {
      return { ok: false, reason: 'PDF ফাইলটি খুব বড় (সর্বোচ্চ 120MB অনুমোদিত)।' };
    }
    return { ok: true };
  }

  /* ---------- 3. Memory-Safe PDF Runtime State ---------- */
  const pdfState = {
    active: false,
    doc: null,
    renderTask: null,
    blobUrl: null,
    fingerprint: '',
    fileName: '',
    page: 1,
    totalPages: 0,
    zoom: 1.0,
    searchMatches: [],
    searchIdx: -1,
    fallbackMode: false
  };

  function releasePdfMemory() {
    try {
      if (pdfState.renderTask && typeof pdfState.renderTask.cancel === 'function') {
        pdfState.renderTask.cancel();
      }
    } catch (e) {}
    pdfState.renderTask = null;

    try {
      if (pdfState.doc && typeof pdfState.doc.destroy === 'function') {
        pdfState.doc.destroy();
      }
    } catch (e) {}
    pdfState.doc = null;

    if (pdfState.blobUrl) {
      try { URL.revokeObjectURL(pdfState.blobUrl); } catch (e) {}
      pdfState.blobUrl = null;
    }

    const canvas = document.getElementById('ent-pdf-canvas');
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    const iframe = document.getElementById('ent-pdf-fallback-frame');
    if (iframe) iframe.src = 'about:blank';

    pdfState.active = false;
    pdfState.fallbackMode = false;
    pdfState.totalPages = 0;
    pdfState.page = 1;
    pdfState.searchMatches = [];
    pdfState.searchIdx = -1;
  }

  let pdfJsPromise = null;
  function ensurePdfJs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise(function (resolve, reject) {
      if (typeof document === 'undefined') return reject(new Error('No DOM'));
      const sc = document.createElement('script');
      sc.src = PDFJS_CDN;
      sc.async = true;
      sc.onload = function () {
        if (global.pdfjsLib) {
          try { global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; } catch (e) {}
          resolve(global.pdfjsLib);
        } else {
          reject(new Error('pdfjsLib unavailable'));
        }
      };
      sc.onerror = function () {
        pdfJsPromise = null;
        reject(new Error('Offline or CDN blocked'));
      };
      document.head.appendChild(sc);
    });
    return pdfJsPromise;
  }

  async function renderCurrentPdfPage() {
    const canvas = document.getElementById('ent-pdf-canvas');
    const status = document.getElementById('ent-pdf-status');
    const pageInp = document.getElementById('ent-pdf-page-input');
    const totalEl = document.getElementById('ent-pdf-total-pages');
    const zoomLbl = document.getElementById('ent-pdf-zoom-lbl');
    const progFill = document.getElementById('ent-pdf-progress-fill');

    if (pageInp) pageInp.value = String(pdfState.page);
    if (totalEl) totalEl.textContent = '/ ' + (pdfState.totalPages || '?');
    if (zoomLbl) zoomLbl.textContent = Math.round(pdfState.zoom * 100) + '%';
    if (progFill && pdfState.totalPages > 0) {
      progFill.style.width = Math.round((pdfState.page / pdfState.totalPages) * 100) + '%';
    }

    if (!pdfState.doc || !canvas) return;

    // Cancel any in-flight render before starting next page
    if (pdfState.renderTask) {
      try { pdfState.renderTask.cancel(); } catch (e) {}
      pdfState.renderTask = null;
    }

    try {
      const page = await pdfState.doc.getPage(pdfState.page);
      const isLowPower = document.documentElement.classList.contains('ent-low-power');
      // Cap DPR on low-end Android to keep canvas RAM < 16MB per page
      const dpr = Math.min(global.devicePixelRatio || 1, isLowPower ? 1.25 : 1.75);
      const containerW = Math.max(280, (canvas.parentElement ? canvas.parentElement.clientWidth - 20 : 640));
      const baseVp = page.getViewport({ scale: 1 });
      const fitScale = containerW / baseVp.width;
      const effectiveScale = Math.max(0.4, fitScale * pdfState.zoom);
      const viewport = page.getViewport({ scale: effectiveScale * dpr });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = Math.floor(viewport.width / dpr) + 'px';
      canvas.style.height = Math.floor(viewport.height / dpr) + 'px';

      const ctx = canvas.getContext('2d', { alpha: false });
      const task = page.render({ canvasContext: ctx, viewport: viewport });
      pdfState.renderTask = task;
      await task.promise;
      pdfState.renderTask = null;
      if (typeof page.cleanup === 'function') page.cleanup();

      // Persist last page & zoom
      const store = loadStore();
      store.pdfProgress[pdfState.fingerprint] = {
        name: pdfState.fileName,
        page: pdfState.page,
        totalPages: pdfState.totalPages,
        zoom: pdfState.zoom,
        updatedAt: new Date().toISOString()
      };
      saveStore(store);
      if (status) {
        const pct = Math.round((pdfState.page / Math.max(1, pdfState.totalPages)) * 100);
        status.textContent = pdfState.fileName + ' • পৃষ্ঠা ' + pdfState.page + '/' + pdfState.totalPages + ' (' + pct + '%)';
      }
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      logEvt('PDF_RENDER_ERR', err && err.message ? err.message : 'Render failed');
      notify('⚠️ এই পৃষ্ঠাটি রেন্ডার করতে সমস্যা হয়েছে।', 'error');
    }
  }

  async function openLocalPdfFile(file) {
    const metaCheck = validatePdfFileMeta(file);
    if (!metaCheck.ok) {
      notify('⛔ ' + metaCheck.reason, 'error');
      logEvt('PDF_REJECTED', metaCheck.reason);
      return { ok: false, reason: metaCheck.reason };
    }

    let arrayBuf;
    try {
      arrayBuf = await file.arrayBuffer();
    } catch (e) {
      const reason = 'ফাইলটি পড়া যায়নি (সম্ভবত ক্ষতিগ্রস্ত বা অনুমোদন নেই)।';
      notify('⛔ ' + reason, 'error');
      return { ok: false, reason: reason };
    }

    const bytes = new Uint8Array(arrayBuf);
    const hdrCheck = validatePdfHeaderBytes(bytes);
    if (!hdrCheck.ok) {
      notify('⛔ ' + hdrCheck.reason, 'error');
      logEvt('PDF_CORRUPT', hdrCheck.reason);
      return { ok: false, reason: hdrCheck.reason };
    }

    releasePdfMemory();
    const fp = computePdfFingerprint(file);
    const store = loadStore();
    const prev = store.pdfProgress[fp];

    pdfState.fingerprint = fp;
    pdfState.fileName = Core ? Core.sanitizeText(file.name, 90) : String(file.name).slice(0, 90);
    pdfState.zoom = (prev && prev.zoom >= MIN_ZOOM && prev.zoom <= MAX_ZOOM) ? prev.zoom : 1.0;

    const panel = document.getElementById('ent-pdf-panel');
    const canvasWrap = document.getElementById('ent-pdf-canvas-wrap');
    const fallbackFrame = document.getElementById('ent-pdf-fallback-frame');
    if (panel) panel.classList.remove('hidden');

    try {
      const pdfjs = await ensurePdfJs();
      // Disable streaming/font-face bloat for low-RAM devices
      const loadingTask = pdfjs.getDocument({
        data: bytes,
        disableAutoFetch: true,
        disableStream: true,
        isEvalSupported: false
      });
      const doc = await loadingTask.promise;
      pdfState.doc = doc;
      pdfState.active = true;
      pdfState.fallbackMode = false;
      pdfState.totalPages = doc.numPages || 1;
      pdfState.page = (prev && prev.page >= 1 && prev.page <= pdfState.totalPages) ? prev.page : 1;

      if (canvasWrap) canvasWrap.classList.remove('hidden');
      if (fallbackFrame) fallbackFrame.classList.add('hidden');
      await renderCurrentPdfPage();
      if (prev && prev.page > 1) {
        notify('📖 শেষ পড়া পৃষ্ঠা ' + prev.page + ' থেকে শুরু হয়েছে।', 'ok');
      } else {
        notify('📄 PDF লোড হয়েছে (' + pdfState.totalPages + ' পৃষ্ঠা)।', 'ok');
      }
      return { ok: true, mode: 'pdfjs', pages: pdfState.totalPages, restoredPage: pdfState.page };
    } catch (err) {
      // Check for password-protected or structurally corrupt PDF
      const msg = String(err && err.message || '');
      if (err && (err.name === 'PasswordException' || /password/i.test(msg))) {
        releasePdfMemory();
        if (panel) panel.classList.add('hidden');
        const reason = '🔒 পাসওয়ার্ড-সুরক্ষিত PDF সমর্থিত নয়।';
        notify(reason, 'warn');
        return { ok: false, reason: reason };
      }
      if (err && (err.name === 'InvalidPDFException' || /Invalid PDF/i.test(msg))) {
        releasePdfMemory();
        if (panel) panel.classList.add('hidden');
        const reason = '⛔ PDF ফাইলটি ক্ষতিগ্রস্ত (Corrupt PDF structure)।';
        notify(reason, 'error');
        return { ok: false, reason: reason };
      }
      // Graceful offline fallback: native browser PDF viewer via revocable Blob URL
      try {
        const blob = new Blob([bytes], { type: 'application/pdf' });
        pdfState.blobUrl = URL.createObjectURL(blob);
        pdfState.active = true;
        pdfState.fallbackMode = true;
        if (canvasWrap) canvasWrap.classList.add('hidden');
        if (fallbackFrame) {
          fallbackFrame.classList.remove('hidden');
          fallbackFrame.src = pdfState.blobUrl + (prev && prev.page > 1 ? '#page=' + prev.page : '');
        }
        const status = document.getElementById('ent-pdf-status');
        if (status) status.textContent = pdfState.fileName + ' (অফলাইন নেটিভ ভিউয়ার)';
        notify('📴 অফলাইন নেটিভ PDF ভিউয়ারে খোলা হয়েছে।', 'ok');
        return { ok: true, mode: 'native-fallback' };
      } catch (e2) {
        releasePdfMemory();
        return { ok: false, reason: 'PDF খোলা যায়নি।' };
      }
    }
  }

  function gotoPdfPage(n) {
    if (!pdfState.active || !pdfState.doc) return;
    const target = Math.max(1, Math.min(pdfState.totalPages, parseInt(n, 10) || 1));
    if (target === pdfState.page) return;
    pdfState.page = target;
    renderCurrentPdfPage();
  }

  function stepPdfZoom(delta) {
    if (!pdfState.active || !pdfState.doc) return;
    const next = delta === 0 ? 1.0 : Math.round((pdfState.zoom + delta) * 100) / 100;
    pdfState.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
    renderCurrentPdfPage();
  }

  async function searchInsidePdf(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    const resEl = document.getElementById('ent-pdf-search-res');
    pdfState.searchMatches = [];
    pdfState.searchIdx = -1;
    if (!pdfState.doc || q.length < 2) {
      if (resEl) resEl.textContent = '';
      return [];
    }
    if (resEl) resEl.textContent = 'খুঁজছে...';
    const matches = [];
    // Scan pages sequentially to keep memory low
    const total = pdfState.totalPages;
    for (let p = 1; p <= total; p++) {
      try {
        const page = await pdfState.doc.getPage(p);
        const tc = await page.getTextContent();
        const text = tc.items.map(function (it) { return it.str || ''; }).join(' ').toLowerCase();
        if (typeof page.cleanup === 'function') page.cleanup();
        if (text.indexOf(q) !== -1) matches.push(p);
      } catch (e) {}
    }
    pdfState.searchMatches = matches;
    if (matches.length > 0) {
      pdfState.searchIdx = 0;
      if (resEl) resEl.textContent = '১/' + matches.length + ' পৃষ্ঠা';
      gotoPdfPage(matches[0]);
    } else {
      if (resEl) resEl.textContent = 'নেই';
    }
    return matches;
  }

  function stepPdfSearchMatch(dir) {
    if (!pdfState.searchMatches.length) return;
    pdfState.searchIdx = (pdfState.searchIdx + dir + pdfState.searchMatches.length) % pdfState.searchMatches.length;
    const resEl = document.getElementById('ent-pdf-search-res');
    if (resEl) resEl.textContent = (pdfState.searchIdx + 1) + '/' + pdfState.searchMatches.length + ' পৃষ্ঠা';
    gotoPdfPage(pdfState.searchMatches[pdfState.searchIdx]);
  }

  /* ---------- 4. XSS-Safe Chapter Search Highlighting + Match Navigation ---------- */
  let chapterMatches = [];
  let chapterMatchIdx = -1;

  function clearSafeHighlights(root) {
    if (!root) return;
    root.querySelectorAll('mark.v13-hl').forEach(function (m) {
      const parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent || ''), m);
        parent.normalize();
      }
    });
    chapterMatches = [];
    chapterMatchIdx = -1;
  }

  function safeChapterSearch(rawQuery) {
    const root = document.getElementById('notes-content');
    const cntEl = document.getElementById('v13-reader-hl-count');
    if (!root) return 0;
    clearSafeHighlights(root);
    const q = String(rawQuery || '').trim();
    if (q.length < 2) {
      if (cntEl) cntEl.textContent = '';
      return 0;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.nodeValue && n.parentNode && n.parentNode.nodeName !== 'SCRIPT' && n.parentNode.nodeName !== 'STYLE') {
        textNodes.push(n);
      }
    }
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    const marks = [];

    textNodes.forEach(function (node) {
      const val = node.nodeValue;
      re.lastIndex = 0;
      if (!re.test(val)) return;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      let m;
      while ((m = re.exec(val)) !== null) {
        if (m.index > lastIdx) {
          frag.appendChild(document.createTextNode(val.slice(lastIdx, m.index)));
        }
        const mark = document.createElement('mark');
        mark.className = 'v13-hl';
        mark.textContent = m[0];
        frag.appendChild(mark);
        marks.push(mark);
        lastIdx = m.index + m[0].length;
        if (m[0].length === 0) break;
      }
      if (lastIdx < val.length) {
        frag.appendChild(document.createTextNode(val.slice(lastIdx)));
      }
      if (node.parentNode) node.parentNode.replaceChild(frag, node);
    });

    chapterMatches = marks;
    chapterMatchIdx = marks.length > 0 ? 0 : -1;
    if (cntEl) cntEl.textContent = marks.length > 0 ? ('1/' + marks.length) : 'নেই';
    if (marks.length > 0) jumpChapterMatch(0);
    return marks.length;
  }

  function jumpChapterMatch(step) {
    if (!chapterMatches.length) return;
    if (chapterMatchIdx >= 0 && chapterMatches[chapterMatchIdx]) {
      chapterMatches[chapterMatchIdx].classList.remove('ent-hl-active');
    }
    chapterMatchIdx = (chapterMatchIdx + step + chapterMatches.length) % chapterMatches.length;
    const active = chapterMatches[chapterMatchIdx];
    if (active) {
      active.classList.add('ent-hl-active');
      if (typeof active.scrollIntoView === 'function') {
        active.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    const cntEl = document.getElementById('v13-reader-hl-count');
    if (cntEl) cntEl.textContent = (chapterMatchIdx + 1) + '/' + chapterMatches.length;
  }

  /* ---------- 5. Fullscreen, Bookmarks & Safe Progress Protection ---------- */
  function toggleReaderFullscreen() {
    const view = document.getElementById('notes-view');
    if (!view) return;
    try {
      if (!document.fullscreenElement) {
        if (view.requestFullscreen) {
          view.requestFullscreen().catch(function () {
            if (typeof global.v13ReaderFocus === 'function') global.v13ReaderFocus();
          });
        } else if (typeof global.v13ReaderFocus === 'function') {
          global.v13ReaderFocus();
        }
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
    } catch (e) {
      if (typeof global.v13ReaderFocus === 'function') global.v13ReaderFocus();
    }
  }

  function addReaderBookmark() {
    const store = loadStore();
    let bm;
    if (pdfState.active) {
      const pct = pdfState.totalPages > 0 ? Math.round((pdfState.page / pdfState.totalPages) * 100) : 0;
      bm = {
        id: 'bm_' + Date.now(),
        type: 'pdf',
        ref: pdfState.fingerprint,
        label: pdfState.fileName + ' (পৃষ্ঠা ' + pdfState.page + ')',
        page: pdfState.page,
        y: 0,
        pct: pct,
        createdAt: new Date().toISOString()
      };
    } else {
      const sel = document.getElementById('notes-unit-select');
      const unit = parseInt(sel ? sel.value : '1', 10) || 1;
      const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.round(window.scrollY || 0);
      const pct = Math.max(0, Math.min(100, Math.round((y / docH) * 100)));
      bm = {
        id: 'bm_' + Date.now(),
        type: 'unit',
        ref: String(unit),
        label: 'ইউনিট ' + unit + ' (' + pct + '%)',
        page: unit,
        y: y,
        pct: pct,
        createdAt: new Date().toISOString()
      };
    }
    store.bookmarks.unshift(bm);
    if (store.bookmarks.length > 100) store.bookmarks.length = 100;
    saveStore(store);
    renderBookmarksBar();
    notify('🔖 বুকমার্ক সেভ হয়েছে: ' + bm.label, 'ok');
    return bm;
  }

  function jumpToBookmark(bmId) {
    const store = loadStore();
    const bm = store.bookmarks.find(function (x) { return x.id === bmId; });
    if (!bm) return;
    if (bm.type === 'pdf') {
      if (pdfState.active && pdfState.fingerprint === bm.ref) {
        gotoPdfPage(bm.page);
      } else {
        notify('📄 এই বুকমার্কের PDF ফাইলটি আগে খুলুন: ' + bm.label, 'warn');
      }
      return;
    }
    const unit = parseInt(bm.ref, 10) || 1;
    if (typeof global.selectNotesUnit === 'function') global.selectNotesUnit(unit);
    setTimeout(function () {
      window.scrollTo({ top: bm.y || 0, behavior: 'smooth' });
      notify('↩ ' + bm.label + '-এ ফিরে যাওয়া হয়েছে।', 'ok');
    }, 120);
  }

  function clearProgressWithWarning(confirmFn) {
    const asker = typeof confirmFn === 'function' ? confirmFn : (typeof global.confirm === 'function' ? global.confirm.bind(global) : null);
    const confirmed = asker ? asker('⚠️ সতর্কতা: আপনি কি নিশ্চিত যে সব সংরক্ষিত রিডিং প্রোগ্রেস ও বুকমার্ক মুছতে চান? (আগে অটো-স্ন্যাপশট সেভ করা হবে)') : false;
    if (!confirmed) {
      notify('🛡️ রিডিং প্রোগ্রেস নিরাপদ রাখা হয়েছে।', 'ok');
      return false;
    }
    if (global.WBSLSTSecurity && typeof global.WBSLSTSecurity.createEmergencySnapshot === 'function') {
      global.WBSLSTSecurity.createEmergencySnapshot();
    }
    saveStore(defaultStore());
    renderBookmarksBar();
    logEvt('READER_PROGRESS_RESET', 'User confirmed eBook progress reset after snapshot');
    notify('♻️ রিডিং প্রোগ্রেস রিসেট হয়েছে (প্রয়োজনে Settings থেকে অটো-স্ন্যাপশট রিস্টোর করা যাবে)।', 'warn');
    return true;
  }

  function renderBookmarksBar() {
    const list = document.getElementById('ent-bm-list');
    if (!list) return;
    const store = loadStore();
    if (!store.bookmarks.length) {
      list.innerHTML = '<span class="text-[11px] text-slate-400">কোনো বুকমার্ক নেই</span>';
      return;
    }
    list.innerHTML = store.bookmarks.slice(0, 8).map(function (bm) {
      return '<button type="button" onclick="WBSLSTEbook.jumpToBookmark(\'' + esc(bm.id) + '\')" class="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[10.5px] font-bold text-indigo-800 cursor-pointer hover:bg-indigo-100">🔖 ' + esc(bm.label) + '</button>';
    }).join('');
  }

  /* ---------- 6. Auto-Save Progress & Last-Page Restoration ---------- */
  function saveCurrentChapterProgress() {
    const view = document.getElementById('notes-view');
    if (!view || view.classList.contains('hidden') || pdfState.active) return;
    const sel = document.getElementById('notes-unit-select');
    const unit = parseInt(sel ? sel.value : '1', 10) || 1;
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const y = Math.round(window.scrollY || 0);
    const pct = Math.max(0, Math.min(100, Math.round((y / docH) * 100)));
    const store = loadStore();
    store.lastUnit = unit;
    store.unitProgress[String(unit)] = { y: y, pct: pct, updatedAt: new Date().toISOString() };
    saveStore(store);
    const badge = document.getElementById('ent-unit-pct-badge');
    if (badge) badge.textContent = pct + '% পড়া';
  }

  function restoreLastChapterPosition(unitId) {
    const store = loadStore();
    const targetUnit = unitId || store.lastUnit || 1;
    const prog = store.unitProgress[String(targetUnit)];
    if (prog && prog.y > 40) {
      setTimeout(function () {
        window.scrollTo({ top: prog.y, behavior: 'smooth' });
        notify('📖 ইউনিট ' + targetUnit + '-এর শেষ অবস্থান (' + prog.pct + '%) রিস্টোর হয়েছে।', 'ok');
      }, 150);
      return true;
    }
    return false;
  }

  /* ---------- 7. Mobile Touch Gestures (Swipe Navigation + Pinch Zoom) ---------- */
  function bindMobileGestures(view) {
    if (!view || view._entGesturesBound) return;
    view._entGesturesBound = true;
    let startX = 0, startY = 0, startTime = 0;
    let pinchStartDist = 0, pinchStartZoom = 1;

    view.addEventListener('touchstart', function (e) {
      if (!e.touches) return;
      if (e.touches.length === 1) {
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startTime = Date.now();
        pinchStartDist = 0;
      } else if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist = Math.hypot(dx, dy);
        pinchStartZoom = pdfState.active ? pdfState.zoom : 1;
      }
    }, { passive: true });

    view.addEventListener('touchend', function (e) {
      if (pinchStartDist > 0 && e.changedTouches && e.touches && e.touches.length < 2) {
        pinchStartDist = 0;
        return;
      }
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dt = Date.now() - startTime;
      if (dt > 550) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      // Require clear horizontal swipe (>75px & >1.8x vertical drift)
      if (Math.abs(dx) < 75 || Math.abs(dx) < Math.abs(dy) * 1.8) return;

      if (pdfState.active) {
        if (dx < 0) gotoPdfPage(pdfState.page + 1);
        else gotoPdfPage(pdfState.page - 1);
      } else {
        if (dx < 0 && typeof global.nextNotesUnit === 'function') global.nextNotesUnit();
        else if (dx > 0 && typeof global.prevNotesUnit === 'function') global.prevNotesUnit();
      }
    }, { passive: true });

    view.addEventListener('touchmove', function (e) {
      if (e.touches && e.touches.length === 2 && pinchStartDist > 20) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const ratio = Math.hypot(dx, dy) / pinchStartDist;
        if (pdfState.active && Math.abs(ratio - 1) > 0.12) {
          pdfState.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(pinchStartZoom * ratio * 100) / 100));
          pinchStartDist = Math.hypot(dx, dy);
          pinchStartZoom = pdfState.zoom;
          renderCurrentPdfPage();
        }
      }
    }, { passive: true });
  }

  /* ---------- 8. Mount Enterprise Controls into #notes-view ---------- */
  function mountEnterpriseReaderUI() {
    const view = document.getElementById('notes-view');
    if (!view || document.getElementById('ent-ebook-bar')) return;

    // Replace v13ReaderHighlight with XSS-safe DocumentFragment version
    global.v13ReaderHighlight = safeChapterSearch;

    const bar = document.createElement('div');
    bar.id = 'ent-ebook-bar';
    bar.className = 'bg-white/95 rounded-2xl border border-indigo-200 p-3 shadow-sm space-y-2.5 no-print';
    bar.innerHTML = [
      '<div class="flex flex-wrap items-center justify-between gap-2">',
      '  <div class="flex flex-wrap items-center gap-1.5">',
      '    <label class="px-2.5 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-extrabold cursor-pointer hover:bg-indigo-700">',
      '      📄 লোকাল PDF খুলুন',
      '      <input id="ent-pdf-file-input" type="file" accept=".pdf,application/pdf" aria-label="লোকাল PDF ফাইল নির্বাচন করুন" class="hidden" />',
      '    </label>',
      '    <button type="button" onclick="WBSLSTEbook.toggleFullscreen()" class="px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer" title="ফুলস্ক্রিন">⛶ ফুলস্ক্রিন</button>',
      '    <button type="button" onclick="WBSLSTEbook.addBookmark()" class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 cursor-pointer" title="বুকমার্ক সেভ">🔖 বুকমার্ক</button>',
      '    <button type="button" onclick="WBSLSTEbook.restoreLast()" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 cursor-pointer" title="শেষ অবস্থান রিস্টোর">↩ শেষ পাতা</button>',
      '    <button type="button" onclick="WBSLSTEbook.jumpChapterMatch(-1)" class="px-2 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer" aria-label="আগের সার্চ ফলাফল">▲</button>',
      '    <button type="button" onclick="WBSLSTEbook.jumpChapterMatch(1)" class="px-2 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer" aria-label="পরের সার্চ ফলাফল">▼</button>',
      '  </div>',
      '  <div class="flex items-center gap-2">',
      '    <span id="ent-unit-pct-badge" class="text-[11px] font-mono font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg">0% পড়া</span>',
      '    <button type="button" onclick="WBSLSTEbook.clearProgress()" class="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[10.5px] font-bold text-rose-700 cursor-pointer" title="রিডিং প্রোগ্রেস রিসেট (সতর্কতা সহ)">🗑️ রিসেট</button>',
      '  </div>',
      '</div>',
      '<div id="ent-bm-list" class="flex flex-wrap items-center gap-1.5"></div>',
      '<div id="ent-pdf-panel" class="hidden rounded-2xl border-2 border-indigo-200 bg-slate-50 p-3 space-y-2.5">',
      '  <div class="flex flex-wrap items-center justify-between gap-2">',
      '    <div id="ent-pdf-status" class="text-xs font-extrabold text-indigo-950 truncate">PDF রিডার</div>',
      '    <div class="flex flex-wrap items-center gap-1">',
      '      <button type="button" onclick="WBSLSTEbook.gotoPdfPage(WBSLSTEbook.getPdfState().page - 1)" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold cursor-pointer" aria-label="আগের পৃষ্ঠা">◀</button>',
      '      <input id="ent-pdf-page-input" type="number" min="1" value="1" aria-label="পৃষ্ঠা নম্বর" onchange="WBSLSTEbook.gotoPdfPage(this.value)" class="w-14 px-1.5 py-1 rounded-lg border border-slate-300 text-center text-xs font-mono font-bold bg-white" />',
      '      <span id="ent-pdf-total-pages" class="text-xs font-mono font-bold text-slate-600">/ 1</span>',
      '      <button type="button" onclick="WBSLSTEbook.gotoPdfPage(WBSLSTEbook.getPdfState().page + 1)" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold cursor-pointer" aria-label="পরের পৃষ্ঠা">▶</button>',
      '      <span class="w-px h-4 bg-slate-300 mx-0.5"></span>',
      '      <button type="button" onclick="WBSLSTEbook.stepPdfZoom(-0.2)" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold cursor-pointer" aria-label="জুম আউট">−</button>',
      '      <button type="button" onclick="WBSLSTEbook.stepPdfZoom(0)" id="ent-pdf-zoom-lbl" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-mono font-bold cursor-pointer" title="রিসেট 100%">100%</button>',
      '      <button type="button" onclick="WBSLSTEbook.stepPdfZoom(0.2)" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold cursor-pointer" aria-label="জুম ইন">+</button>',
      '      <input id="ent-pdf-search" type="search" placeholder="PDF খুঁজুন..." aria-label="PDF-এ খুঁজুন" class="w-24 sm:w-32 px-2 py-1 rounded-lg border border-slate-300 text-[11px] bg-white" />',
      '      <button type="button" onclick="WBSLSTEbook.stepPdfSearchMatch(-1)" class="px-1.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold cursor-pointer" aria-label="আগের মিল">▲</button>',
      '      <button type="button" onclick="WBSLSTEbook.stepPdfSearchMatch(1)" class="px-1.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold cursor-pointer" aria-label="পরের মিল">▼</button>',
      '      <span id="ent-pdf-search-res" class="text-[10.5px] font-bold text-indigo-700"></span>',
      '      <button type="button" onclick="WBSLSTEbook.closePdf()" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold cursor-pointer">✕ বন্ধ</button>',
      '    </div>',
      '  </div>',
      '  <div class="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden"><div id="ent-pdf-progress-fill" class="h-full bg-indigo-600 transition-all" style="width:0%"></div></div>',
      '  <div id="ent-pdf-canvas-wrap" class="w-full overflow-auto max-h-[72vh] flex justify-center bg-slate-200/70 rounded-xl p-2"><canvas id="ent-pdf-canvas" class="shadow-md rounded bg-white"></canvas></div>',
      '  <iframe id="ent-pdf-fallback-frame" title="Offline Native PDF Viewer" class="hidden w-full h-[70vh] rounded-xl border border-slate-300 bg-white"></iframe>',
      '</div>'
    ].join('\n');

    const v13Bar = document.getElementById('v13-reader-toolbar');
    if (v13Bar && v13Bar.nextSibling) view.insertBefore(bar, v13Bar.nextSibling);
    else view.prepend(bar);

    const fileInp = document.getElementById('ent-pdf-file-input');
    if (fileInp) {
      fileInp.addEventListener('change', function () {
        if (fileInp.files && fileInp.files[0]) {
          openLocalPdfFile(fileInp.files[0]);
          fileInp.value = '';
        }
      });
    }

    const pdfSearchInp = document.getElementById('ent-pdf-search');
    if (pdfSearchInp) {
      const debouncedPdfSearch = Core ? Core.debounce(searchInsidePdf, 450) : searchInsidePdf;
      pdfSearchInp.addEventListener('input', function () { debouncedPdfSearch(pdfSearchInp.value); });
    }

    // Auto-save chapter reading progress (debounced)
    const debouncedSave = Core ? Core.debounce(saveCurrentChapterProgress, 400) : saveCurrentChapterProgress;
    window.addEventListener('scroll', debouncedSave, { passive: true });
    window.addEventListener('beforeunload', releasePdfMemory);

    bindMobileGestures(view);
    renderBookmarksBar();
  }

  function closePdfViewer() {
    releasePdfMemory();
    const panel = document.getElementById('ent-pdf-panel');
    if (panel) panel.classList.add('hidden');
    notify('📄 PDF বন্ধ করে মেমরি মুক্ত করা হয়েছে।', 'ok');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountEnterpriseReaderUI);
    } else {
      mountEnterpriseReaderUI();
    }
  }

  global.WBSLSTEbook = Object.freeze({
    version: '23.1.0-ebook',
    PROG_KEY: PROG_KEY,
    validatePdfHeaderBytes: validatePdfHeaderBytes,
    validatePdfFileMeta: validatePdfFileMeta,
    computePdfFingerprint: computePdfFingerprint,
    loadStore: loadStore,
    saveStore: saveStore,
    openLocalPdfFile: openLocalPdfFile,
    closePdf: closePdfViewer,
    releasePdfMemory: releasePdfMemory,
    gotoPdfPage: gotoPdfPage,
    stepPdfZoom: stepPdfZoom,
    searchInsidePdf: searchInsidePdf,
    stepPdfSearchMatch: stepPdfSearchMatch,
    safeChapterSearch: safeChapterSearch,
    jumpChapterMatch: jumpChapterMatch,
    toggleFullscreen: toggleReaderFullscreen,
    addBookmark: addReaderBookmark,
    jumpToBookmark: jumpToBookmark,
    clearProgress: clearProgressWithWarning,
    saveCurrentChapterProgress: saveCurrentChapterProgress,
    restoreLast: restoreLastChapterPosition,
    getPdfState: function () { return Object.assign({}, pdfState); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
