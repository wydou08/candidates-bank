import * as store from './store.js';
import { parseFile, extractFields } from './parse.js';
import { seedDemo } from './demo.js';
import {
  RETENTION, SOURCES, LOOKING_FOR, CANDIDATE_STATUS, STAGES, CRITERIA,
  label, slugify, newId, blankCandidate, monthsSince, today, APP,
} from './schema.js';

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => new Date().toISOString();
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const state = {
  folder: '', user: null, users: [], cands: [], notices: [],
  q: '', source: '', stage: '', looking: '', unseenOnly: false, showArchive: false,
  sort: { key: 'dateSubmitted', dir: -1 },
  queue: [], batchDefaults: {}, previewUrl: null, viewToken: 0,
  selecting: false, selected: new Set(), demo: false,
};

/* ================= helpers ================= */
const options = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${k === (v ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const members = () => state.users.filter(u => !u.former);
const initials = n => n.split(/\s+/).filter(w => /^\p{L}/u.test(w)).map(w => w[0]).join('').toUpperCase().slice(0, 3);
const dirOf = c => (c.archivedAt ? 'archive' : 'candidates');

function scorerAvg(s) {
  const v = CRITERIA.map(c => s?.[c.key]).filter(x => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
function scoresFor(id) {
  return state.users.map(u => ({ user: u, s: u.scores?.[id] })).filter(x => x.s && scorerAvg(x.s) != null);
}
function overall(id) {
  const all = scoresFor(id);
  return all.length ? all.reduce((a, x) => a + scorerAvg(x.s), 0) / all.length : null;
}
async function saveUser(u = state.user) {
  await store.writeJSON('_users', `${u.slug}.json`, u);
}
function revokePreview() {
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  state.previewUrl = null;
}

/* ================= start ================= */
async function startDemo() {
  app.innerHTML = '<p class="muted">Loading demo candidates…</p>';
  if (location.hash !== '#demo') history.replaceState(null, '', '#demo');   // a reload restarts the demo
  try {
    state.demo = true;
    state.folder = await store.connectDemo();
    await seedDemo(CRITERIA);
    await loadAll();
    chooseUser();
  } catch (e) {
    app.innerHTML = `<div class="card narrow"><h1>Demo unavailable</h1><p class="err">${esc(e.message)}</p></div>`;
  }
}

async function start() {
  if (location.hash === '#demo') return startDemo();
  if (!('showDirectoryPicker' in window)) {
    app.innerHTML = `
      <div class="card narrow">
        <h1>This browser can't open folders</h1>
        <p>Real use needs Google Chrome or Microsoft Edge, which let a web page open a folder on your computer.
        In Brave, turn it on at <code>brave://flags/#file-system-access-api</code>, then relaunch.
        Firefox and Safari don't support it yet.</p>
        <p>You can still try everything with fictional candidates:</p>
        <button class="primary" id="demo">Try the demo</button>
      </div>`;
    document.getElementById('demo').onclick = startDemo;
    return;
  }
  const saved = await store.savedFolder();
  app.innerHTML = `
    <div class="card narrow">
      <h1>Welcome</h1>
      <p>Open your team's data folder to start. It can be any folder on this computer, including one synced from
      SharePoint, OneDrive, Google Drive or Dropbox. First time? Pick an <b>empty</b> folder and the bank is set up in it.
      Your browser will ask for permission to edit it.</p>
      ${saved ? `<button class="primary" id="reconnect">Open "${esc(saved.name)}"</button>` : ''}
      <button ${saved ? '' : 'class="primary"'} id="pick">${saved ? 'Choose another folder' : 'Choose data folder'}</button>
      <p class="err" id="err"></p>
      <p class="muted small">Just looking? <a href="#demo" id="demo">Try the demo</a> with fictional candidates. Nothing is saved.</p>
    </div>`;
  document.getElementById('demo').onclick = e => { e.preventDefault(); startDemo(); };
  const go = async h => {
    try { state.folder = await store.connect(h); await loadAll(); chooseUser(); }
    catch (e) { if (e.name !== 'AbortError') document.getElementById('err').textContent = e.message; }
  };
  document.getElementById('pick').onclick = async () => {
    try { await go(await window.showDirectoryPicker({ id: 'recruitment', mode: 'readwrite' })); }
    catch (e) { if (e.name !== 'AbortError') document.getElementById('err').textContent = e.message; }
  };
  if (saved) document.getElementById('reconnect').onclick = () => go(saved);
}

async function loadAll() {
  state.notices = [];
  const u = await store.listJSON('_users');
  state.users = u.items.sort((a, b) => a.name.localeCompare(b.name));
  if (state.user) state.user = state.users.find(x => x.slug === state.user.slug) || state.user;

  const a = await store.listJSON('candidates');
  const b = await store.listJSON('archive');
  const problems = [...u.problems, ...a.problems, ...b.problems];
  if (problems.length) state.notices.push(`Couldn't read ${problems.length} file(s): ${problems.join(', ')}. They may be mid-sync or conflict copies made by your sync service.`);

  // Retention: archive after RETENTION.activeMonths, delete after activeMonths + archiveMonths.
  let archived = 0, deleted = 0;
  for (const c of a.items) {
    const m = monthsSince(c.dateSubmitted);
    if (m != null && m >= RETENTION.activeMonths) {
      c.archivedAt = now();
      await store.writeJSON('archive', `${c.id}.json`, c);
      await store.remove('candidates', `${c.id}.json`);
      archived++;
    }
  }
  const keep = [];
  for (const c of [...a.items, ...b.items]) {
    const m = monthsSince(c.dateSubmitted);
    if (c.archivedAt && m != null && m >= RETENTION.activeMonths + RETENTION.archiveMonths) {
      await deleteCandidateFiles(c);
      deleted++;
    } else keep.push(c);
  }
  state.cands = keep;
  if (archived) state.notices.push(`Moved ${archived} candidate(s) older than ${RETENTION.activeMonths} months to the archive.`);
  if (deleted) state.notices.push(`Deleted ${deleted} archived candidate(s) past the retention period.`);
}

async function deleteCandidateFiles(c) {
  await store.remove(dirOf(c), `${c.id}.json`);
  if (c.resumeFile) await store.remove('resumes', c.resumeFile.split('/')[1]);
}

/* ================= who are you ================= */
function chooseUser() {
  app.classList.remove('fill');
  const remembered = state.demo ? null : ls.get('rdb.user');
  const found = state.users.find(u => u.slug === remembered);
  if (found) { state.user = found; return renderBank(); }
  app.innerHTML = `
    <div class="card narrow">
      <h1>Who are you?</h1>
      <p>${state.demo ? 'Demo: pick a fictional member, or add yourself below. Alex and Sam have already scored a few candidates.' : 'Pick your name. This browser will remember it.'}</p>
      <div class="who">${members().map(u => `<button data-slug="${esc(u.slug)}">${esc(u.name)}</button>`).join('') || '<p class="muted">No members yet.</p>'}</div>
      <h2>I'm new</h2>
      <form id="newUser" class="row"><input name="name" placeholder="First and last name" required><button class="primary">Add me</button></form>
      <p class="err" id="err"></p>
    </div>`;
  app.querySelectorAll('.who button').forEach(b => b.onclick = () => setUser(state.users.find(u => u.slug === b.dataset.slug)));
  document.getElementById('newUser').onsubmit = async e => {
    e.preventDefault();
    const name = new FormData(e.target).get('name').trim().replace(/\s+/g, ' ');
    const slug = slugify(name);
    const existing = state.users.find(u => u.slug === slug);
    if (existing) return setUser(existing);
    const u = { name, slug, former: false, createdAt: now(), seen: {}, scores: {} };
    try { await saveUser(u); state.users.push(u); setUser(u); }
    catch (err) { document.getElementById('err').textContent = err.message; }
  };
}
function setUser(u) {
  state.user = u;
  u.seen ||= {}; u.scores ||= {};
  if (!state.demo) ls.set('rdb.user', u.slug);
  renderBank();
}

/* ================= data bank ================= */
function visible() {
  const q = state.q.trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];
  const rows = state.cands.filter(c =>
    (!!c.archivedAt === state.showArchive) &&
    (!state.source || c.source === state.source) &&
    (!state.stage || (state.stage === 'none' ? !c.stage : c.stage === state.stage)) &&
    (!state.looking || c.lookingFor === state.looking) &&
    (!state.unseenOnly || !state.user.seen[c.id]) &&
    (!terms.length || (() => {
      const hay = [c.name, c.email, c.school, c.program, c.sourceDetail, c.notes, c.receivedBy, (c.skills || []).join(' '), c.resumeText]
        .join(' ').toLowerCase();
      return terms.every(t => hay.includes(t));
    })()));
  const { key, dir } = state.sort;
  // Score sorts only use scores you're allowed to see (ones you've scored too); the rest go last.
  const val = c => key === 'score' ? (state.user.scores[c.id] ? overall(c.id) : null)
    : key === 'stage' ? (STAGES.findIndex(([k]) => k === c.stage) || null)
    : key === 'source' ? label(SOURCES, c.source)
    : key === 'lookingFor' ? (c.lookingFor ? label(LOOKING_FOR, c.lookingFor) : null)
    : c[key];
  const empty = v => v == null || v === '' || v === -1;
  return rows.sort((a, b) => {
    const x = val(a), y = val(b);
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;   // blanks always last
    const r = typeof x === 'number' && typeof y === 'number' ? x - y
      : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true });
    return r * dir;
  });
}

function scoreCell(c) {
  const n = scoresFor(c.id).length;
  if (state.user.scores[c.id]) {
    const v = overall(c.id);
    return `<span class="scorecell">${starBar(v)} <b>${v.toFixed(1)}</b> <span class="muted">(${n})</span></span>`;
  }
  return n ? `<span class="muted" title="Score this candidate yourself to see the others">hidden (${n})</span>` : '';
}

/* Read-only star display, rounded to the nearest half star. */
function starBar(v) {
  const pct = Math.round(Math.max(0, Math.min(5, v)) * 2) / 2 * 20;
  return `<span class="starbar" title="${v.toFixed(2)} / 5"><span class="fill" style="width:${pct}%"></span></span>`;
}

const SORT_ASC_FIRST = ['name', 'school', 'source', 'lookingFor'];

function renderBank() {
  state.viewToken++;
  revokePreview();
  app.classList.remove('fill');
  const rows = visible();
  const unseen = state.cands.filter(c => !c.archivedAt && !state.user.seen[c.id]).length;
  const sel = state.selected;
  for (const id of [...sel]) if (!rows.some(c => c.id === id)) sel.delete(id); // drop rows filtered away
  const allChecked = rows.length > 0 && rows.every(c => sel.has(c.id));
  const th = (key, text) => {
    const on = state.sort.key === key;
    return `<th data-sort="${key}" class="sortable${on ? ' sorted' : ''}" title="Sort by ${text.toLowerCase()}">${text}<span class="arrow">${on ? (state.sort.dir > 0 ? '▲' : '▼') : '↕'}</span></th>`;
  };
  const tools = state.selecting
    ? `<span class="selcount">${sel.size} selected</span>
       <button id="selSeen"${sel.size ? '' : ' disabled'}>Mark as seen</button>
       <button id="selUnseen"${sel.size ? '' : ' disabled'}>Mark as unseen</button>
       <button id="selCancel">Done</button>`
    : `<button id="selStart"${rows.length ? '' : ' disabled'}>Select</button>
       <button id="markAll"${unseen ? '' : ' disabled'}>Mark all as seen</button>`;

  app.innerHTML = `
    <header class="bar">
      <h2 class="section">Candidates</h2>
      <span class="muted">${esc(state.folder)} · ${esc(state.user.name)} <a href="#" id="switchUser">switch</a> · <a href="#" id="membersLink">members</a></span>
      <span class="grow"></span>
      <label class="button primary">+ Add resumes<input type="file" id="addFiles" accept=".pdf,image/*" multiple hidden></label>
    </header>
    ${state.demo ? `<div class="notice warn"><b>Demo mode:</b> fictional candidates, kept in this browser tab only. Add, score or delete freely; reloading the page resets everything. <a href="./">Leave demo</a></div>` : ''}
    ${state.notices.map(n => `<div class="notice">${esc(n)}</div>`).join('')}
    <div class="filters">
      <input id="q" placeholder="Search name, school, skills, resume text…" value="${esc(state.q)}">
      <select id="fSource"><option value="">All sources</option>${options(SOURCES, state.source)}</select>
      <select id="fStage"><option value="">All stages</option><option value="none"${state.stage === 'none' ? ' selected' : ''}>No stage yet</option>${options(STAGES.slice(1), state.stage)}</select>
      <select id="fLooking"><option value="">Internship or full-time</option>${options(LOOKING_FOR.slice(1), state.looking)}</select>
      <label><input type="checkbox" id="fUnseen"${state.unseenOnly ? ' checked' : ''}> Unseen by me (${unseen})</label>
      <label><input type="checkbox" id="fArchive"${state.showArchive ? ' checked' : ''}> Archive</label>
    </div>
    <div class="tablebar">
      <span class="muted">${rows.length} candidate(s)${state.showArchive ? ' in the archive' : ''} · click a column header to sort · drop resume files anywhere to add them</span>
      <span class="grow"></span>${tools}
    </div>
    <table class="bank${state.selecting ? ' selecting' : ''}">
      <thead><tr><th class="c0">${state.selecting ? `<input type="checkbox" id="selAll"${allChecked ? ' checked' : ''} title="Select all shown">` : ''}</th>${th('name', 'Name')}${th('school', 'School / program')}${th('gradYear', 'Grad')}${th('lookingFor', 'Looking for')}${th('source', 'Source')}${th('dateSubmitted', 'Submitted')}${th('stage', 'Stage')}${th('score', 'Score')}<th>Seen by</th></tr></thead>
      <tbody>${rows.map(c => {
        const seenBy = state.users.filter(u => u.seen?.[c.id]).map(u => initials(u.name)).join(', ');
        const mark = state.selecting
          ? `<input type="checkbox" class="rowcheck"${sel.has(c.id) ? ' checked' : ''} aria-label="Select ${esc(c.name)}">`
          : (state.user.seen[c.id] ? '' : '<span class="dot" title="Not seen by you yet"></span>');
        return `<tr data-id="${esc(c.id)}" class="${state.user.seen[c.id] ? '' : 'unseen'}${sel.has(c.id) ? ' picked' : ''}">
          <td class="c0">${mark}</td>
          <td>${esc(c.name || '(no name)')}${c.stage === 'hired' ? ' <span class="tag hired">Hired</span>' : ''}</td>
          <td>${esc(c.school)}${c.program ? `<div class="muted small">${esc(c.program)}</div>` : ''}</td>
          <td>${esc(c.gradYear ?? '')}</td>
          <td>${esc(label(LOOKING_FOR, c.lookingFor))}</td>
          <td>${esc(label(SOURCES, c.source))}${c.sourceDetail ? `<div class="muted small">${esc(c.sourceDetail)}</div>` : ''}</td>
          <td>${esc(c.dateSubmitted)}</td>
          <td>${esc(label(STAGES, c.stage))}</td>
          <td>${scoreCell(c)}</td>
          <td class="muted">${esc(seenBy)}</td></tr>`;
      }).join('') || `<tr><td colspan="10" class="empty">No candidates match.</td></tr>`}</tbody>
    </table>`;

  const rerender = () => renderBank();
  const q = document.getElementById('q');
  q.oninput = () => { state.q = q.value; const pos = q.selectionStart; renderBank(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); };
  document.getElementById('fSource').onchange = e => { state.source = e.target.value; rerender(); };
  document.getElementById('fStage').onchange = e => { state.stage = e.target.value; rerender(); };
  document.getElementById('fLooking').onchange = e => { state.looking = e.target.value; rerender(); };
  document.getElementById('fUnseen').onchange = e => { state.unseenOnly = e.target.checked; rerender(); };
  document.getElementById('fArchive').onchange = e => { state.showArchive = e.target.checked; rerender(); };
  document.getElementById('switchUser').onclick = e => { e.preventDefault(); if (!state.demo) ls.set('rdb.user', ''); state.user = null; chooseUser(); };
  document.getElementById('membersLink').onclick = e => { e.preventDefault(); renderMembers(); };
  document.getElementById('addFiles').onchange = e => { enqueue([...e.target.files]); };

  const markSeen = async (ids, seen) => {
    const t = now();
    for (const id of ids) seen ? (state.user.seen[id] ||= t) : delete state.user.seen[id];
    await saveUser();
  };
  if (state.selecting) {
    const done = () => { state.selecting = false; sel.clear(); rerender(); };
    document.getElementById('selSeen').onclick = async () => { await markSeen(sel, true); done(); };
    document.getElementById('selUnseen').onclick = async () => { await markSeen(sel, false); done(); };
    document.getElementById('selCancel').onclick = done;
    document.getElementById('selAll').onchange = e => { rows.forEach(c => (e.target.checked ? sel.add(c.id) : sel.delete(c.id))); rerender(); };
  } else {
    document.getElementById('selStart').onclick = () => { state.selecting = true; rerender(); };
    document.getElementById('markAll').onclick = async () => { await markSeen(state.cands.filter(c => !c.archivedAt).map(c => c.id), true); rerender(); };
  }

  app.querySelectorAll('th[data-sort]').forEach(h => h.onclick = () => {
    const key = h.dataset.sort;
    state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : (SORT_ASC_FIRST.includes(key) ? 1 : -1) };
    rerender();
  });
  app.querySelectorAll('tr[data-id]').forEach(r => r.onclick = e => {
    const id = r.dataset.id;
    if (state.selecting) {
      sel.has(id) ? sel.delete(id) : sel.add(id);
      return rerender();
    }
    openEdit(state.cands.find(c => c.id === id));
  });
}

/* page-wide drop zone (only acts on the bank view) */
document.addEventListener('dragover', e => { if (document.querySelector('.bank')) { e.preventDefault(); document.body.classList.add('dropping'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', e => {
  document.body.classList.remove('dropping');
  if (!document.querySelector('.bank')) return;
  e.preventDefault();
  enqueue([...e.dataTransfer.files]);
});

/* ================= members ================= */
function renderMembers() {
  app.classList.remove('fill');
  app.innerHTML = `
    <div class="card narrow">
      <h1>Members</h1>
      <p>Former members are hidden from the name picker. Their history (seen, scores) is kept.</p>
      <table>${state.users.map(u => `<tr><td>${esc(u.name)}</td><td><label><input type="checkbox" data-slug="${esc(u.slug)}"${u.former ? ' checked' : ''}> Former member</label></td></tr>`).join('')}</table>
      <p><button id="back">Back</button></p>
    </div>`;
  app.querySelectorAll('input[data-slug]').forEach(cb => cb.onchange = async () => {
    const u = state.users.find(x => x.slug === cb.dataset.slug);
    u.former = cb.checked;
    await saveUser(u);
  });
  document.getElementById('back').onclick = renderBank;
}

/* ================= import queue ================= */
/* Copy a picked file into memory right away. Files in a cloud-synced folder (OneDrive, Google Drive…) can be
   touched by the sync client after they're picked, and the browser then refuses to read the original again. */
async function snapshot(f) {
  const buf = await f.arrayBuffer();
  const type = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : '');
  return new File([buf], f.name, { type, lastModified: f.lastModified });
}

async function enqueue(files) {
  const ok = files.filter(f => /\.pdf$/i.test(f.name) || f.type.startsWith('image/'));
  if (!ok.length) return;
  const snaps = [], failed = [];
  for (const f of ok) {
    try { snaps.push(await snapshot(f)); } catch { failed.push(f.name); }
  }
  if (failed.length) {
    state.notices.push(`Couldn't read ${failed.join(', ')}. If it's in a synced folder, wait a few seconds for it to finish syncing, then add it again.`);
    if (!snaps.length && !document.querySelector('.review')) return renderBank();
  }
  state.queue.push(...snaps);
  if (!document.querySelector('.review')) nextInQueue();
}
function nextInQueue() {
  state.viewToken++;
  const file = state.queue.shift();
  if (!file) return renderBank();
  openImport(file);
}

async function openImport(file) {
  const token = ++state.viewToken;
  revokePreview();
  state.previewUrl = URL.createObjectURL(file);
  const rec = { ...blankCandidate(), ...state.batchDefaults };
  rec.receivedBy ||= state.user.name;
  renderReview(rec, { mode: 'import', file, status: 'Reading resume…' });
  try {
    const p = await parseFile(file, msg => setStatus(msg));
    if (token !== state.viewToken) return; // user skipped or left while it was reading
    Object.assign(rec, extractFields(p.text, p.hint), { resumeText: p.text, parse: { method: p.method, confidence: p.confidence } });
    renderReview(rec, {
      mode: 'import', file,
      status: p.method === 'ocr'
        ? `Scanned document, read with OCR (confidence ${p.confidence}%). Check the fields carefully.`
        : 'Read from the PDF text. Check the fields, then save.',
    });
  } catch (e) {
    if (token !== state.viewToken) return;
    renderReview(rec, { mode: 'import', file, status: `Couldn't read this file automatically (${e.message}). Fill in the fields by hand.`, warn: true });
  }
}

async function openEdit(c) {
  const token = ++state.viewToken;
  revokePreview();
  let url = null;
  try { url = URL.createObjectURL(await store.readBlob(c.resumeFile)); } catch { /* file missing */ }
  if (token !== state.viewToken) { if (url) URL.revokeObjectURL(url); return; }
  state.previewUrl = url;
  if (!state.user.seen[c.id]) { state.user.seen[c.id] = now(); saveUser().catch(() => {}); }
  renderReview({ ...c, skills: [...(c.skills || [])] }, { mode: 'edit', original: c });
}

function setStatus(msg) {
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
}

/* ================= review / edit form ================= */
function duplicatesOf(rec) {
  const email = (rec.email || '').trim().toLowerCase();
  const slug = rec.name ? slugify(rec.name) : '';
  return state.cands.filter(c => c.id !== rec.id &&
    ((email && (c.email || '').toLowerCase() === email) || (slug && slugify(c.name) === slug)));
}
function dupHtml(rec) {
  const d = duplicatesOf(rec);
  return d.length ? `<div class="notice warn"><b>Possible duplicate:</b> ${d.map(c =>
    `${esc(c.name)} — submitted ${esc(c.dateSubmitted)} via ${esc(label(SOURCES, c.source))}${c.archivedAt ? ' (archived)' : ''}`).join('; ')}</div>` : '';
}

function starCaption(c, n) {
  const [a1, a3, a5] = c.anchors;
  return ({ 1: a1, 2: `between “${a1}” and “${a3}”`, 3: a3, 4: `between “${a3}” and “${a5}”`, 5: a5 })[n] || 'Not scored';
}

function renderReview(rec, ctx) {
  const isImport = ctx.mode === 'import';
  app.classList.add('fill');
  const mine = state.user.scores[rec.id] || {};
  const others = rec.id && state.user.scores[rec.id] ? scoresFor(rec.id).filter(x => x.user.slug !== state.user.slug) : [];
  const hiddenCount = rec.id && !state.user.scores[rec.id] ? scoresFor(rec.id).length : 0;
  const f = (name, text, type = 'text', attrs = '') =>
    `<label>${text}<input name="${name}" type="${type}" value="${esc(rec[name] ?? '')}" ${attrs}></label>`;
  const sel = (name, text, list, attrs = '') =>
    `<label>${text}<select name="${name}" ${attrs}>${options(list, rec[name])}</select></label>`;
  const preview = !state.previewUrl ? '<p class="muted pad">Resume file not found.</p>'
    : (ctx.file ? ctx.file.type.startsWith('image/') : /\.(png|jpe?g)$/i.test(rec.resumeFile))
      ? `<img src="${state.previewUrl}" alt="Resume">` : `<iframe src="${state.previewUrl}" title="Resume"></iframe>`;

  app.innerHTML = `
    <div class="review">
      <header class="bar">
        <h2 class="section">${isImport ? `Add resume${state.queue.length ? ` <span class="muted">(${state.queue.length} more waiting)</span>` : ''}` : esc(rec.name || 'Candidate')}</h2>
        <span class="muted">${isImport ? esc(ctx.file.name) : `${rec.archivedAt ? 'Archived · ' : ''}added ${esc((rec.createdAt || '').slice(0, 10))} by ${esc(rec.createdBy)}`}</span>
      </header>
      <div class="split">
        <div class="preview">${preview}</div>
        <form id="rf" class="pane" autocomplete="off">
          <div class="pane-body">
            ${ctx.status ? `<div id="status" class="notice${ctx.warn ? ' warn' : ''}">${esc(ctx.status)}</div>` : ''}
            <div id="dups">${dupHtml(rec)}</div>

            <section class="group">
              <div class="group-head"><h3>From the resume</h3><span class="muted small">${isImport ? 'Filled in automatically. Check against the resume.' : 'Candidate details'}</span></div>
              <div class="grid">
                ${f('name', 'Name *', 'text', 'required')}${f('email', 'Email', 'email')}
                ${f('phone', 'Phone')}${f('linkedin', 'LinkedIn')}
                ${f('github', 'GitHub')}${f('school', 'School')}
                ${f('program', 'Program')}${f('gradYear', 'Grad year', 'number', 'min="1990" max="2100"')}
              </div>
              <label>Skills <span class="muted">(comma-separated)</span><input name="skills" value="${esc((rec.skills || []).join(', '))}"></label>
              <div class="grid">
                ${sel('lookingFor', 'Looking for', LOOKING_FOR)}${sel('candidateStatus', 'Status', CANDIDATE_STATUS)}
              </div>
              <details><summary>Extracted text</summary><pre class="raw">${esc(rec.resumeText || '(none)')}</pre></details>
            </section>

            <section class="group scoring">
              <div class="group-head"><h3>Your scores</h3><span class="muted small">Optional · click a star again to clear it</span></div>
              ${CRITERIA.map(c => `
                <div class="crit" data-key="${c.key}">
                  <span class="crit-label">${esc(c.label)}</span>
                  <span class="stars" role="radiogroup" aria-label="${esc(c.label)}">${[1, 2, 3, 4, 5].map(n =>
                    `<button type="button" class="star" data-n="${n}" aria-label="${n} of 5">★</button>`).join('')}</span>
                  <span class="crit-caption muted small"></span>
                  <input type="hidden" name="score_${c.key}" value="${mine[c.key] ?? ''}">
                </div>`).join('')}
              ${hiddenCount ? `<p class="muted">${hiddenCount} other score(s) hidden until you save yours.</p>` : ''}
              ${others.length ? `<table class="scores"><tr><th>Scorer</th>${CRITERIA.map(c => `<th>${esc(c.label)}</th>`).join('')}<th>Average</th></tr>
                ${others.map(({ user, s }) => `<tr><td>${esc(user.name)}${user.name === rec.receivedBy ? ' <span class="tag">received it</span>' : ''}</td>${CRITERIA.map(c => `<td>${s[c.key] ?? ''}</td>`).join('')}<td>${starBar(scorerAvg(s))} ${scorerAvg(s).toFixed(1)}</td></tr>`).join('')}</table>` : ''}
            </section>

            <section class="group committee">
              <div class="group-head"><h3>Committee</h3><span class="muted small">Our information, not from the resume</span></div>
              <div class="grid">
                <label>Source *<select name="source" required><option value="">Choose…</option>${options(SOURCES, rec.source)}</select></label>
                ${f('sourceDetail', 'Source detail', 'text', 'placeholder="e.g. Spring career fair"')}
                ${f('dateSubmitted', 'Date submitted *', 'date', 'required')}
                <label>Received by<select name="receivedBy">${options([['', '—'], ...state.users.map(u => [u.name, u.name + (u.former ? ' (former)' : '')])], rec.receivedBy)}</select></label>
              </div>
              ${sel('stage', 'Stage', STAGES)}
              <label>Notes <span class="muted">(impressions from meeting them go here, not in the score)</span><textarea name="notes" rows="3">${esc(rec.notes)}</textarea></label>
            </section>
            <p class="err" id="err"></p>
          </div>
          <div class="actions">
            <button class="primary" type="submit">${isImport ? (state.queue.length ? 'Save & next' : 'Save') : 'Save changes'}</button>
            ${isImport ? `<button type="button" id="skip">Skip this file</button>` : `<button type="button" id="back">Back</button>`}
            <span class="grow"></span>
            ${isImport ? `<button type="button" id="cancelAll">Cancel${state.queue.length ? ' all' : ''}</button>` : `<button type="button" class="danger" id="del">Delete candidate</button>`}
          </div>
        </form>
      </div>
    </div>`;

  // Star pickers
  app.querySelectorAll('.crit').forEach(row => {
    const c = CRITERIA.find(x => x.key === row.dataset.key);
    const input = row.querySelector('input');
    const stars = [...row.querySelectorAll('.star')];
    const cap = row.querySelector('.crit-caption');
    const paint = n => {
      stars.forEach(s => s.classList.toggle('on', +s.dataset.n <= n));
      cap.textContent = n ? `${n} · ${starCaption(c, n)}` : 'Not scored';
    };
    paint(+input.value || 0);
    stars.forEach(s => {
      s.onmouseenter = () => paint(+s.dataset.n);
      s.onclick = () => { input.value = +input.value === +s.dataset.n ? '' : s.dataset.n; paint(+input.value || 0); };
    });
    row.querySelector('.stars').onmouseleave = () => paint(+input.value || 0);
  });

  const form = document.getElementById('rf');
  const refreshDups = () => { document.getElementById('dups').innerHTML = dupHtml({ ...rec, name: form.elements.namedItem('name').value, email: form.elements.namedItem('email').value }); };
  form.elements.namedItem('name').addEventListener('change', refreshDups);
  form.elements.namedItem('email').addEventListener('change', refreshDups);
  form.onsubmit = e => { e.preventDefault(); save(rec, ctx, form); };
  if (isImport) {
    // Changing the source clears a detail that was only carried over from the previous file.
    form.elements.namedItem('source').addEventListener('change', () => {
      const d = form.elements.namedItem('sourceDetail');
      if (d.value && d.value === state.batchDefaults.sourceDetail) d.value = '';
    });
    document.getElementById('skip').onclick = nextInQueue;
    document.getElementById('cancelAll').onclick = () => { state.queue = []; renderBank(); };
  } else {
    document.getElementById('back').onclick = renderBank;
    document.getElementById('del').onclick = () => removeCandidate(rec);
  }
}

function readForm(form, base) {
  const fd = new FormData(form);
  const rec = { ...base };
  for (const k of ['name', 'email', 'phone', 'linkedin', 'github', 'school', 'program', 'lookingFor', 'candidateStatus',
    'source', 'sourceDetail', 'dateSubmitted', 'receivedBy', 'stage', 'notes']) rec[k] = String(fd.get(k) ?? '').trim();
  const gy = parseInt(fd.get('gradYear'), 10);
  rec.gradYear = Number.isFinite(gy) ? gy : null;
  rec.skills = String(fd.get('skills') || '').split(',').map(s => s.trim()).filter(Boolean);
  const scores = {};
  for (const c of CRITERIA) { const v = parseInt(fd.get('score_' + c.key), 10); if (v) scores[c.key] = v; }
  return { rec, scores };
}

async function save(base, ctx, form) {
  const err = document.getElementById('err');
  const btns = form.querySelectorAll('button');
  btns.forEach(b => (b.disabled = true));
  try {
    const { rec, scores } = readForm(form, base);
    const t = now();
    if (ctx.mode === 'import') {
      rec.id = newId(rec.name, rec.dateSubmitted);
      const ext = (ctx.file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.pdf').toLowerCase();
      rec.resumeFile = `resumes/${rec.id}${ext}`;
      rec.createdAt = t; rec.createdBy = state.user.name;
      await store.writeBlob('resumes', `${rec.id}${ext}`, ctx.file);
      state.batchDefaults = { source: rec.source, sourceDetail: rec.sourceDetail, dateSubmitted: rec.dateSubmitted, receivedBy: rec.receivedBy, lookingFor: rec.lookingFor };
    } else {
      // Someone else may have saved this candidate since it was opened.
      try {
        const fresh = await store.readJSON(dirOf(ctx.original), `${rec.id}.json`);
        if (fresh.updatedAt !== ctx.original.updatedAt &&
            !confirm(`${fresh.updatedBy || 'Someone'} changed this candidate since you opened it. Save anyway and replace their changes?`)) {
          btns.forEach(b => (b.disabled = false)); return;
        }
      } catch { /* file gone or unreadable: just write */ }
    }
    rec.updatedAt = t; rec.updatedBy = state.user.name;
    await store.writeJSON(dirOf(rec), `${rec.id}.json`, rec);

    state.user.seen[rec.id] ||= t;
    if (Object.keys(scores).length) state.user.scores[rec.id] = { ...scores, at: t };
    else delete state.user.scores[rec.id];
    await saveUser();

    const i = state.cands.findIndex(c => c.id === rec.id);
    if (i >= 0) state.cands[i] = rec; else state.cands.push(rec);
    ctx.mode === 'import' ? nextInQueue() : renderBank();
  } catch (e) {
    err.textContent = e.name === 'NotReadableError' || e.name === 'NoModificationAllowedError'
      ? 'Could not save: your sync service is busy with this file or folder. Wait a few seconds and click Save again.'
      : 'Could not save: ' + e.message;
    btns.forEach(b => (b.disabled = false));
  }
}

async function removeCandidate(c) {
  if (!confirm(`Delete ${c.name || 'this candidate'} and their resume file? It can't be undone here (your sync service's recycle bin may still have a copy).`)) return;
  try {
    await deleteCandidateFiles(c);
    state.cands = state.cands.filter(x => x.id !== c.id);
    renderBank();
  } catch (e) { document.getElementById('err').textContent = 'Could not delete: ' + e.message; }
}

/* ================= branding + privacy page ================= */
document.title = `${APP.title} — ${APP.subtitle}`;
document.getElementById('appTitle').textContent = APP.title;
document.getElementById('appSubtitle').textContent = APP.subtitle;
document.getElementById('footText').textContent = APP.footer;

async function renderPrivacy() {
  state.viewToken++;
  app.classList.remove('fill');
  revokePreview();
  const back = () => (state.user ? renderBank() : start());
  const shell = inner => {
    app.innerHTML = `<div class="card prose"><button class="closex" id="closeP" aria-label="Close">×</button>${inner}<p><button id="back">Back</button></p></div>`;
    document.getElementById('closeP').onclick = back;
    document.getElementById('back').onclick = back;
  };
  // A team's own statement wins over the built-in page.
  if (APP.privacyPage) {
    try {
      const r = await fetch(APP.privacyPage, { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      return shell(await r.text());
    } catch { /* fall back to the built-in page */ }
  }
  const { activeMonths: a, archiveMonths: b } = RETENTION;
  shell(`
      <h1>Privacy &amp; retention</h1>
      <p class="muted">How this tool handles candidates' personal information, written with ${esc(APP.privacyLaws)} in mind.
      This page describes how the tool is set up; it is not legal advice.${APP.privacyReviewed ? ` ${esc(APP.privacyReviewed)}.` : ''}</p>

      <h2>What we collect and why</h2>
      <p>Resumes candidates give us (at career fairs, by email, LinkedIn, referrals, job portals or HR), and the details on them:
      contact information, education, experience and skills. Committee members add their own notes and scores.
      The only purpose is recruiting for current and future internship and full-time postings.</p>

      <h2>Where it is stored</h2>
      <ul>
        <li>All candidate data and resume files live in the team's <b>own folder</b> (for example a restricted SharePoint or Google Drive folder). This web app contains code only, no candidate data.</li>
        <li>Resumes are read and parsed <b>inside your browser</b>, including OCR for scanned resumes. No resume content is sent to any outside service.
          The browser only downloads the reading libraries (PDF.js, Tesseract) from a public CDN.</li>
        <li>Nothing about candidates is kept in the browser itself. Only your name and the folder location are remembered.</li>
      </ul>

      <h2>Who can access it</h2>
      <p>Only current committee members, through the folder's sharing permissions. When someone leaves the committee, their
      access to the folder is removed by its owner. Their past notes and scores remain, attributed to them.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li><b>${a} months</b> after the date submitted, a candidate moves to the archive.</li>
        <li><b>${a + b} months</b> after the date submitted, the candidate record and resume file are <b>deleted automatically</b>
          the next time anyone opens the app. Deleted files may then sit in your storage's recycle bin before permanent removal.</li>
        <li>Hired candidates follow the same rule. Their employee file is handled by HR, not here.</li>
      </ul>

      <h2>Candidates' rights</h2>
      <p>Candidates can ask what we hold about them, have it corrected, or have it removed. Any committee member can do this from the candidate's page
      (edit fields, or <b>Delete candidate</b>, which removes the record and the resume file).</p>

      <h2>Telling candidates</h2>
      <p>At collection (kiosk, email reply), candidates are told that their resume is kept for up to ${a + b} months for current and future postings,
      and how to ask for removal.</p>

      <h2>Questions or incidents</h2>
      <p>Contact ${esc(APP.privacyContact)}. If candidate data may have been exposed (wrong person given access, files shared by mistake), report it right away.</p>

`);
}
document.getElementById('privacyLink').onclick = e => { e.preventDefault(); renderPrivacy(); };

start();
