// app.js — واجهة «تحميل كيرا»
import { searchAll, fetchFile, resolveArchiveFile, resolveUrl, looksLikeUrl } from './sources.js';

const KEY_STORE = 'kira.download.keys';

const state = {
  q: '', type: 'image', source: 'all',
  items: [], selected: new Set(), loading: false, ctrl: null,
  keys: loadKeys()
};

function loadKeys() {
  try { return JSON.parse(localStorage.getItem(KEY_STORE) || '{}'); } catch { return {}; }
}
function saveKeys(k) {
  state.keys = k;
  try { localStorage.setItem(KEY_STORE, JSON.stringify(k)); } catch {}
}

const $ = (s, r = document) => r.querySelector(s);
const grid = $('#results');
const statusEl = $('#status');
const selbar = $('#selbar');

const esc = (s = '') => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const fmtSize = b => {
  if (!b) return '';
  const u = ['بايت', 'ك.ب', 'م.ب', 'ج.ب'];
  let i = 0, n = b;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};

const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const errLabel = e => (e.code === 'http 429' ? `${e.name} (حد الطلبات)` : e.name);

function setStatus(html, kind = '') {
  statusEl.className = `status wrap ${kind}`;
  statusEl.innerHTML = html;
}

function skeleton(n = 8) {
  grid.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'card sk';
    d.innerHTML = '<div class="thumb"></div><div class="body"><div class="ln"></div><div class="ln short"></div></div>';
    grid.appendChild(d);
  }
}

function card(it) {
  const el = document.createElement('article');
  el.className = 'card';
  el.dataset.id = it.id;
  const meta = [];
  if (it.width && it.height) meta.push(`${it.width}×${it.height}`);
  if (it.size) meta.push(fmtSize(it.size));
  if (it.duration) meta.push(fmtDur(it.duration));

  el.innerHTML = `
    <div class="thumb">
      <img loading="lazy" src="${esc(it.thumbUrl)}" alt="${esc(it.title)}" referrerpolicy="no-referrer">
      <span class="badge">${esc(it.sourceLabel)}</span>
      <button class="pick" type="button" aria-label="اختيار للتحميل" aria-pressed="false">✓</button>
    </div>
    <div class="body">
      <h3 title="${esc(it.title)}">${esc(it.title)}</h3>
      <p class="by">${esc(it.author)}</p>
      <div class="tags">
        <span class="tag lic">${esc(it.license)}</span>
        ${meta.length ? `<span class="tag meta">${esc(meta.join(' · '))}</span>` : ''}
      </div>
      <div class="acts">
        <button class="btn small primary dl" type="button">تحميل</button>
        ${it.pageUrl ? `<a class="src" href="${esc(it.pageUrl)}" target="_blank" rel="noopener noreferrer">صفحة المصدر</a>` : ''}
      </div>
    </div>`;

  const img = el.querySelector('img');
  img.addEventListener('error', () => {
    el.querySelector('.thumb').classList.add('noimg');
    img.remove();
  });

  el.querySelector('.dl').addEventListener('click', e => save(it, e.currentTarget));
  el.querySelector('.pick').addEventListener('click', e => togglePick(it.id, e.currentTarget));
  if (state.selected.has(it.id)) markPicked(el, true);
  return el;
}

function markPicked(el, on) {
  el.classList.toggle('is-picked', on);
  el.querySelector('.pick').setAttribute('aria-pressed', String(on));
}

function togglePick(id, btn) {
  const el = btn.closest('.card');
  if (state.selected.has(id)) { state.selected.delete(id); markPicked(el, false); }
  else { state.selected.add(id); markPicked(el, true); }
  renderSelbar();
}

function renderSelbar() {
  const n = state.selected.size;
  selbar.hidden = n === 0;
  $('#selcount').textContent = n === 1 ? 'عنصر واحد محدد' : `${n} عناصر محددة`;
}

function saveBlob(buffer, contentType, filename) {
  const blob = new Blob([buffer], { type: contentType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function openInTab(it) {
  let url = it.fileUrl;
  try { if (!url && it.needsResolve) url = (await resolveArchiveFile(it, state.type)).fileUrl; } catch {}
  if (url) window.open(url, '_blank', 'noopener');
  return url;
}

async function save(it, btn) {
  const old = btn.textContent;
  // الملفات الكبيرة: نفتحها بدل ما نحمّلها في ذاكرة المتصفح
  if (it.size && it.size > 60 * 1024 * 1024) {
    await openInTab(it);
    toast('الملف كبير (أكتر من ٦٠ م.ب) ففتحناه في تبويب. اضغط تحميل من المتصفح هناك.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'جارٍ التحميل…';
  try {
    const { buffer, contentType, filename } = await fetchFile(it, { type: state.type });
    saveBlob(buffer, contentType, filename);
    btn.textContent = 'تم ✓';
    setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 2200);
  } catch {
    await openInTab(it);
    btn.textContent = 'افتح في تبويب';
    btn.disabled = false;
    toast('المصدر ده مش بيسمح بالتحميل المباشر من المتصفح، ففتحناه في تبويب — احفظه من هناك.');
    setTimeout(() => { btn.textContent = old; }, 2600);
  }
}

let toastT;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 4500);
}

function renderItems(items, note) {
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  items.forEach(it => frag.appendChild(card(it)));
  grid.appendChild(frag);
  if (note) setStatus(note);
}

let gen = 0;

async function run(input) {
  if (state.loading) state.ctrl?.abort();
  const my = ++gen;               // كل بحث له رقم؛ النتيجة القديمة متكتبش فوق الجديدة
  const raw = String(input || '').trim();
  state.q = raw;
  state.selected.clear();
  renderSelbar();
  if (!raw) { grid.innerHTML = ''; setStatus(''); return; }

  state.loading = true;
  state.ctrl = new AbortController();
  const t0 = performance.now();

  try {
    // لينك؟ نحلّه بدل ما نبحث
    if (looksLikeUrl(raw)) {
      skeleton(2);
      setStatus('<span class="spin"></span> بندوّر على الملف في اللينك…');
      try {
        const items = await resolveUrl(raw, { type: state.type, keys: state.keys });
        if (my !== gen) return;
        state.items = items;
        renderItems(items, `<b>${items.length}</b> ملف من اللينك · ${((performance.now() - t0) / 1000).toFixed(1)} ثانية`);
      } catch (e) {
        if (my !== gen) return;
        state.items = [];
        grid.innerHTML = '';
        setStatus(`${esc(e.message)}`, 'warn');
      }
      return;
    }

    skeleton();
    setStatus('<span class="spin"></span> بندوّر في المصادر…');
    const { items, errors } = await searchAll({
      q: raw, type: state.type, source: state.source, keys: state.keys
    });
    if (my !== gen) return;
    state.items = items;

    if (!items.length) {
      grid.innerHTML = '';
      const why = errors.length
        ? `<br><span class="warn-txt">مصادر ماردّتش: ${errors.map(errLabel).join(' و ')}</span>`
        : '';
      setStatus(`مفيش نتايج للبحث ده. جرّب كلمة تانية أو نوع تاني.${why}`, 'warn');
      return;
    }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const srcs = new Set(items.map(i => i.sourceLabel)).size;
    renderItems(items, `<b>${items.length}</b> نتيجة من ${srcs} مصدر · ${secs} ثانية` +
      (errors.length ? ` · <span class="warn-txt">تعذّر: ${errors.map(errLabel).join(' و ')}</span>` : ''));
  } finally {
    state.loading = false;
  }
}

// ---------- أحداث ----------
$('#searchForm').addEventListener('submit', e => {
  e.preventDefault();
  run($('#q').value);
});

document.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-type]').forEach(x => x.classList.toggle('is-on', x === b));
  state.type = b.dataset.type;
  if (state.q) run(state.q);
}));

document.querySelectorAll('[data-source]').forEach(b => b.addEventListener('click', () => {
  const src = b.dataset.source;
  if (src === 'pexels' && !state.keys.pexels) {
    toast('بيكسلز محتاج مفتاح مجاني خاص بيك. اضغط «المفاتيح» وحطه.');
    openKeys();
    return;
  }
  document.querySelectorAll('[data-source]').forEach(x => x.classList.toggle('is-on', x === b));
  state.source = src;
  if (state.q) run(state.q);
}));

document.querySelectorAll('[data-try]').forEach(b => b.addEventListener('click', () => {
  $('#q').value = b.dataset.try;
  run(b.dataset.try);
}));

$('#selClear').addEventListener('click', () => {
  state.selected.clear();
  document.querySelectorAll('.card.is-picked').forEach(el => markPicked(el, false));
  renderSelbar();
});

$('#selDownload').addEventListener('click', async e => {
  const btn = e.currentTarget;
  const ids = [...state.selected];
  btn.disabled = true;
  let done = 0;
  for (const id of ids) {
    const it = state.items.find(x => x.id === id);
    if (!it) continue;
    btn.textContent = `بينزّل ${++done} من ${ids.length}…`;
    try {
      const { buffer, contentType, filename } = await fetchFile(it, { type: state.type });
      saveBlob(buffer, contentType, filename);
    } catch {}
    await new Promise(r => setTimeout(r, 450));
  }
  btn.textContent = 'تحميل المحدد';
  btn.disabled = false;
  state.selected.clear();
  document.querySelectorAll('.card.is-picked').forEach(el => markPicked(el, false));
  renderSelbar();
  toast('خلص تحميل المحدد. لو المتصفح سأل عن السماح بتحميل أكتر من ملف، وافق.');
});

// ---------- المفاتيح ----------
function openKeys() {
  $('#keyBox').hidden = false;
  $('#pexelsKey').value = state.keys.pexels || '';
  $('#pexelsKey').focus();
}
$('#keysBtn').addEventListener('click', () => {
  $('#keyBox').hidden ? openKeys() : ($('#keyBox').hidden = true);
});
$('#keySave').addEventListener('click', () => {
  const k = $('#pexelsKey').value.trim();
  saveKeys({ ...state.keys, pexels: k });
  $('#keyBox').hidden = true;
  toast(k ? 'اتحفظ المفتاح على الجهاز ده بس.' : 'اتشال المفتاح.');
});
$('#keyClose').addEventListener('click', () => { $('#keyBox').hidden = true; });

// أول تحميل
run('القاهرة');
