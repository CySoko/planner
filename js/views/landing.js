import { groupByDay, areaSummary, quoteForDate, isStalled, scratchForDate, weekdayOf, daysCarried } from '../model.js';
import { esc, AREAS, AREA_LABEL, groupName, allGroups, groupsFor, shortDate, check, editItemForm } from './ui.js';
import { renderScratch } from './scratch.js';

export function renderLanding(state, today, nowIso) {
  const { items, steps, quotes, context, inbox, scratch } = state.data;
  const scratchDate = state.ui.scratchDate || today;
  const scratchHtml = renderScratch(scratchForDate(scratch || [], scratchDate), scratchDate, today);
  const q = quoteForDate(today, quotes);
  const days = groupByDay(items, steps, today, 7);
  const weekItems = days.flatMap(d => d.items).filter(i => i.kind !== 'step');
  const seen = new Set();
  const weekOpen = weekItems.filter(i => i.status !== 'done' && !seen.has(i.id) && seen.add(i.id));
  const newInbox = inbox.filter(r => r.status === 'new').length;
  const stalled = groupsFor(context, 'projects').filter(g => isStalled(g.key, items, steps, nowIso)).length;

  // --- Desk: Today list (day 0) ---
  const d0 = days[0];
  const todayDone = d0.items.filter(i => i.kind !== 'step' && i.status === 'done').length;
  const todayPlanned = d0.items.filter(i => i.kind !== 'step' && i.status !== 'done').length;
  const todayRowsHtml = d0.items.map(it => it.kind === 'step'
    ? deskStepRow(it)
    : deskItemRow(it, context, state.ui.editing, today)
  ).join('');

  // --- Desk: Coming up rail (days 1–6) ---
  const openDay = state.ui.openDay || null;
  const railHtml = days.slice(1).map((d, i) => deskRailCard(d, i + 1, openDay, context, state.ui.editing, today)).join('');

  const doors = AREAS.map(a => {
    const s = areaSummary(items, steps, a, today);
    return `<a class="door area-${a}" href="#/${a}">
      <div class="door-top"><span class="door-name">${AREA_LABEL[a]}</span><span class="arrow">→</span></div>
      <div class="door-next">${s.next ? `<span class="door-date">${shortDate(s.next.date)}</span><span>${esc(s.next.title)}</span>` : '<span class="muted">Nothing dated yet</span>'}</div>
      <div class="bar"><span style="width:${s.pct}%"></span></div>
      <div class="door-meta"><span>${s.open} open</span><span>${s.pct}%</span></div>
    </a>`;
  }).join('');

  const todayHasDone = d0.items.some(i => i.kind !== 'step' && !i.occurrence && i.status === 'done');

  return `
  <section class="desk" aria-label="Desk">
    <div class="desk-rail" aria-label="Coming up">
      <div class="label-row"><span class="label">Coming up</span><span class="label label-quiet">drag to plan</span></div>
      ${railHtml}
    </div>
    <div class="desk-today wk-col" data-date="${d0.date}">
      <div class="desk-today-head">
        <div class="desk-today-title"><span class="disp">Today</span><span class="mono desk-today-date">${shortDate(d0.date)}</span></div>
        <div class="desk-today-side">
          <button class="clear-done mono" data-act="clear-done-week" style="${todayHasDone ? '' : 'visibility:hidden'}">clear done</button>
          <span class="mono desk-today-stats">${todayPlanned} planned \u00b7 ${todayDone} done</span>
        </div>
      </div>
      <div class="desk-today-items">
        ${todayRowsHtml || '<div class="desk-empty">Nothing due today.</div>'}
      </div>
      <button class="desk-add mono" data-act="open-palette" data-date="${d0.date}">+ add to today</button>
    </div>
  </section>
  <div class="band">
    <section class="band-col remember" aria-label="Always remember">
      <div class="label-row"><span class="label">Always remember</span></div>
      <div class="remember-body">
        <div class="orb-wrap">
          <div class="orb" aria-hidden="true">
            <span class="core"></span><span class="ring"></span>
            <span class="tick t0"></span><span class="tick t1"></span><span class="tick t2"></span><span class="tick t3"></span>
            <span class="orbit"><span class="dot"></span></span>
          </div>
          <span class="mono breathe-label">breathe</span>
        </div>
        <div class="quote">${q ? esc(q.text) : '<span class="muted">Add quotes in the Quotes tab.</span>'}</div>
      </div>
    </section>

    <div class="band-col">
      ${scratchHtml}
    </div>

    <section class="band-col areas" aria-labelledby="areas-h">
      <div class="label-row"><span class="label" id="areas-h">Areas</span></div>
      <a class="inbox-btn" href="#/inbox"><span>Inbox</span><span class="mono"><b>${newInbox}</b> to sort \u2192</span></a>
      ${doors}
      <div class="stats">
        <div class="stat"><span class="n">${weekOpen.length}</span><span class="l">this week</span></div>
        <div class="stat"><span class="n" style="color:var(--date)">${weekOpen.filter(i => i.type === 'deadline').length}</span><span class="l">deadlines</span></div>
        <div class="stat"><span class="n" style="color:var(--stalled)">${stalled}</span><span class="l">stalled</span></div>
      </div>
    </section>
  </div>`;
}

// --- Desk helpers ---

function deskLoadDots(count) {
  const hot = count >= 5;
  let dots = '';
  for (let i = 0; i < 4; i++) dots += `<span class="desk-dot${i < count ? ' on' : ''}"></span>`;
  return `<span class="desk-load${hot ? ' hot' : ''}">${dots}<span class="desk-load-n">${count}</span></span>`;
}

function deskRailCard(d, dayIdx, openDay, context, editingId, today) {
  const open = d.items.filter(i => (i.kind === 'step' ? !i.done : i.status !== 'done'));
  const expanded = openDay === d.date;
  const show = expanded ? open : open.slice(0, 3);
  const more = open.length - 3;
  const tomorrowTag = dayIdx === 1 ? ' <span class="desk-day-tag">tomorrow</span>' : '';

  const body = open.length === 0
    ? '<div class="desk-free">free</div>'
    : show.map(it => {
        const draggable = !it.occurrence && it.pinnedFrom === undefined;
        const dragAttr = draggable ? ` draggable="true" data-drag="${it.kind === 'step' ? 'step' : 'item'}" data-id="${esc(it.id)}"` : '';
        if (expanded) {
          return it.kind === 'step'
            ? deskStepRow(it)
            : deskItemRow(it, context, editingId, today);
        }
        return `<div class="desk-rail-row"${dragAttr}><span class="desk-rail-dot area-${esc(it.area)}"></span><span>${esc(it.kind === 'step' ? it.text : it.title)}</span></div>`;
      }).join('') + (!expanded && more > 0 ? `<button type="button" class="desk-rail-more mono" data-act="toggle-day" data-date="${d.date}">+${more} more</button>` : '');

  return `<div class="desk-day wk-col${expanded ? ' desk-day-open' : ''}" data-date="${d.date}">
    <button type="button" class="desk-day-head" data-act="toggle-day" data-date="${d.date}" aria-expanded="${expanded}">
      <span class="mono desk-day-name">${d.weekday} ${d.num}${tomorrowTag}</span>
      ${deskLoadDots(open.length)}
    </button>
    ${body}
  </div>`;
}

function deskItemRow(it, context, editingId, today) {
  const done = it.status === 'done';
  if (editingId === it.id) {
    return `<div class="desk-row area-${esc(it.area)} editing">${editItemForm(it, context)}</div>`;
  }
  const box = it.occurrence ? '<span></span>' : check(done, 'toggle-item', it.id, it.title, it.area);
  const carried = daysCarried(it, today);
  const shortGroup = it.group ? groupName(context, it.group).split(' \u00b7 ')[0] : '';
  const label = wkLabel(it);
  const draggable = !it.occurrence && it.pinnedFrom === undefined;
  return `<div class="desk-row area-${esc(it.area)}${done ? ' done' : ''}"${draggable ? ` draggable="true" data-drag="item" data-id="${esc(it.id)}"` : ''}>
    ${box}
    <button type="button" class="desk-row-title" data-act="edit-item" data-id="${esc(it.id)}">${esc(it.title)}</button>${carried > 0 ? `<span class="desk-carried mono">\u21bb${carried}</span>` : ''}
    ${it.occurrence ? '' : starBtn(it)}
    ${it.occurrence ? '' : trashBtn(it)}
    <span class="desk-row-meta mono"><span class="tag">${esc(it.area)}</span>${shortGroup ? ' \u00b7 ' + esc(shortGroup) : ''}${label.text ? ` \u00b7 <span class="time ${label.cls}">${esc(label.text)}</span>` : ''}</span>
  </div>`;
}

function deskStepRow(s) {
  const done = s.done === true;
  const box = check(done, 'toggle-step', s.id, s.text, s.area);
  return `<div class="desk-row desk-step area-${esc(s.area)}${done ? ' done' : ''}">
    ${box}
    <span class="desk-row-title">${esc(s.text)}</span>
    <button class="wk-parent" data-act="open-parent" data-id="${esc(s.itemId)}" data-area="${esc(s.area)}">\u21b3 ${esc(s.parentTitle)}</button>
    <span class="desk-row-meta mono"><span class="tag">${esc(s.area)}</span></span>
  </div>`;
}

function starBtn(it) {
  return `<button class="desk-star${it.starred ? ' on' : ''}" data-act="toggle-star" data-id="${esc(it.id)}" aria-pressed="${!!it.starred}" aria-label="Star ${esc(it.title)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="${it.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></button>`;
}

function trashBtn(it) {
  return `<button class="desk-trash" data-act="delete-item" data-id="${esc(it.id)}" aria-label="Delete ${esc(it.title)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg></button>`;
}

function wkLabel(it) {
  if (it.overdue) return { text: 'OVERDUE', cls: 'overdue' };
  if (it.pinnedFrom !== undefined) {
    if (it.pinnedFrom === '') return { text: '', cls: '' };
    const day = weekdayOf(it.pinnedFrom);
    const sd = shortDate(it.pinnedFrom);
    const isDue = it.type === 'deadline';
    const prefix = isDue ? 'DUE ' : '';
    const timePart = it.time ? ' \u00b7 ' + it.time : '';
    return { text: prefix + day + ' ' + sd + timePart, cls: isDue ? 'due' : '' };
  }
  if (it.type === 'deadline') return { text: it.time ? 'DUE ' + it.time : 'DUE', cls: 'due' };
  if (it.type === 'event') return { text: it.time || 'ALL DAY', cls: '' };
  return { text: it.time ? 'TO DO \u00b7 ' + it.time : 'TO DO', cls: 'do' };
}
