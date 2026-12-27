import * as api from './api.js';
import * as Q from './queue.js';
import * as M from './model.js';
import { renderLanding } from './views/landing.js';
import { renderArea } from './views/area.js';
import { renderInbox } from './views/inbox.js';
import { renderScratch } from './views/scratch.js';
import { esc, allGroups, groupName, groupOptions, AREA_LABEL, shortDate, wherePicker } from './views/ui.js';

const TAB_KEY = { Items: 'items', Steps: 'steps', Inbox: 'inbox', Context: 'context', Quotes: 'quotes', Scratch: 'scratch' };
const KEY_OF = { Context: r => r.kind + '|' + r.key, Quotes: r => r.text };
const empty = () => ({ items: [], steps: [], inbox: [], quotes: [], context: [], scratch: [] });

const state = {
  data: Object.assign(empty(), api.loadCache() || {}),
  queue: Q.load(),
  sync: 'loading',
  lastSync: null,
  flushing: false,
  ui: { open: {}, offer: null, editing: null, scratchDate: null, scratchFocus: null, notice: '' }
};

const $ = sel => document.querySelector(sel);

// ---------- rendering ----------

// Collect { formType, formKey, fieldName, value } for every named input inside [data-form]
// elements and [data-step-input] inputs in `el`. Used to survive a full innerHTML swap.
// Only fields Cy actually changed are kept: an untouched field must show the latest saved value.
const isTouched = field => {
  if (field.type === 'hidden') return field.value !== (field.dataset.initial || '');
  if (field.tagName === 'SELECT') {
    const initial = Array.from(field.options).findIndex(o => o.defaultSelected);
    return field.selectedIndex !== Math.max(initial, 0);
  }
  return field.value !== field.defaultValue;
};
function snapshotInputs(el) {
  const inputs = [];
  el.querySelectorAll('[data-form]').forEach(form => {
    const formType = form.dataset.form;
    const formKey = form.dataset.id || form.dataset.area || '';
    M.clearDrafts(formType, formKey);
    if (form.dataset.closed) return; // saved or cancelled: nothing to carry over
    form.querySelectorAll('input, select, textarea').forEach(field => {
      if (field.name && isTouched(field)) inputs.push({ formType, formKey, fieldName: field.name, value: field.value });
    });
  });
  el.querySelectorAll('[data-step-input]').forEach(field => {
    inputs.push({ formType: 'step', formKey: field.dataset.stepInput, fieldName: '__v', value: field.value });
  });
  return inputs;
}

function restoreInputs(el, drafts) {
  el.querySelectorAll('[data-form]').forEach(form => {
    const formType = form.dataset.form;
    const formKey = form.dataset.id || form.dataset.area || '';
    form.querySelectorAll('input, select, textarea').forEach(field => {
      if (!field.name) return;
      const v = drafts[formType + '|' + formKey + '|' + field.name];
      if (v !== undefined) field.value = v;
    });
    form.querySelectorAll('[data-wp]').forEach(wp => {
      const newName = wp.querySelector('.wp-new-input').value;
      wpShow(wp, wpHidden(wp).value);
      if (newName) wpOpenNew(wp, newName);
    });
  });
  el.querySelectorAll('[data-step-input]').forEach(field => {
    const v = drafts['step|' + field.dataset.stepInput + '|__v'];
    if (v !== undefined) field.value = v;
  });
}

// Swapping the page's HTML between a press and its release makes the browser drop the click,
// so redraws that land mid-press wait for the release (at most a second).
let pointerDown = false;
let afterPress = [];
function endPress() {
  pointerDown = false;
  const waiting = afterPress;
  afterPress = [];
  waiting.forEach(fn => fn());
}
function whenReleased(fn) {
  if (!pointerDown) { fn(); return; }
  if (!afterPress.length) setTimeout(endPress, 1000);
  if (!afterPress.includes(fn)) afterPress.push(fn);
}
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
// The click fires right after the release, so wait one tick for it.
['pointerup', 'pointercancel'].forEach(type => document.addEventListener(type, () => { pointerDown = false; setTimeout(endPress, 0); }, true));

function render() {
  if (state.ui.dragging) return;
  if (pointerDown) { whenReleased(render); return; }
  const now = new Date(), today = M.todayIso(now), nowIso = api.localIso(now);
  $('#today-big').textContent = M.weekdayOf(today) + ' ' + today.slice(5, 7) + '.' + today.slice(8);
  const route = (location.hash.replace(/^#\/?/, '') || '').split('?')[0];
  // Quick Notes follows the calendar: a page left open overnight moves on to the new day.
  if (!state.ui.scratchDate || state.ui.scratchDate > today || (state.ui.scratchDate === state.ui.lastToday && state.ui.lastToday !== today)) state.ui.scratchDate = today;
  state.ui.lastToday = today;

  // If a scratch input has focus, capture its current value so typing is never lost.
  const scratchActive = document.activeElement && document.activeElement.dataset.scratchInput !== undefined;
  let scratchSnap = null;
  if (scratchActive && !route) {
    const el = document.activeElement;
    scratchSnap = { id: el.dataset.id, value: el.value, sel: el.selectionStart };
    if (el.dataset.id === '__new') el.value = ''; // prevent focusout during innerHTML from scheduling scratchCreateFirst
    state.ui.scratchFocus = { id: el.dataset.id };
  }

  const view = $('#view');

  // Capture which non-scratch input has focus so we can restore it after the redraw.
  let focusSnap = null;
  const ae = document.activeElement;
  if (ae && view.contains(ae) && !scratchActive) {
    if (ae.dataset.stepInput) {
      focusSnap = { type: 'step', key: ae.dataset.stepInput, sel: ae.selectionStart };
    } else if (ae.name && ae.closest('[data-form]')) {
      const form = ae.closest('[data-form]');
      focusSnap = { type: 'form', formType: form.dataset.form, formKey: form.dataset.id || form.dataset.area || '', fieldName: ae.name, sel: ae.selectionStart };
    }
  }

  M.saveDrafts(snapshotInputs(view));
  if (['school', 'life', 'projects'].includes(route)) view.innerHTML = renderArea(route, state, today, nowIso);
  else if (route === 'inbox') view.innerHTML = renderInbox(state);
  else view.innerHTML = renderLanding(state, today, nowIso);
  restoreInputs(view, M.loadDrafts());
  if (state.ui.editing && state.ui.editMore === state.ui.editing) view.querySelectorAll('[data-form="edit-item"]').forEach(form => showEditMore(form, true));

  // Restore value and focus to the active scratch input.
  if (scratchSnap) {
    const all = document.querySelectorAll(`[data-scratch-input][data-id="${CSS.escape(scratchSnap.id)}"]`);
    const el = Array.from(all).find(e => e.offsetParent !== null) || all[0];
    if (el) { el.value = scratchSnap.value; el.focus(); el.setSelectionRange(scratchSnap.sel, scratchSnap.sel); }
  }

  // Restore focus to non-scratch inputs.
  if (focusSnap && focusSnap.type === 'step') {
    const t = view.querySelector(`[data-step-input="${CSS.escape(focusSnap.key)}"]`);
    if (t) { t.focus(); if (focusSnap.sel != null) t.setSelectionRange(focusSnap.sel, focusSnap.sel); }
  } else if (focusSnap && focusSnap.type === 'form') {
    view.querySelectorAll(`[data-form="${CSS.escape(focusSnap.formType)}"]`).forEach(form => {
      const key = form.dataset.id || form.dataset.area || '';
      if (key !== focusSnap.formKey) return;
      const f = form.querySelector(`[name="${CSS.escape(focusSnap.fieldName)}"]`);
      if (f) { f.focus(); if (focusSnap.sel != null && f.setSelectionRange) f.setSelectionRange(focusSnap.sel, focusSnap.sel); }
    });
  }

  renderStatus();
  const sw = $('.switch');
  sw.setAttribute('aria-checked', String(document.documentElement.dataset.theme !== 'dark'));
}

let noticeTimer = null;
function notify(text) {
  clearTimeout(noticeTimer);
  state.ui.notice = text;
  renderStatus();
  noticeTimer = setTimeout(() => { state.ui.notice = ''; renderStatus(); }, 6000);
}

function renderStatus() {
  const waiting = state.queue.ops.length;
  const syncLabel = state.sync === 'offline' ? `● offline · ${waiting} change${waiting === 1 ? '' : 's'} waiting`
    : state.sync === 'saving' ? '● saving…'
    : state.sync === 'loading' ? '● loading…'
    : state.sync === 'error' ? '● couldn’t reach the Sheet · showing saved copy'
    : '● synced';
  const label = state.ui.notice || syncLabel;
  const inbox = state.data.inbox.filter(r => r.status === 'new').length;
  $('#status').innerHTML = `<span>${esc(label)}</span><span>inbox ${inbox}</span><span>⌘K new task</span>`;
}

// ---------- data ----------
function applyRows(data, tab, rows) {
  const key = TAB_KEY[tab];
  if (!key) return;
  const keyOf = KEY_OF[tab] || (r => r.id);
  const list = data[key].slice();
  rows.forEach(r => {
    const i = list.findIndex(x => String(keyOf(x)) === String(keyOf(r)));
    if (i >= 0) list[i] = { ...list[i], ...r }; else list.push(r);
  });
  data[key] = list;
}

// Re-apply changes that have not reached the Sheet yet, on top of fresh server data.
function applyQueued(data) {
  state.queue.ops.forEach(op => {
    if (op.kind === 'upsert') applyRows(data, op.payload.tab, op.payload.rows);
    if (op.kind === 'capture' && !data.inbox.some(r => r.id === op.payload.localId)) {
      data.inbox.push(pendingInboxRow(op.payload));
    }
  });
  return data;
}

function pendingInboxRow(p) {
  const g = (typeof parseCapture === 'function' && p.text.length <= 2000) ? safeParse(p.text, p.now) : null;
  return {
    id: p.localId, text: p.text, source: 'page', capturedAt: p.now, status: 'new', suggestion: '',
    guessArea: g?.area || '', guessGroup: g?.group || '', guessDate: g?.date || '', guessType: g?.type || 'deadline',
    guessTitle: g?.title || '', guessTime: g?.time || '', guessParent: g?.parentId || '',
    confidence: JSON.stringify(g?.confidence || {}), alternatives: JSON.stringify(g?.alternatives || {})
  };
}

function safeParse(text, now) {
  try {
    const open = state.data.items.filter(M.isOpen);
    return parseCapture(text, state.data.context, now, open); // eslint-disable-line no-undef
  } catch (e) { return null; }
}

function persist() { api.saveCache(state.data); Q.save(state.queue); }

// ---------- scratch ----------
function saveScratchRowQuiet(row) {
  const idx = state.data.scratch.findIndex(r => r.id === row.id);
  if (idx >= 0) row = { ...row, updated: M.stampAfter(state.data.scratch[idx].updated, row.updated) };
  if (idx >= 0) state.data.scratch[idx] = row; else state.data.scratch.push(row);
  state.queue = Q.enqueue(state.queue, { id: M.newId('op'), kind: 'upsert', payload: { tab: 'Scratch', rows: [row] } });
  persist();
  flushSoon();
}

function redrawScratch() {
  const today = M.todayIso();
  const date = state.ui.scratchDate || today;
  const rows = M.scratchForDate(state.data.scratch, date);
  const html = renderScratch(rows, date, today);
  const ae = document.activeElement;
  const focused = ae && ae.dataset.scratchInput !== undefined ? { id: ae.dataset.id, value: ae.value, sel: ae.selectionStart } : null;
  if (focused && focused.id === '__new') ae.value = ''; // the swap blurs it, which would save it as a note
  document.querySelectorAll('.scratch-panel').forEach(panel => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    panel.replaceWith(tmp.firstElementChild);
  });
  if (focused) {
    const all = Array.from(document.querySelectorAll(`[data-scratch-input][data-id="${CSS.escape(focused.id)}"]`));
    const el = all.find(e => e.offsetParent !== null) || all[0];
    if (el) { el.value = focused.value; el.focus(); el.setSelectionRange(focused.sel, focused.sel); }
  }
}

function focusScratchBullet(id) {
  requestAnimationFrame(() => {
    const all = document.querySelectorAll(`[data-scratch-input][data-id="${CSS.escape(id)}"]`);
    const el = Array.from(all).find(e => e.offsetParent !== null) || all[0];
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
}

let scratchSaveTimer = null;
function scheduleScratchSave(id, text) {
  clearTimeout(scratchSaveTimer);
  scratchSaveTimer = setTimeout(() => flushScratchSave(id, text), 600);
}
function flushScratchSave(id, text) {
  clearTimeout(scratchSaveTimer);
  const row = state.data.scratch.find(r => r.id === id);
  if (row && row.text !== text) saveScratchRowQuiet({ ...row, text, updated: nowIso() });
}

function scratchEnter(el) {
  const id = el.dataset.id;
  const text = el.value.trim();
  const date = state.ui.scratchDate || M.todayIso();
  if (id === '__new') {
    if (!text) return;
    el.value = ''; // prevent focusout during redrawScratch from scheduling scratchCreateFirst
    const sorted = M.scratchForDate(state.data.scratch, date);
    const lastId = sorted.length ? sorted[sorted.length - 1].id : null;
    const row = { ...M.insertAfter(state.data.scratch, date, lastId, nowIso()), text };
    saveScratchRowQuiet(row);
    redrawScratch();
    focusScratchBullet('__new');
  } else {
    flushScratchSave(id, text);
    const next = M.insertAfter(state.data.scratch, date, id, nowIso());
    saveScratchRowQuiet(next);
    redrawScratch();
    focusScratchBullet(next.id);
  }
}

function scratchDeleteBullet(el) {
  const id = el.dataset.id;
  if (id === '__new') return;
  const date = state.ui.scratchDate || M.todayIso();
  const sorted = M.scratchForDate(state.data.scratch, date);
  const idx = sorted.findIndex(r => r.id === id);
  const prevId = idx > 0 ? sorted[idx - 1].id : null;
  const row = state.data.scratch.find(r => r.id === id);
  if (row) saveScratchRowQuiet({ ...row, deleted: true, updated: nowIso() });
  redrawScratch();
  if (prevId) focusScratchBullet(prevId);
  if (scratchLastText.id === id && scratchLastText.text) {
    const thatText = scratchLastText.text;
    toastUndo = () => {
      const r = state.data.scratch.find(r => r.id === id);
      if (r) saveScratchRowQuiet(M.restoreScratchRow(r, thatText, nowIso()));
      redrawScratch();
      focusScratchBullet(id);
    };
    showToast('<span>Line deleted</span><button class="toast-btn" data-act="undo-toast">undo</button><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>');
  }
}

// Leaving the empty last line with text in it: save the note now, redraw once any click has landed.
function scratchCreateFirst(input, text) {
  const date = state.ui.scratchDate || M.todayIso();
  const sorted = M.scratchForDate(state.data.scratch, date);
  const lastId = sorted.length ? sorted[sorted.length - 1].id : null;
  const row = { ...M.insertAfter(state.data.scratch, date, lastId, nowIso()), text };
  input.dataset.id = row.id;
  saveScratchRowQuiet(row);
  setTimeout(() => whenReleased(redrawScratch), 0);
}

function saveRows(tab, rows) {
  if (!rows.length) return;
  if (TAB_KEY[tab]) {
    const keyOf = KEY_OF[tab] || (r => r.id);
    const before = new Map(state.data[TAB_KEY[tab]].map(r => [String(keyOf(r)), r.updated]));
    rows = rows.map(r => (r.updated ? { ...r, updated: M.stampAfter(before.get(String(keyOf(r))), r.updated) } : r));
    applyRows(state.data, tab, rows);
  }
  state.queue = Q.enqueue(state.queue, { id: M.newId('op'), kind: 'upsert', payload: { tab, rows } });
  persist();
  render();
  flushSoon();
}

// Changes that reach the Sheet while a reload is on its way: that reload may be missing them.
const reloads = new Set();
async function refresh() {
  const sentMeanwhile = [];
  reloads.add(sentMeanwhile);
  try {
    const fresh = await api.loadAll();
    const data = Object.assign(empty(), {
      items: fresh.items, steps: fresh.steps, inbox: fresh.inbox, quotes: fresh.quotes, context: fresh.context,
      scratch: fresh.scratch || []
    });
    sentMeanwhile.forEach(op => applyRows(data, op.payload.tab, op.payload.rows));
    state.data = applyQueued(data);
    state.lastSync = new Date();
    if (state.sync !== 'saving') state.sync = state.queue.ops.length ? 'offline' : 'synced';
    persist();
  } catch (e) {
    state.sync = navigator.onLine === false ? 'offline' : 'error';
  } finally {
    reloads.delete(sentMeanwhile);
  }
  render();
}

let flushTimer = null;
function flushSoon() { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 400); }

async function flush() {
  if (state.flushing || !state.queue.ops.length) return;
  state.flushing = true; state.sync = 'saving'; renderStatus();
  const snapshot = state.queue;
  const hadCapture = snapshot.ops.some(o => o.kind === 'capture');
  const r = await Q.flush(snapshot, api.sendOp);
  // Failed ops stay; ops added while we were sending are kept after them.
  const snapIds = new Set(snapshot.ops.map(o => o.id));
  const failedIds = new Set(r.state.ops.map(o => o.id));
  const sentOps = snapshot.ops.filter(o => o.kind === 'upsert' && !failedIds.has(o.id));
  reloads.forEach(list => list.push(...sentOps));
  const added = state.queue.ops.filter(o => !snapIds.has(o.id));
  state.queue = { ops: [...r.state.ops, ...added] };
  state.sync = r.failed ? 'offline' : 'synced';
  state.flushing = false;
  persist();
  if (added.length) flushSoon();
  if (hadCapture && r.sent) await refresh(); else render();
}

// ---------- actions ----------
const nowIso = () => api.localIso();

let capLastText = '';
let capOverrides = {};
let capGuess = null;
let capExpanded = false;
let capPreset = '';
let capPresetDate = '';
let toastTimer = null;
let toastUndo = null;
let scratchLastText = { id: '', text: '' };
let scratchDeleting = false;

function openPalette(presetArea, presetDate) {
  const pal = $('#palette');
  if (pal.hidden) {
    capLastText = ''; capOverrides = {}; capGuess = null; capExpanded = false; capPreset = ''; capPresetDate = '';
    $('#capture').value = '';
  }
  if (presetArea) {
    if (presetArea !== capPreset) delete capOverrides.where;
    capPreset = presetArea;
    capExpanded = false;
  }
  capPresetDate = presetDate || '';
  hideToast();
  pal.hidden = false;
  $('#palette').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const ta = $('#capture'); previewCapture(); ta.focus();
}
function closePalette() { $('#palette').hidden = true; $('#capture-error').hidden = true; }
function showToast(html) {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.innerHTML = html;
  el.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('visible')));
  toastTimer = setTimeout(hideToast, 8000);
}
function hideToast() {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.classList.remove('visible');
  toastTimer = setTimeout(() => { el.hidden = true; }, 300); // after the fade; showToast cancels it
  toastUndo = null;
}
function undoToast() {
  if (!toastUndo) return;
  toastUndo();
  toastUndo = null;
  const el = $('#toast');
  el.innerHTML = '<span>Undone</span><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 3000);
}

function previewCapture() {
  const text = $('#capture').value.trim();
  const fields = $('#cap-fields');

  if (!text) {
    fields.innerHTML = '<div class="cap-hint mono">type or dictate</div>';
    capGuess = null;
    return;
  }

  const lines = text.split('\n').length;
  if (text.length > 2000 || lines > 3) {
    fields.innerHTML = `<div class="cap-foot"><span class="cap-hint">Long paste. It goes to Inbox for you to sort.</span><div class="row-end"><button class="btn" data-act="close-palette">esc</button><button class="btn primary" data-act="send-capture">send to inbox \u21b5</button></div></div>`;
    capGuess = null;
    return;
  }

  if (text !== capLastText) {
    const savedWhere = capOverrides.where;
    capOverrides = {};
    if (savedWhere !== undefined) capOverrides.where = savedWhere;
  }
  capLastText = text;

  const g = safeParse(text, nowIso());
  if (!g) { fields.innerHTML = ''; capGuess = null; return; }
  capGuess = g;

  const groups = allGroups(state.data.context);
  const resolved = M.resolveCapture(g, capOverrides, capPreset, groups, capPresetDate);
  const whereVal = resolved.where;
  const titleVal = resolved.title;
  const dateVal = resolved.date;
  const timeVal = resolved.time;
  const typeVal = resolved.type;

  const [destArea, destGroup] = (whereVal || '').split('/');
  const destName = destGroup ? groupName(state.data.context, destGroup) : '';
  const destLabel = destArea ? `add to ${destName || AREA_LABEL[destArea]}` : 'choose where';

  // Compact summary (default) vs full grid (expanded)
  const summaryParts = [];
  if (destArea) {
    summaryParts.push(destName ? `${esc(AREA_LABEL[destArea])} \u00b7 ${esc(destName)}` : esc(AREA_LABEL[destArea]));
  }
  if (dateVal) summaryParts.push(esc(shortDate(dateVal)));
  summaryParts.push(esc(typeVal));
  const summaryLine = summaryParts.join(' \u00a0\u2022\u00a0 ');

  if (!capExpanded) {
    const compactPills = !destArea ? wherePicker('cap-where', state.data.context, '') : '';
    fields.innerHTML = `
      <div class="cap-summary">
        <span class="cap-summary-text">${titleVal ? '<b>' + esc(titleVal) + '</b> \u2014 ' : ''}${summaryLine}</span>
        ${compactPills}
        <button class="btn small" data-act="toggle-cap-expand">more \u25b8</button>
      </div>
      <div class="cap-foot">
        <button class="btn" data-act="close-palette">esc</button>
        <button class="btn" data-act="send-capture">inbox instead</button>
        <button class="btn primary" data-act="file-capture" ${!whereVal ? 'disabled' : ''}>${esc(destLabel)} \u21b5</button>
      </div>`;
    return;
  }

  const typeOpts = ['deadline', 'event', 'do-date'].map(t => `<option ${t === typeVal ? 'selected' : ''}>${t}</option>`).join('');

  fields.innerHTML = `
    <div class="cap-grid">
      <label class="cap-f">Title<input type="text" name="cap-title" value="${esc(titleVal)}"></label>
      <div class="cap-f">Where${wherePicker('cap-where', state.data.context, whereVal)}</div>
      <label class="cap-f">Date<input type="date" name="cap-date" value="${esc(dateVal)}"></label>
      <label class="cap-f">Time<input type="time" name="cap-time" value="${esc(timeVal)}"></label>
      <label class="cap-f">Type<select name="cap-type">${typeOpts}</select></label>
    </div>
    <div class="cap-foot">
      <button class="btn small" data-act="toggle-cap-expand">\u25c2 less</button>
      <button class="btn" data-act="close-palette">esc</button>
      <button class="btn" data-act="send-capture">inbox instead</button>
      <button class="btn primary" data-act="file-capture" ${!whereVal ? 'disabled' : ''}>${esc(destLabel)} \u21b5</button>
    </div>`;
}

function fileCapture() {
  const text = $('#capture').value.trim();
  const err = $('#capture-error');
  if (!text || !capGuess) { err.textContent = 'Type or dictate something first.'; err.hidden = false; return; }

  const groups = allGroups(state.data.context);
  const resolved = M.resolveCapture(capGuess, capOverrides, capPreset, groups, capPresetDate);
  const where = resolved.where;
  if (!where && !capExpanded) {
    capExpanded = true;
    previewCapture();
    const sel = document.querySelector('[name="cap-where"]');
    if (sel) sel.focus();
    return;
  }
  if (!where) { err.textContent = 'Choose where this goes.'; err.hidden = false; return; }

  const title = resolved.title;
  const date = resolved.date;
  const time = resolved.time;
  const type = resolved.type;
  const [area, group] = where.split('/');
  const now = nowIso();

  const synth = M.buildSyntheticInboxRow(text, capGuess, now);
  const chosen = { area, group, title: title || capGuess.title, date, time, type, parentId: capGuess.parentId || '', steps: [] };
  const r = M.acceptCapture(synth, chosen, now);

  $('#capture').value = '';
  closePalette();

  if (r.items.length) saveRows('Items', r.items);
  if (r.steps.length) saveRows('Steps', r.steps);
  if (r.log.length) saveRows('Log', r.log);

  // Status-line notice
  const today = M.todayIso();
  const weekEnd = M.addDays(today, 6);
  if (chosen.parentId) {
    const parent = state.data.items.find(i => i.id === chosen.parentId);
    notify(`Step added to ${parent ? parent.title : chosen.parentId}`);
  } else if (r.items.length) {
    const it = r.items[0];
    const gName = it.group ? groupName(state.data.context, it.group) : '';
    let msg = gName ? `Added to ${AREA_LABEL[it.area]} \u00b7 ${gName}` : `Added to ${AREA_LABEL[it.area]}`;
    if (it.date) {
      msg += ` \u00b7 ${shortDate(it.date)}`;
      if (it.date > weekEnd) msg += ' (outside this week)';
    } else {
      msg += ` \u00b7 no date, find it on the ${AREA_LABEL[it.area]} page`;
    }
    notify(msg);
  }

  render();
}

function sendCapture() {
  const text = $('#capture').value.trim();
  const err = $('#capture-error');
  if (!text) { err.textContent = 'Type or dictate something first.'; err.hidden = false; return; }
  const payload = { text, now: nowIso(), localId: 'pending_' + M.newId('c') };
  state.queue = Q.enqueue(state.queue, { id: M.newId('op'), kind: 'capture', payload });
  state.data.inbox.push(pendingInboxRow(payload));
  $('#capture').value = '';
  closePalette();
  persist();
  notify('Sent to Inbox to sort later');
  render();
  flushSoon();
}

function animateOnce(el, cls) {
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}
function toggleItem(id) {
  const it = state.data.items.find(i => i.id === id);
  if (!it) return;
  const wasDone = it.status === 'done';
  saveRows('Items', [{ ...it, status: wasDone ? 'open' : 'done', updated: nowIso() }]);
  if (!wasDone) {
    const chk = document.querySelector(`[data-act="toggle-item"][data-id="${CSS.escape(id)}"]`);
    if (chk) {
      animateOnce(chk, 'pop');
      const card = chk.closest('.desk-row');
      if (card) animateOnce(card, 'just-done');
    }
  }
}
function toggleStep(id) {
  const s = state.data.steps.find(x => x.id === id);
  if (!s) return;
  const wasDone = s.done === true;
  saveRows('Steps', [{ ...s, done: !wasDone, updated: nowIso() }]);
  if (!wasDone) {
    const chk = document.querySelector(`[data-act="toggle-step"][data-id="${CSS.escape(id)}"]`);
    if (chk) {
      animateOnce(chk, 'pop');
      const card = chk.closest('.desk-row');
      if (card) animateOnce(card, 'just-done');
    }
  }
}
function addStep(itemId) {
  const input = document.querySelector(`[data-step-input="${CSS.escape(itemId)}"]`);
  const text = input && input.value.trim();
  if (!text) return;
  input.value = '';
  M.clearDrafts('step', itemId);
  const existing = state.data.steps.filter(s => s.itemId === itemId).map(s => Number(s.order) || 0);
  const now = nowIso();
  const g = safeParse(text, now);
  const stepDate = g && g.date ? g.date : '';
  const stepText = (g && g.date && g.title) ? g.title : text;
  saveRows('Steps', [{ id: M.newId('st'), itemId, text: stepText, done: false, date: stepDate, order: (existing.length ? Math.max(...existing) : 0) + 1, updated: now }]);
  const again = document.querySelector(`[data-step-input="${CSS.escape(itemId)}"]`);
  if (again) again.focus();
}


function acceptInbox(form) {
  const row = state.data.inbox.find(r => r.id === form.dataset.id);
  const f = new FormData(form);
  const where = String(f.get('where') || '');
  const parentId = String(f.get('parentId') || '');
  const errEl = form.querySelector('[data-error]');
  if (!where && !parentId) { errEl.textContent = 'Choose where this goes first.'; errEl.hidden = false; return; }
  form.dataset.closed = '1';
  const [area, group] = where.split('/');
  const parent = parentId ? state.data.items.find(i => i.id === parentId) : null;
  const chosen = {
    title: String(f.get('title') || '').trim() || row.text, area: parent ? parent.area : area, group: parent ? parent.group : group,
    date: String(f.get('date') || ''), time: String(f.get('time') || ''), type: String(f.get('type') || 'deadline'), parentId, steps: []
  };
  const r = M.acceptCapture(row, chosen, nowIso());
  if (r.log.some(l => l.field === 'group') && chosen.group && !parent) {
    const word = (row.text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).find(w => !STOP.has(w));
    if (word) state.ui.offer = { word, group: chosen.group, area: chosen.area };
  }
  commitAccept(r);
}
const STOP = new Set(['the', 'and', 'for', 'due', 'with', 'from', 'this', 'that', 'next', 'today', 'tomorrow', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'work', 'start', 'call', 'email', 'send', 'make', 'get', 'buy']);

function acceptSuggestion(id) {
  const row = state.data.inbox.find(r => r.id === id);
  let items = [];
  try { items = JSON.parse(row.suggestion).items || []; } catch (e) { return; }
  commitAccept(M.acceptSuggestion(row, items, nowIso()));
}

function commitAccept(r) {
  if (r.items.length) saveRows('Items', r.items);
  if (r.steps.length) saveRows('Steps', r.steps);
  if (r.log.length) saveRows('Log', r.log);
  saveRows('Inbox', [r.inbox]);
}

function saveItemEdit(form) {
  const it = state.data.items.find(i => i.id === form.dataset.id);
  if (!it) return;
  const f = new FormData(form);
  const edited = M.applyItemEdit(it, {
    title: f.get('title'), date: f.get('date') || '', time: f.get('time') || '',
    type: f.get('type'), where: f.get('where'),
    notes: f.has('notes') ? f.get('notes') : undefined
  }, nowIso());
  closeEdit();
  saveRows('Items', [edited]);
}
// Saved or cancelled either way: drop what was typed, so the next edit starts from the saved item.
function closeEdit() {
  document.querySelectorAll('[data-form="edit-item"]').forEach(form => { form.dataset.closed = '1'; });
  state.ui.editing = null;
  state.ui.editMore = null;
}
function showEditMore(form, on) {
  form.querySelector('.wk-edit-more').hidden = !on;
  form.querySelector('[data-act="toggle-edit-more"]').textContent = on ? '\u25c2 less' : 'more \u25b8';
}


const AREAS = new Set(['school', 'life', 'projects']);
function currentArea() { const r = (location.hash.replace(/^#\/?/, '') || '').split('?')[0]; return AREAS.has(r) ? r : ''; }

// ---------- where picker ----------
const wpHidden = wp => wp.querySelector(`input[name="${CSS.escape(wp.dataset.wpField)}"]`);
const wpArea = wp => { const on = wp.querySelector('.wp-pill.on'); return on ? on.dataset.wpArea : ''; };

// Make the pills, the group list and the hidden value all say `where` ("area/group").
function wpShow(wp, where) {
  const [area, group] = (where || '').split('/');
  wpHidden(wp).value = where || '';
  wp.querySelectorAll('.wp-pill').forEach(p => {
    const on = p.dataset.wpArea === area;
    p.classList.toggle('on', on);
    p.setAttribute('aria-pressed', String(on));
  });
  const newInput = wp.querySelector('.wp-new-input');
  newInput.placeholder = area === 'projects' ? 'project name' : 'group name';
  newInput.value = '';
  wp.querySelector('.wp-new').hidden = true;
  let sel = wp.querySelector('.wp-group');
  if (!area) { if (sel) sel.remove(); return; }
  if (!sel) {
    sel = document.createElement('select');
    sel.className = 'wp-group';
    sel.dataset.wpGroup = '';
    wp.querySelector('.wp-pills').after(sel);
  }
  sel.innerHTML = groupOptions(state.data.context, area, group);
}

function wpOpenNew(wp, name = '') {
  const sel = wp.querySelector('.wp-group');
  if (sel) sel.value = '__new';
  wp.querySelector('.wp-new').hidden = false;
  wp.querySelector('.wp-new-input').value = name;
}

function wpPickArea(pill) {
  const wp = pill.closest('[data-wp]');
  if (!wp) return;
  wpShow(wp, pill.dataset.wpArea + '/');
  wpSync(wp);
  if (wp.dataset.wpField === 'cap-where') {
    const cap = $('#capture');
    if (cap) { cap.focus(); cap.setSelectionRange(cap.value.length, cap.value.length); }
  }
}

function wpGroupChange(sel) {
  const wp = sel.closest('[data-wp]');
  if (!wp) return;
  if (sel.value === '__new') {
    wpOpenNew(wp);
    wp.querySelector('.wp-new-input').focus();
    return;
  }
  wpShow(wp, wpArea(wp) + '/' + sel.value);
  wpSync(wp);
}

function wpNewAdd(wp) {
  const area = wpArea(wp);
  const rows = area ? M.newGroupRows(state.data.context, area, wp.querySelector('.wp-new-input').value) : [];
  if (!rows.length) return;
  const where = area + '/' + rows[0].key;
  // Set the choice first: saving redraws the page, and the redraw carries this form's values over.
  wpShow(wp, where);
  saveRows('Context', rows);
  if (wp.isConnected) { wpShow(wp, where); wpSync(wp); } // the add box is not redrawn
}

function wpNewCancel(wp) {
  wpShow(wp, wpArea(wp) + '/');
  wpSync(wp);
}

function wpSync(wp) {
  const fieldName = wp.dataset.wpField;
  const hidden = wp.querySelector(`input[name="${CSS.escape(fieldName)}"]`);
  if (!hidden) return;
  const val = hidden.value;
  // If this is in the capture form, update capOverrides
  if (fieldName === 'cap-where') {
    capOverrides.where = val;
    const btn = document.querySelector('[data-act="file-capture"]');
    if (btn) {
      const [a, g] = val.split('/');
      const name = g ? groupName(state.data.context, g) : '';
      btn.textContent = a ? `add to ${name || AREA_LABEL[a]} \u21b5` : 'choose where \u21b5';
      btn.disabled = !a;
    }
    // Update summary text if in compact mode
    const summaryText = document.querySelector('.cap-summary-text');
    if (summaryText && !capExpanded) previewCapture();
  }
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const pill = e.target.closest('[data-wp-area]');
  if (pill) { wpPickArea(pill); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  if (act === 'toggle-theme') {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      const deviceTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      if (next === deviceTheme) localStorage.removeItem('sokogen-theme-v2');
      else localStorage.setItem('sokogen-theme-v2', next);
    } catch (err) { /* ignore */ }
    render();
  }
  if (act === 'open-palette') openPalette(el.dataset.area || currentArea(), el.dataset.date || '');
  if (act === 'close-palette') closePalette();
  if (act === 'send-capture') sendCapture();
  if (act === 'file-capture') fileCapture();
  if (act === 'toggle-star') { const it = state.data.items.find(i => i.id === id); if (it) saveRows('Items', [{ ...it, starred: !it.starred, updated: nowIso() }]); }
  if (act === 'delete-item') {
    const it = state.data.items.find(i => i.id === id);
    if (it) {
      const prevStatus = it.status;
      const card = el.closest('.desk-row');
      const doSave = () => {
        saveRows('Items', [{ ...it, status: 'archived', updated: nowIso() }]);
        toastUndo = () => {
          const fresh = state.data.items.find(i => i.id === id);
          if (fresh) saveRows('Items', [{ ...fresh, status: prevStatus, updated: nowIso() }]);
        };
        showToast('<span>Deleted</span><button class="toast-btn" data-act="undo-toast">undo</button><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>');
      };
      if (card && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        animateOnce(card, 'leaving');
        setTimeout(doSave, 150);
      } else {
        doSave();
      }
    }
  }
  if (act === 'toggle-item') toggleItem(id);
  if (act === 'toggle-step') toggleStep(id);
  if (act === 'add-step') addStep(id);
  if (act === 'clear-step-date') { const s = state.data.steps.find(x => x.id === id); if (s) saveRows('Steps', [{ ...s, date: '', updated: nowIso() }]); }
  if (act === 'toggle-card') { state.ui.open[id] = !state.ui.open[id]; el.closest('.card').classList.toggle('open'); el.setAttribute('aria-expanded', String(!!state.ui.open[id])); }
  if (act === 'toggle-day') { const date = el.dataset.date; state.ui.openDay = state.ui.openDay === date ? null : date; render(); }
  if (act === 'open-parent') { state.ui.open[id] = true; location.hash = '#/' + el.dataset.area; render(); }
  if (act === 'toggle-cap-expand') { capExpanded = !capExpanded; previewCapture(); }
  if (act === 'dismiss') {
    const row = state.data.inbox.find(r => r.id === id);
    if (row) {
      saveRows('Inbox', [M.dismissCapture(row)]);
      toastUndo = () => {
        const fresh = state.data.inbox.find(r => r.id === id);
        if (fresh) saveRows('Inbox', [M.undismissCapture(fresh)]);
      };
      showToast('<span>Dismissed</span><button class="toast-btn" data-act="undo-toast">undo</button><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>');
    }
  }
  if (act === 'accept-suggestion') acceptSuggestion(id);
  if (act === 'use-alt') {
    const field = el.closest('form').querySelector(`[name="${el.dataset.field}"]`);
    if (field) { field.value = el.dataset.value; const wp = field.closest('[data-wp]'); if (wp) wpShow(wp, field.value); const lbl = field.closest('label') || field.closest('.unsure'); if (lbl) lbl.classList.remove('unsure'); }
  }
  if (act === 'wp-new-add') { const wp = el.closest('[data-wp]'); if (wp) wpNewAdd(wp); }
  if (act === 'offer-no') { state.ui.offer = null; render(); }
  if (act === 'offer-yes') {
    const o = state.ui.offer; state.ui.offer = null;
    saveRows('Context', [{ kind: 'keyword', key: o.word, value: o.area + '/' + o.group, active: true }]);
  }
  if (act === 'undo-toast') undoToast();
  if (act === 'dismiss-toast') hideToast();
  if (act === 'toggle-edit-more') { const form = el.closest('form'), on = form.querySelector('.wk-edit-more').hidden; showEditMore(form, on); state.ui.editMore = on ? form.dataset.id : null; }
  if (act === 'edit-item') { if (state.ui.editing === id) closeEdit(); else { state.ui.editing = id; state.ui.editMore = null; } if (state.ui.editing) state.ui.open[id] = true; render(); if (state.ui.editing) { const ti = document.querySelector('.wk-title-input'); if (ti) { ti.focus(); ti.setSelectionRange(ti.value.length, ti.value.length); } } }
  if (act === 'clear-done-today') {
    const today = M.todayIso();
    const todayItems = M.groupByDay(state.data.items, state.data.steps, today, 1)[0].items.filter(i => i.kind !== 'step');
    const seen = new Set();
    const doneIds = todayItems
      .filter(i => !i.occurrence && i.status === 'done' && !seen.has(i.id) && seen.add(i.id))
      .map(i => i.id);
    if (!doneIds.length) return;
    const now = nowIso();
    const rows = doneIds.map(id => { const it = state.data.items.find(i => i.id === id); return it ? { ...it, status: 'cleared', updated: now } : null; }).filter(Boolean);
    saveRows('Items', rows);
    const n = rows.length;
    toastUndo = () => {
      const freshRows = doneIds.map(id => { const it = state.data.items.find(i => i.id === id); return it ? { ...it, status: 'done', updated: nowIso() } : null; }).filter(Boolean);
      if (freshRows.length) saveRows('Items', freshRows);
    };
    showToast(`<span>Cleared ${n}</span><button class="toast-btn" data-act="undo-toast">undo</button><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>`);
  }
  if (act === 'clear-done-scratch') {
    const date = state.ui.scratchDate || M.todayIso();
    const doneRows = M.scratchForDate(state.data.scratch, date).filter(r => r.done);
    if (!doneRows.length) return;
    const now = nowIso();
    const ids = doneRows.map(r => r.id);
    doneRows.forEach(r => saveScratchRowQuiet({ ...r, deleted: true, updated: now }));
    redrawScratch();
    const n = doneRows.length;
    toastUndo = () => {
      ids.forEach(id => {
        const r = state.data.scratch.find(r => r.id === id);
        if (r) saveScratchRowQuiet({ ...r, deleted: false, updated: nowIso() });
      });
      redrawScratch();
    };
    showToast(`<span>Cleared ${n}</span><button class="toast-btn" data-act="undo-toast">undo</button><button class="toast-btn" data-act="dismiss-toast" aria-label="Dismiss">\u2715</button>`);
  }
  if (act === 'scratch-prev') {
    state.ui.scratchDate = M.addDays(state.ui.scratchDate || M.todayIso(), -1);
    redrawScratch();
  }
  if (act === 'scratch-next') {
    const today = M.todayIso();
    const next = M.addDays(state.ui.scratchDate || today, 1);
    if (next <= today) { state.ui.scratchDate = next; redrawScratch(); }
  }
  if (act === 'scratch-goto-today') { state.ui.scratchDate = M.todayIso(); redrawScratch(); }
  if (act === 'scratch-check') {
    const row = state.data.scratch.find(r => r.id === id);
    if (row) saveScratchRowQuiet({ ...row, done: !row.done, updated: nowIso() });
    redrawScratch();
  }
  if (act === 'scratch-carry') {
    const today = M.todayIso();
    const row = state.data.scratch.find(r => r.id === id);
    if (row) {
      const [oldRow, newRow] = M.carryToToday(row, today, nowIso());
      saveScratchRowQuiet(oldRow);
      saveScratchRowQuiet(newRow);
      state.ui.scratchDate = today;
      redrawScratch();
    }
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.dataset.form === 'accept') { e.preventDefault(); acceptInbox(form); }
  if (form.dataset.form === 'edit-item') { e.preventDefault(); saveItemEdit(form); }
});

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(currentArea()); }
  // Typing a new group's name: Enter adds the group, Escape backs out. Neither touches the form around it.
  if (e.target.classList && e.target.classList.contains('wp-new-input') && (e.key === 'Enter' || e.key === 'Escape')) {
    e.preventDefault();
    const wp = e.target.closest('[data-wp]');
    if (e.key === 'Enter') wpNewAdd(wp); else wpNewCancel(wp);
    return;
  }
  if (e.key === 'Escape' && state.ui.editing) { closeEdit(); render(); return; }
  if (e.key === 'Escape' && !$('#palette').hidden) closePalette();
  if (e.key === 'Enter' && e.target.tagName === 'BUTTON') return; // Enter on a button presses that button
  if (e.target.id === 'capture' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); capGuess ? fileCapture() : sendCapture(); }
  if (e.target.closest && e.target.closest('.cap-grid') && e.key === 'Enter') { e.preventDefault(); fileCapture(); return; }
  if (e.target.closest && e.target.closest('[data-form="edit-item"]') && e.key === 'Enter') { if (e.shiftKey && e.target.tagName === 'TEXTAREA') return; e.preventDefault(); saveItemEdit(e.target.closest('[data-form="edit-item"]')); return; }
  if (e.target.dataset && e.target.dataset.stepInput && e.key === 'Enter') { e.preventDefault(); addStep(e.target.dataset.stepInput); }
  if (e.target.dataset && e.target.dataset.scratchInput !== undefined) {
    if (e.key === 'Enter') { e.preventDefault(); scratchEnter(e.target); }
    if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); scratchDeleteBullet(e.target); }
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'capture') previewCapture();
  if (e.target.name && e.target.name.startsWith('cap-')) {
    const field = e.target.name.slice(4);
    capOverrides[field] = e.target.value;
  }
  if (e.target.dataset && e.target.dataset.scratchInput !== undefined) {
    const id = e.target.dataset.id;
    if (id !== '__new') scheduleScratchSave(id, e.target.value.trim());
  }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.wpGroup !== undefined) { wpGroupChange(e.target); return; }
  if (e.target.name && e.target.name.startsWith('cap-')) {
    const field = e.target.name.slice(4);
    capOverrides[field] = e.target.value;
    if (field === 'where') {
      const btn = document.querySelector('[data-act="file-capture"]');
      if (btn) {
        const [a, g] = (e.target.value || '').split('/');
        const name = g ? groupName(state.data.context, g) : '';
        btn.textContent = a ? `add to ${name || AREA_LABEL[a]} \u21b5` : 'choose where \u21b5';
        btn.disabled = !a;
      }
    }
  }
});
document.addEventListener('beforeinput', (e) => {
  if (e.target.dataset && e.target.dataset.scratchInput !== undefined) {
    if (e.inputType && e.inputType.startsWith('delete')) {
      if (!scratchDeleting) {
        const t = e.target.value.trim();
        if (t) scratchLastText = { id: e.target.dataset.id, text: t };
        scratchDeleting = true;
      }
    } else {
      scratchDeleting = false;
    }
  }
});
document.addEventListener('focusin', (e) => {
  if (e.target.dataset && e.target.dataset.scratchInput !== undefined) {
    state.ui.scratchFocus = { id: e.target.dataset.id };
    scratchDeleting = false;
    const t = e.target.value.trim();
    if (t) scratchLastText = { id: e.target.dataset.id, text: t };
  }
});
document.addEventListener('focusout', (e) => {
  if (e.target.dataset && e.target.dataset.scratchInput !== undefined) {
    if (!e.target.isConnected) return; // removed from DOM by redrawScratch — skip
    const id = e.target.dataset.id;
    const text = e.target.value.trim();
    if (id === '__new') { if (text) scratchCreateFirst(e.target, text); }
    else flushScratchSave(id, text);
    setTimeout(() => {
      if (!document.activeElement || document.activeElement.dataset.scratchInput === undefined) {
        state.ui.scratchFocus = null;
      }
    }, 0);
  }
});

document.addEventListener('dragstart', (e) => {
  const card = e.target.closest('[data-drag]');
  if (!card) return;
  const col = card.closest('.wk-col');
  state.ui.dragging = { kind: card.dataset.drag, id: card.dataset.id, from: col ? col.dataset.date : '' };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', card.dataset.id);
  card.classList.add('dragging');
});
document.addEventListener('dragover', (e) => {
  if (!state.ui.dragging) return;
  const col = e.target.closest('.wk-col');
  if (!col) return;
  e.preventDefault();
  document.querySelectorAll('.wk-col.drop').forEach(c => { if (c !== col) c.classList.remove('drop'); });
  col.classList.add('drop');
});
document.addEventListener('drop', (e) => {
  if (!state.ui.dragging) return;
  const col = e.target.closest('.wk-col');
  if (!col) return;
  e.preventDefault();
  const { kind, id, from } = state.ui.dragging;
  const date = col.dataset.date;
  if (date === from) return;
  const now = nowIso();
  let didSave = false;
  if (kind === 'item') {
    const it = state.data.items.find(i => i.id === id);
    if (it) { const updated = M.reschedule(it, date, now); if (updated) { saveRows('Items', [updated]); notify(`Moved to ${shortDate(date)}`); didSave = true; } }
  } else if (kind === 'step') {
    const s = state.data.steps.find(x => x.id === id);
    if (s) { const updated = M.reschedule(s, date, now); if (updated) { saveRows('Steps', [updated]); notify(`Moved to ${shortDate(date)}`); didSave = true; } }
  }
  if (didSave) {
    const movedCard = document.querySelector(`[data-drag="${kind}"][data-id="${CSS.escape(id)}"]`);
    if (movedCard) animateOnce(movedCard, 'settle');
  }
});
document.addEventListener('dragend', () => {
  state.ui.dragging = null;
  document.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'));
  document.querySelectorAll('.wk-col.drop').forEach(c => c.classList.remove('drop'));
  render();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  try { if (!localStorage.getItem('sokogen-theme-v2')) { document.documentElement.dataset.theme = e.matches ? 'dark' : 'light'; render(); } } catch (err) { /* ignore */ }
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('online', () => { flush(); refresh(); });
window.addEventListener('offline', () => { state.sync = 'offline'; renderStatus(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { flush(); refresh(); } });
setInterval(() => { if (state.queue.ops.length) flush(); }, 30000);
setInterval(render, 60000);

function updateClock() {
  const el = $('#today-sub');
  if (!el) return;
  const now = new Date();
  const month = now.toLocaleString('en-US', { month: 'short' }).toLowerCase();
  const year = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  let text = `${month} ${year} · ${hh}:${mm}`;
  const devTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (devTz !== 'America/Denver') {
    const boulderStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Denver', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(now);
    text += ` · boulder ${boulderStr}`;
  }
  el.textContent = text;
}

function startClock() {
  updateClock();
  const now = new Date();
  const msToNext = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
  setTimeout(() => { updateClock(); setInterval(updateClock, 60000); }, msToNext);
}

render();
startClock();
refresh().then(flush);
