// Small shared view helpers.
import { weekdayOf } from '../model.js';

export const AREAS = ['school', 'life', 'projects'];
export const AREA_LABEL = { school: 'School', life: 'Life', projects: 'Projects' };
const KIND_AREA = { class: 'school', life: 'life', project: 'projects' };

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const active = r => r.active === true || String(r.active).toUpperCase() === 'TRUE';

// Groups (classes, life areas, projects) for an area, in Context order.
export function groupsFor(context, area) {
  return (context || []).filter(r => active(r) && KIND_AREA[r.kind] === area).map(r => ({ key: String(r.key), name: String(r.value) }));
}
export function allGroups(context) {
  return AREAS.flatMap(a => groupsFor(context, a).map(g => ({ ...g, area: a })));
}
export function groupName(context, group) {
  const g = (context || []).find(r => KIND_AREA[r.kind] && String(r.key) === String(group));
  return g ? String(g.value) : (group || '');
}

export function shortDate(iso) { return iso ? weekdayOf(iso) + ' ' + iso.slice(5, 7) + '.' + iso.slice(8) : ''; }

export function timeLabel(item) {
  if (item.overdue) return { text: 'OVERDUE', cls: 'overdue' };
  if (item.type === 'deadline') return { text: item.time ? 'DUE ' + item.time : 'DUE', cls: 'due' };
  if (item.time) return { text: item.time, cls: '' };
  return null;
}

export function groupOptions(context, area, selected) {
  return `<option value="">none</option>` +
    groupsFor(context, area).map(g => `<option value="${esc(g.key)}" ${g.key === selected ? 'selected' : ''}>${esc(g.name)}</option>`).join('') +
    `<option value="__new">${area === 'projects' ? '+ new project' : '+ new group'}</option>`;
}

export function wherePicker(fieldName, context, selectedWhere) {
  const [selArea, selGroup] = (selectedWhere || '').split('/');
  const pills = AREAS.map(a =>
    `<button type="button" class="wp-pill area-${a}${a === selArea ? ' on' : ''}" data-wp-area="${a}" aria-pressed="${a === selArea}">${AREA_LABEL[a]}</button>`
  ).join('');
  return `<div class="wp" data-wp data-wp-field="${esc(fieldName)}">
    <div class="wp-pills">${pills}</div>
    ${selArea ? `<select class="wp-group" data-wp-group>${groupOptions(context, selArea, selGroup)}</select>` : ''}
    <div class="wp-new" hidden><input class="wp-new-input" type="text" name="new-${esc(fieldName)}" placeholder="${selArea === 'projects' ? 'project name' : 'group name'}"><button type="button" class="btn small" data-act="wp-new-add">add</button></div>
    <input type="hidden" name="${esc(fieldName)}" value="${esc(selectedWhere || '')}" data-initial="${esc(selectedWhere || '')}">
  </div>`;
}

export function editItemForm(it, context) {
  return `<form class="wk-pop" data-form="edit-item" data-id="${esc(it.id)}">
        <input class="wk-title-input" type="text" name="title" value="${esc(it.title)}" required>
        <textarea class="wk-desc-input" name="notes" rows="2" placeholder="description (optional)">${esc(it.notes || '')}</textarea>
        <div class="wk-edit-more" hidden>
          <label class="wk-f">Date<input type="date" name="date" value="${esc(it.date || '')}" ${it.repeat === 'weekly' ? 'disabled' : ''}></label>
          ${it.repeat === 'weekly' ? '<p class="wk-note">Repeats weekly. Changes apply to every week.</p>' : ''}
          <label class="wk-f">Time<input type="time" name="time" value="${esc(it.time || '')}"></label>
          <label class="wk-f">Type<select name="type">${['deadline', 'event', 'do-date'].map(t => `<option ${t === it.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <div class="wk-f">Where${wherePicker('where', context, it.area + '/' + (it.group || ''))}</div>
        </div>
        <div class="wk-edit-foot"><button type="button" class="btn small" data-act="toggle-edit-more">more \u25b8</button><div class="row-end"><button type="button" class="btn small" data-act="edit-item" data-id="${esc(it.id)}">esc</button><button type="submit" class="btn small primary">save \u21b5</button></div></div>
      </form>`;
}

export function check(on, act, id, label, area) {
  return `<button class="chk area-${esc(area)} ${on ? 'on' : ''}" data-act="${act}" data-id="${esc(id)}" aria-label="${esc((on ? 'Mark not done: ' : 'Mark done: ') + label)}">${on ? '✓' : ''}</button>`;
}
