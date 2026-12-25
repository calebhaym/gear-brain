import { parse, isoDate, placeKey } from './parse.js';
import { lookup, candidates, compare, locationFits, nameKey } from './match.js';
import * as db from './db.js';
import { listen, say, hush, prime, keyboardOnly, canRetry, useKeyboard, talksBack, setTalksBack } from './voice.js';
import { roomArt, micArt, keyboardArt, spotKind, spotColor, spotOrder } from './draw.js';

let items = [];
const home = { said: '', result: null, undo: null };

// ---- small helpers ----

const $ = (sel) => document.querySelector(sel);

/** Builds an element. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const today = () => isoDate(new Date());
const byName = (a, b) => a.name.localeCompare(b.name);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const link = (item) => `#/item/${encodeURIComponent(item.id)}`;

function daysAgo(date) {
  const [y, m, d] = date.split('-').map(Number);
  const now = new Date();
  return Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000);
}

function niceDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  const opts = { month: 'short', day: 'numeric' };
  if (y !== new Date().getFullYear()) opts.year = 'numeric';
  const n = daysAgo(date);
  if (n === 0) return 'today';
  if (n === 1) return 'yesterday';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

// ---- reading an item's history ----

const history = (item) => [...item.events].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
const latest = (item) => history(item)[0];
const lastPut = (item) => history(item).find((e) => e.kind === 'put');
const isLent = (item) => latest(item)?.kind === 'lend';
const sameEvent = (a, b) => a.kind === b.kind && placeKey(a.place) === placeKey(b.place) && placeKey(a.spot) === placeKey(b.spot) && placeKey(a.person) === placeKey(b.person);
const lentItems = () => items.filter(isLent).sort((a, b) => latest(a).date.localeCompare(latest(b).date));

/** What came before the current entry. If someone had it, also the last different location before that. */
function before(item) {
  const [now, ...old] = history(item);
  const prev = old.find((e) => !sameEvent(e, now));
  if (prev?.kind !== 'lend') return prev ? [prev] : [];
  return [prev, old.find((e) => e.kind === 'put' && !sameEvent(e, now))].filter(Boolean);
}

function knownPlaces() {
  const spots = new Map();
  const places = new Map();
  for (const e of items.flatMap((i) => i.events).filter((x) => x.kind === 'put').sort((a, b) => b.ts - a.ts)) {
    if (e.place && !places.has(placeKey(e.place))) places.set(placeKey(e.place), e.place);
    const key = `${placeKey(e.place)}|${placeKey(e.spot)}`;
    if (e.spot && !spots.has(key)) spots.set(key, { place: e.place, spot: e.spot });
  }
  return { places: [...places.values()], spots: [...spots.values()] };
}
const knownPeople = () => [...new Map(items.flatMap((i) => i.events).filter((e) => e.person).map((e) => [placeKey(e.person), e.person])).values()];

// ---- saving ----

const flag = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

function countChange() {
  try { localStorage.setItem('gb-changes', String(Number(localStorage.getItem('gb-changes') || 0) + 1)); } catch { /* storage off */ }
}

async function store(item, photo) {
  item.updatedAt = Date.now();
  await db.saveItem(item, photo);
  const at = items.findIndex((i) => i.id === item.id);
  if (at < 0) items.push(item); else items[at] = item;
  countChange();
  navigator.storage?.persist?.().catch(() => {});
}

let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3500);
}

async function guard(work) {
  try { return await work(); } catch (err) {
    console.error(err);
    toast(err?.name === 'QuotaExceededError' ? 'Not saved: this device is out of storage.' : `Not saved: ${err?.message || 'something went wrong'}`);
    return undefined;
  }
}

/** A button that needs a second tap, for things that can't be undone. */
function twoTap(label, sure, action) {
  let armed = false;
  const btn = h('button', { type: 'button', class: 'btn danger', onclick: () => {
    if (armed) return action();
    armed = true;
    btn.textContent = sure;
    btn.classList.add('armed');
    setTimeout(() => { armed = false; btn.textContent = label; btn.classList.remove('armed'); }, 5000);
  } }, label);
  return btn;
}

// ---- shared pieces ----

function tape(e, big = false) {
  if (!e) return h('span', { class: 'tapes' }, h('span', { class: 'tape blank' }, 'No location yet'));
  const size = big ? ' big' : '';
  if (e.kind === 'lend') return h('span', { class: `tapes${size}` }, h('span', { class: 'tape lent' }, `Lent to ${e.person}`));
  return h('span', { class: `tapes${size}` },
    e.place && h('span', { class: 'tape room' }, e.place),
    e.spot && h('span', { class: 'tape' }, e.spot));
}

function photoImg(item, className = 'thumb') {
  const img = h('img', { class: className, alt: `Photo of ${item.name}`, hidden: true });
  db.getPhoto(item.id).then((data) => { if (data) { img.src = data; img.hidden = false; } }).catch(() => {});
  return img;
}

function row(item, extra) {
  const now = latest(item);
  return h('li', {}, h('a', { class: 'row', href: link(item) },
    h('span', { class: 'row-main' }, h('span', { class: 'row-name' }, item.name), tape(now), now && h('span', { class: 'when' }, extra || niceDate(now.date))),
    photoImg(item)));
}

const list = (some, extra) => h('ul', { class: 'list' }, some.map((i) => row(i, extra?.(i))));

function answer(item, picture = false) {
  const now = latest(item);
  return h('article', { class: 'answer' },
    h('div', { class: 'answer-top' }, h('h2', {}, h('a', { href: link(item) }, item.name)), photoImg(item, 'photo-md')),
    tape(now, true),
    now && h('p', { class: 'when' }, `${now.kind === 'lend' ? 'Since' : 'Put there'} ${niceDate(now.date)}`),
    picture && now?.kind === 'put' && roomDiagram(placeKey(now.place) || NO_ROOM, item),
    before(item).map((e) => h('div', { class: 'before' }, h('span', { class: 'when' }, 'Before that'), tape(e), h('span', { class: 'when' }, niceDate(e.date)))),
    h('div', { class: 'actions' }, ...itemActions(item), h('a', { class: 'btn quiet', href: link(item) }, 'History')));
}

function itemActions(item) {
  const from = lastPut(item);
  const spot = { place: from?.place || '', spot: from?.spot || '' };
  return isLent(item)
    ? [h('button', { type: 'button', class: 'btn', onclick: () => openForm({ item, kind: 'put', ...spot, title: `Where is ${item.name} now?` }) }, 'Got it back')]
    : [h('button', { type: 'button', class: 'btn', onclick: () => openForm({ item, kind: 'put', title: `Move ${item.name}` }) }, 'Move it'),
      h('button', { type: 'button', class: 'btn', onclick: () => openForm({ item, kind: 'lend', title: `Lend out ${item.name}` }) }, 'Lend it')];
}

// ---- understanding a sentence ----

/** Shows something on the answer page. */
function show(result) {
  home.result = result;
  if (location.hash === '#/answer') render(); else location.hash = '#/answer';
}

function submit(text, { spoken = false } = {}) {
  const r = parse(text, knownPlaces());
  if (r.type === 'empty') return;
  home.said = text;
  if (['put', 'return', 'lend'].includes(r.type)) { openCheck(r, text, spoken); return; }
  if (r.type === 'unknown') {
    const found = r.negative ? { sure: [], maybe: [] } : lookup(r.item, items);
    // Just a name, like "drill": show it if we know it, otherwise offer to save it.
    if (!found.sure.length && !found.maybe.length) {
      openFromSentence({ ...r, type: 'put', place: '', spot: '' }, text, 'I couldn’t tell where it is. Fill in what’s missing.');
      if (spoken) say('I didn’t catch where it is.');
      return;
    }
    r.type = 'ask';
    r.bare = true;
  }
  show(r);
  if (spoken) say(outLoud(r));
}

const spokenPlace = (e) => (e.kind === 'lend' ? `${e.person} has it` : [e.place, e.spot].filter(Boolean).join(', '));

function outLoud(r) {
  const names = (some) => some.slice(0, 5).map((i) => i.name).join(', ');
  if (r.type === 'ask') {
    const { sure, maybe } = lookup(r.item, items);
    if (sure.length) return sure.slice(0, 2).filter((m) => latest(m.item)).map((m) => `${m.item.name}: ${spokenPlace(latest(m.item))}.`).join(' ');
    return maybe.length ? `I’m not sure. The closest thing I have is ${maybe[0].item.name}.` : `I don’t have ${r.item} saved yet.`;
  }
  const found = r.type === 'browse' ? browse(r.where) : lentTo(r);
  return found.length ? `${plural(found.length, 'thing')}. ${names(found)}.` : 'Nothing there.';
}

const browse = (where) => items.filter((i) => latest(i)?.kind === 'put' && locationFits(where, latest(i).place, latest(i).spot)).sort(byName);
const lentTo = (r) => lentItems().filter((i) => r.type === 'lentAll' || compare(r.person, latest(i).person).score >= 0.6);

function openFromSentence(r, said, warning) {
  openForm({
    kind: r.type === 'lend' ? 'lend' : 'put', back: r.type === 'return', name: r.item, place: r.place || '', spot: r.spot || '',
    person: r.type === 'lend' ? r.person : '', date: r.date, said, warning, guessedPlace: r.guessedPlace,
  });
}

// ---- say it back, then save ----

let stopAuto = () => {};

/**
 * The quick check. When everything is clear it reads the answer back and, if it was spoken, saves
 * by itself after a few seconds. If anything is missing or in doubt it stops and asks.
 */
function openCheck(r, said, spoken) {
  const sheet = $('#sheet');
  const lend = r.type === 'lend';
  const { exact, similar } = candidates(r.item, items);
  const options = exact.length ? exact : similar;
  const unsure = exact.length > 1 || (!exact.length && similar.length > 0);
  const missing = lend ? !r.person : !r.place && !r.spot && r.type !== 'return';

  const toForm = (warning) => openFromSentence(r, said, warning);
  if (missing) {
    const need = lend ? 'Who has it? Fill in a name.' : 'Where is it? Fill in what’s missing.';
    toForm(need);
    if (spoken) say(need.split('?')[0] + '?');
    return;
  }

  const finish = (old) => {
    let { place, spot } = r;
    if (r.type === 'return' && !place && !spot) {
      const from = old && lastPut(old);
      if (!from) { toForm('Where is it now? Fill in what’s missing.'); if (spoken) say('Where is it now?'); return null; }
      ({ place, spot } = from);
    }
    return { id: newId(), kind: lend ? 'lend' : 'put', place: lend ? '' : place, spot: lend ? '' : spot, person: lend ? r.person : '', date: r.date, ts: Date.now(), said };
  };
  const saveAs = (old) => { const entry = finish(old); if (entry) { stopAuto(); guard(() => commit({ old, label: r.item, entry })); } };

  const bottom = h('div', { class: 'check-more' },
    h('button', { type: 'button', class: 'btn big', onclick: () => { hush(); toForm(); } }, 'Fix it'),
    h('button', { type: 'button', class: 'btn big quiet', onclick: () => sheet.close() }, 'Don’t save'));
  const draw = (...kids) => {
    stopAuto();
    sheet.replaceChildren(h('div', { class: 'stack check' }, h('p', { class: 'when' }, 'I heard ', h('q', {}, said)), kids, bottom));
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    const title = $('#sheet-title');
    title.tabIndex = -1;
    title.focus();
  };

  if (unsure) {
    const one = options.length === 1 && options[0].item.name;
    draw(h('h2', { id: 'sheet-title' }, one ? `Is this your ${one}?` : `Which one is “${r.item}”?`),
      options.map((m) => h('button', { type: 'button', class: 'choice', onclick: () => saveAs(m.item) },
        h('span', { class: 'answer-top' }, h('b', {}, one ? 'Yes, same one' : m.item.name), photoImg(m.item)), tape(latest(m.item)))),
      h('button', { type: 'button', class: 'choice', onclick: () => saveAs(null) }, h('b', {}, one ? 'No, it’s a new one' : 'None of these, it’s new')));
    if (spoken) say(one ? `Is this your ${one}?` : `Which ${r.item} is it?`);
    return;
  }

  const old = exact[0]?.item || null;
  const entry = finish(old);
  if (!entry) return;
  const name = old?.name || r.item;
  const label = h('span', {}, 'Save now');
  const save = h('button', { type: 'button', class: 'btn primary big save-now', onclick: () => saveAs(old) }, label);
  draw(h('h2', { id: 'sheet-title' }, name), tape(entry, true),
    entry.date !== today() && h('p', { class: 'when' }, `Date: ${niceDate(entry.date)}`),
    old && latest(old) && h('p', { class: 'when' }, 'It was: ', spokenPlace(latest(old))),
    save);
  if (!spoken) return;

  // Counts down where they can see it. Fix it, Don't save, or leaving the app all stop it.
  let left = 5;
  let talking = true;
  const tick = () => {
    label.textContent = left > 0 ? `Saving in ${left}` : 'Saving';
    if (left <= 0 && !talking) { saveAs(old); return; }
    left--;
  };
  save.classList.add('counting');
  const timer = setInterval(tick, 1000);
  const away = () => { if (document.hidden) stopAuto(); };
  document.addEventListener('visibilitychange', away);
  stopAuto = () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', away);
    save.classList.remove('counting');
    label.textContent = 'Save now';
    stopAuto = () => {};
  };
  tick();
  say(`Got it. ${lend ? `${entry.person} has the ${name}` : `${name}. ${spokenPlace(entry)}`}.`).then(() => { talking = false; });
}

/** Saves one entry onto an item, old or new, and shows it with an Undo. */
async function commit({ old, label, entry, photo, learn = true }) {
  const item = old ? { ...old, aliases: [...old.aliases], events: old.events.filter((e) => e.id !== entry.id).concat(entry) } : { id: newId(), name: label, aliases: [], events: [entry] };
  // You said it's the same thing, so this word finds it from now on.
  if (old && learn && ![old.name, ...old.aliases].some((n) => nameKey(n) === nameKey(label))) item.aliases.push(label);
  await store(item, photo);
  $('#sheet').close();
  if (learn) {
    home.undo = photo === undefined ? { id: item.id, was: old } : null;
    show({ type: 'saved', id: item.id });
  }
  toast(latest(item).id === entry.id || !learn ? 'Saved' : 'Saved to its history. A newer entry is still the current one.');
  return item;
}

const undo = () => guard(async () => {
  const { id, was } = home.undo;
  if (was) await store({ ...was });
  else { await db.deleteItem(id); items = items.filter((i) => i.id !== id); countChange(); }
  home.undo = null;
  home.result = null;
  toast('Undone. Nothing was saved.');
  location.hash = '#/';
});

// ---- talking ----

let hearing = null;

function openTalk(...kids) {
  const pane = $('#talk');
  pane.replaceChildren(h('div', { class: 'stack' }, kids, h('button', { type: 'button', class: 'btn big quiet', onclick: () => pane.close() }, 'Cancel')));
  if (!pane.open) pane.showModal();
}

/** The one button for everything: listens if the phone allows it, otherwise opens the keyboard's own microphone. */
function talk() {
  if ($('#sheet').open) $('#sheet').close();
  if (keyboardOnly()) { prime(); typeIt({ dictate: true }); return; }
  const words = h('p', { class: 'heard', 'aria-live': 'polite' }, 'Go ahead, I’m listening');
  const tip = h('p', { class: 'when' }, 'Stop talking when you’re done. I’ll do the rest.');
  openTalk(h('div', { class: 'ear', id: 'talk-title', role: 'img', 'aria-label': 'Listening' }, micArt()), words, tip,
    h('button', { type: 'button', class: 'btn primary big', onclick: () => hearing?.finish() }, 'Done'),
    h('button', { type: 'button', class: 'btn big', onclick: () => { stopHearing(); typeIt({ dictate: true }); } }, 'Use the keyboard'));
  hearing = listen({
    onWords: (t) => { words.textContent = t; words.classList.add('live'); },
    onSlow: () => { tip.textContent = 'If your phone asks to use the microphone, tap Allow.'; },
    onDone: (t) => { hearing = null; $('#talk').close(); submit(t, { spoken: true }); },
    onFail: (why) => {
      hearing = null;
      if (!$('#talk').open) return;
      if (why === 'silence') {
        openTalk(h('h2', { id: 'talk-title' }, 'I didn’t hear anything'),
          h('button', { type: 'button', class: 'btn primary big', onclick: talk }, 'Try again'),
          h('button', { type: 'button', class: 'btn big', onclick: () => typeIt({ dictate: true }) }, 'Use the keyboard'));
      } else typeIt({ dictate: true, switched: true });
    },
  });
}

const stopHearing = () => { const e = hearing; hearing = null; e?.cancel(); };

/** The text box. With dictate, it explains the keyboard microphone and goes by itself after a pause. */
function typeIt({ dictate = false, switched = false } = {}) {
  let timer;
  let dictated = false;
  let size = 0;
  const go = () => { clearTimeout(timer); const t = box.value.trim(); if (!t) { box.focus(); return; } $('#talk').close(); submit(t, { spoken: dictated }); };
  const box = h('textarea', {
    id: 'say', rows: 3, enterKeyHint: 'go', autocapitalize: 'sentences', placeholder: 'The drill is in the blue bin in the garage',
    oninput: () => {
      const added = box.value.length - size;
      size = box.value.length;
      // The keyboard's microphone drops in whole words at once; fingers add a letter at a time.
      if (dictate && added >= 4) dictated = true;
      clearTimeout(timer);
      const kind = parse(box.value, knownPlaces()).type;
      if (dictated && !['unknown', 'empty'].includes(kind)) timer = setTimeout(() => { if (box.isConnected && $('#talk').open) go(); }, 2500);
    },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } },
  });
  openTalk(
    h('h2', { id: 'talk-title' }, h('label', { htmlFor: 'say' }, dictate ? 'Tap the box, then the microphone' : 'Type it here')),
    switched && h('p', { class: 'hint' }, 'This phone won’t let the app listen by itself, so we’ll use the keyboard’s microphone. I’ll remember that.'),
    box,
    dictate && h('div', { class: 'keyboard-help' }, keyboardArt(), h('p', {}, 'It’s at the bottom of the keyboard. Talk, then stop. I’ll do the rest.')),
    h('button', { type: 'button', class: 'btn primary big', onclick: go }, 'Done'),
    dictate && h('details', {}, h('summary', {}, 'No microphone on the keyboard?'), h('p', {}, 'On an iPhone, open Settings, General, Keyboard, and turn on Enable Dictation. Then come back here.')));
  box.focus(); // straight from the tap, so the phone brings up its keyboard
}

// ---- the toolbox (menu) ----

function openDrawer(e) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  e.preventDefault();
  const drawer = e.currentTarget;
  drawer.classList.add('open');
  setTimeout(() => { location.hash = drawer.getAttribute('href'); }, 240);
}

function viewMenu() {
  const out = lentItems().length;
  const places = new Set(items.filter((i) => latest(i)?.kind === 'put').map((i) => placeKey(latest(i).place) || NO_ROOM)).size;
  const drawer = (href, label, hint, loud) => h('li', {}, h('a', { class: 'drawer', href, onclick: openDrawer },
    h('span', { class: 'tape' }, label), h('span', { class: `drawer-hint${loud ? ' loud' : ''}` }, hint), h('span', { class: 'pull', 'aria-hidden': 'true' })));
  const due = items.length > 0 && Number(flag('gb-changes') || 0) >= 10;
  return h('div', { class: 'shop' },
    h('div', { class: 'chest' },
      h('div', { class: 'grip', 'aria-hidden': 'true' }),
      h('header', { class: 'lid' },
        h('h1', {}, h('span', { class: 'tape' }, 'Gear'), ' ', h('span', { class: 'tape room' }, 'Brain')),
        h('button', { type: 'button', class: 'talk', onclick: talk }, h('span', { class: 'talk-mic' }, micArt()), h('span', {}, 'Tap to talk')),
        h('p', { class: 'examples' }, '“The drill is in the blue bin in the garage”', h('br'), '“Where’s the drill?”'),
        h('button', { type: 'button', class: 'type-link', onclick: () => { prime(); typeIt(); } }, 'Type it instead')),
      h('ul', { class: 'drawers' },
        drawer('#/find', 'Find it', items.length ? plural(items.length, 'thing') : 'Nothing yet'),
        drawer('#/places', 'My places', places ? plural(places, 'place') : 'None yet'),
        drawer('#/lent', 'Lent out', out ? `${out} out` : 'All home', out > 0),
        drawer('#/backup', 'Backup', due ? 'Time to back up' : 'Settings', due))),
    h('div', { class: 'casters', 'aria-hidden': 'true' }, h('i'), h('i')));
}

// ---- find ----

function viewFind() {
  const results = h('div', { 'aria-live': 'polite' });
  const draw = () => {
    const q = box.value.trim();
    if (!q) { results.replaceChildren(items.length ? list([...items].sort(byName)) : h('p', {}, 'Nothing saved yet. Tap Talk and say where something is.')); return; }
    const { sure, maybe } = lookup(q, items);
    const there = items.filter((i) => latest(i)?.kind === 'put' && locationFits(q, latest(i).place, latest(i).spot));
    const typing = items.filter((i) => [i.name, ...i.aliases].some((n) => n.toLowerCase().includes(q.toLowerCase())));
    const found = [...new Set([...sure.map((m) => m.item), ...typing, ...maybe.map((m) => m.item), ...there])];
    results.replaceChildren(found.length ? list(found) : h('p', {}, `Nothing like “${q}” yet.`));
  };
  const box = h('input', { id: 'find', type: 'search', placeholder: 'drill', autocomplete: 'off', enterKeyHint: 'search', oninput: draw,
    onkeydown: (e) => { if (e.key === 'Enter' && box.value.trim()) submit(box.value); } });
  draw();
  return page('Find it', h('div', { class: 'field' }, h('label', { htmlFor: 'find' }, 'What are you looking for?'), box), results);
}

// ---- answers ----

function viewAnswer() {
  const r = home.result;
  if (!r) return viewMenu();
  return page(r.type === 'saved' ? 'Saved' : 'Here it is', answerFor(r));
}

function answerFor(r) {
  const saveInstead = h('button', { type: 'button', class: 'btn quiet', onclick: () => openForm({ kind: 'put', name: r.item, said: home.said }) }, `Save “${r.item}” as something new`);
  if (r.type === 'saved') {
    const item = items.find((i) => i.id === r.id);
    if (!item) return h('p', {}, 'That item was deleted.');
    const picker = photoPicker(null, (data) => guard(async () => { await store({ ...items.find((i) => i.id === item.id) }, data); home.undo = null; toast('Photo saved'); render(); }));
    db.getPhoto(item.id).then((data) => { picker.el.hidden = Boolean(data); });
    return [answer(item, true), h('div', { class: 'actions' }, home.undo?.id === item.id && h('button', { type: 'button', class: 'btn', onclick: undo }, 'Undo')), picker.el];
  }
  if (r.type === 'ask') {
    const { sure, maybe } = lookup(r.item, items);
    if (sure.length) {
      return [
        sure.length > 1 && h('p', { class: 'note' }, `${sure.length} things match “${r.item}”`),
        ...sure.slice(0, 5).map((m, i) => answer(m.item, i === 0)),
        maybe.length > 0 && h('section', {}, h('h3', {}, 'Could also be'), list(maybe.slice(0, 4).map((m) => m.item))),
        r.bare && saveInstead,
      ];
    }
    const others = maybe.slice(0, 5).map((m) => m.item);
    return h('section', { class: 'answer' },
      h('h2', {}, `Nothing saved as “${r.item}”`),
      others.length ? [h('p', {}, 'The closest things I have:'), list(others)] : h('p', {}, 'Say where it is and I’ll remember it from now on.'),
      items.length > 0 && teach(r.item), saveInstead);
  }
  if (r.type === 'browse') {
    const found = browse(r.where);
    const rooms = new Set(found.map((i) => placeKey(latest(i).place) || NO_ROOM));
    return h('section', {}, h('h2', {}, `${plural(found.length, 'thing')} in ${r.where}`),
      found.length ? (rooms.size === 1 && inPlace([...rooms][0]).length === found.length ? roomDiagram([...rooms][0]) : list(found)) : h('p', {}, 'Nothing saved there. Check My places for the name you used.'));
  }
  const lent = lentTo(r);
  const title = r.type === 'lentAll' ? `${plural(lent.length, 'thing')} lent out` : `${r.person} has ${plural(lent.length, 'thing')}`;
  return h('section', {}, h('h2', {}, title), lent.length > 0 && list(lent, (i) => `since ${niceDate(latest(i).date)}`));
}

/** "It goes by another name": teaches the app that one word means an item it already has. */
function teach(word) {
  const select = h('select', { id: 'teach' }, h('option', { value: '' }, 'Pick the item'), [...items].sort(byName).map((i) => h('option', { value: i.id }, i.name)));
  select.addEventListener('change', () => guard(async () => {
    const item = items.find((i) => i.id === select.value);
    if (!item) return;
    await store({ ...item, aliases: [...item.aliases, word] });
    toast(`Got it. “${word}” means ${item.name}.`);
    render();
  }));
  return h('div', { class: 'field' }, h('label', { htmlFor: 'teach' }, `Saved under another name? Tell me what “${word}” is.`), select);
}

// ---- places, drawn ----

const NO_ROOM = '~none';
const inPlace = (key) => items.filter((i) => latest(i)?.kind === 'put' && (placeKey(latest(i).place) || NO_ROOM) === key);

function viewPlaces() {
  const groups = new Map();
  for (const i of items) {
    const e = latest(i);
    if (e?.kind !== 'put') continue;
    const key = placeKey(e.place) || NO_ROOM;
    if (!groups.has(key)) groups.set(key, { name: e.place || 'No room given', n: 0 });
    groups.get(key).n++;
  }
  const sorted = [...groups].sort(([a, x], [b, y]) => (a === NO_ROOM) - (b === NO_ROOM) || x.name.localeCompare(y.name));
  return page('My places', sorted.length
    ? h('ul', { class: 'rooms' }, sorted.map(([key, g]) => h('li', {}, h('a', { class: 'room-tile', href: `#/places/${encodeURIComponent(key)}` },
      roomArt(key === NO_ROOM ? '' : g.name), h('span', { class: 'tape room' }, g.name), h('span', { class: 'when' }, plural(g.n, 'thing'))))))
    : h('p', {}, 'No places yet. Say where something is, and its room gets drawn here.'));
}

function viewPlace(key) {
  const here = inPlace(key);
  const title = key === NO_ROOM ? 'No room given' : here.length ? latest(here[0]).place : 'Empty place';
  return page(title, h('a', { class: 'back', href: '#/places' }, 'All places'), here.length ? roomDiagram(key) : h('p', {}, 'Nothing is here right now.'));
}

/** Draws a room: hooks and shelves up high, benches and drawers below, bins on the floor. With focus, points at one item. */
function roomDiagram(key, focus) {
  const spots = new Map();
  for (const i of inPlace(key).sort(byName)) {
    const { spot } = latest(i);
    if (!spots.has(placeKey(spot))) spots.set(placeKey(spot), { name: spot, items: [] });
    spots.get(placeKey(spot)).items.push(i);
  }
  let units = [...spots.values()].sort((a, b) => spotOrder(a.name, b.name));
  const isHit = (u) => Boolean(focus) && u.items.some((i) => i.id === focus.id);
  let hidden = 0;
  if (focus) { // keep the picture small: the right spot and what's just above and below it
    const at = units.findIndex(isHit);
    hidden = units.length;
    units = units.slice(Math.max(0, at - 1), at + 2);
    hidden -= units.length;
  }
  const tag = (i, hit) => h('a', { class: `tag${hit ? ' here' : ''}`, href: link(i) }, photoImg(i, 'tag-photo'), i.name);
  const name = key === NO_ROOM ? '' : latest(inPlace(key)[0])?.place;
  return h('div', { class: 'roomview' },
    h('div', { class: 'room-sign' }, roomArt(name), h('span', { class: 'tape room' }, name || 'No room given')),
    h('div', { class: 'units' }, units.map((u) => {
      const hit = isHit(u);
      const rest = u.items.length - (hit ? 1 : 0);
      const color = spotColor(u.name);
      return h('section', { class: `unit k-${spotKind(u.name)}${color ? ` c-${color}` : ''}${hit ? ' hit' : ''}${focus && !hit ? ' dim' : ''}` },
        h('div', { class: 'stuff' }, focus ? hit && [tag(focus, true), rest > 0 && h('span', { class: 'when' }, `and ${plural(rest, 'more thing')}`)] : u.items.map((i) => tag(i))),
        h('div', { class: 'front' }, h('span', { class: 'tape' }, u.name || 'Somewhere in here')));
    })),
    hidden > 0 && h('a', { class: 'back', href: `#/places/${encodeURIComponent(key)}` }, `See ${plural(hidden, 'more spot')}`));
}

// ---- lent out ----

function viewLent() {
  const lent = lentItems();
  return page('Lent out', lent.length ? lent.map((i) => {
    const e = latest(i);
    const n = daysAgo(e.date);
    return h('article', { class: 'answer' },
      h('div', { class: 'answer-top' }, h('h2', {}, h('a', { href: link(i) }, i.name)), photoImg(i, 'photo-md')),
      tape(e, true),
      h('p', { class: 'when' }, `Since ${niceDate(e.date)}${n > 1 ? `, ${n} days` : ''}`),
      h('div', { class: 'actions' }, itemActions(i)));
  }) : h('p', {}, 'Nobody has your stuff right now. To lend something, tap Talk and say “I lent the ladder to Mike.”'));
}

// ---- one item ----

function viewItem(id) {
  const item = items.find((i) => i.id === id);
  if (!item) return page('Not found', h('p', {}, 'That item was deleted or never saved.'), h('a', { class: 'btn', href: '#/' }, 'Back to the toolbox'));
  const name = h('input', { id: 'name', value: item.name, autocomplete: 'off' });
  const also = h('input', { id: 'also', value: item.aliases.join(', '), autocomplete: 'off', placeholder: 'drill, impact' });
  const photo = photoPicker(null, async (data) => guard(async () => { await store({ ...item }, data); toast(data ? 'Photo saved' : 'Photo removed'); render(); }));
  db.getPhoto(id).then((data) => data && photo.show(data));
  return page(item.name,
    tape(latest(item), true),
    latest(item) && h('p', { class: 'when' }, `${isLent(item) ? 'Since' : 'Put there'} ${niceDate(latest(item).date)}`),
    h('div', { class: 'actions' }, itemActions(item)),
    photo.el,
    h('section', {}, h('h3', {}, 'History'),
      h('ol', { class: 'list history' }, history(item).map((e) => h('li', {}, h('div', { class: 'row' },
        h('span', { class: 'row-main' }, tape(e), h('span', { class: 'when' }, niceDate(e.date)), e.said && h('q', {}, e.said)),
        h('button', { type: 'button', class: 'btn small', 'aria-label': `Edit entry from ${niceDate(e.date)}`, onclick: () => openForm({ item, event: e, ...e, title: 'Fix this entry' }) }, 'Edit')))))),
    h('form', { class: 'stack', onsubmit: (ev) => { ev.preventDefault(); guard(async () => {
      if (!name.value.trim()) { toast('Give it a name first.'); name.focus(); return; }
      const aliases = also.value.split(',').map((s) => s.trim()).filter(Boolean);
      await store({ ...item, name: name.value.trim(), aliases });
      toast('Saved');
      render();
    }); } },
    h('h3', {}, 'Name'),
    h('div', { class: 'field' }, h('label', { htmlFor: 'name' }, 'Item name'), name),
    h('div', { class: 'field' }, h('label', { htmlFor: 'also' }, 'Also called (separate with commas)'), also),
    h('button', { class: 'btn', type: 'submit' }, 'Save name')),
    twoTap('Delete item', 'Tap again to delete it and its history', () => guard(async () => {
      await db.deleteItem(item.id);
      items = items.filter((i) => i.id !== item.id);
      if (home.result?.id === item.id) home.result = null;
      countChange();
      toast(`${item.name} deleted`);
      location.hash = '#/';
    })));
}

function photoPicker(start, onChange) {
  const img = h('img', { class: 'photo-lg', alt: 'Item photo', hidden: true });
  const input = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', 'aria-label': 'Choose a photo' });
  const add = h('button', { type: 'button', class: 'btn', onclick: () => input.click() }, 'Add photo');
  const remove = h('button', { type: 'button', class: 'btn quiet', hidden: true, onclick: () => { show(null); onChange(null); } }, 'Remove photo');
  const show = (data) => {
    img.hidden = remove.hidden = !data;
    if (data) img.src = data; else img.removeAttribute('src');
    add.textContent = data ? 'Change photo' : 'Add photo';
  };
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try { const data = await shrink(file); show(data); onChange(data); } catch { toast('That photo couldn’t be opened. Try another one.'); }
  });
  if (start) show(start);
  return { el: h('div', { class: 'photo' }, img, h('div', { class: 'actions' }, add, remove), input), show };
}

/** Photos are shrunk to about 1000 pixels so hundreds fit on a phone. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = h('canvas', { width: Math.round(img.naturalWidth * scale), height: Math.round(img.naturalHeight * scale) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75);
  } finally { URL.revokeObjectURL(url); }
}

// ---- the check screen ----

/**
 * One form for everything that changes a location.
 * f.item  = already know which item (from its page)      f.event = fixing an old entry
 * f.name  = heard in a sentence, so work out which item it is, and ask when unsure
 */
function openForm(f) {
  stopAuto();
  const sheet = $('#sheet');
  const state = { kind: f.kind, photo: undefined, choice: null }; // choice: null, 'new', or an item id
  const fromSentence = !f.item;

  const input = (id, value, props = {}) => h('input', { id, value: value || '', autocomplete: 'off', ...props });
  const name = input('f-name', f.name, { autocapitalize: 'sentences' });
  const place = input('f-place', f.place, { list: 'dl-places', placeholder: 'Garage' });
  const spot = input('f-spot', f.spot, { list: 'dl-spots', placeholder: 'Blue bin' });
  const person = input('f-person', f.person, { list: 'dl-people', placeholder: 'Mike', autocapitalize: 'words' });
  const date = input('f-date', f.date || today(), { type: 'date', max: today() });
  const error = h('p', { class: 'error', role: 'alert' });
  const which = h('div', {});
  const known = knownPlaces();
  const datalist = (id, values) => h('datalist', { id }, values.map((v) => h('option', { value: v })));
  const field = (label, el, note) => h('div', { class: 'field' }, h('label', { htmlFor: el.id }, label), el, note && h('p', { class: 'when' }, note));

  const matches = () => candidates(name.value, items);
  const target = () => {
    if (f.item) return f.item;
    if (state.choice === 'new') return null;
    if (state.choice) return items.find((i) => i.id === state.choice) || null;
    const { exact } = matches();
    return exact.length === 1 ? exact[0].item : null;
  };

  const drawWhich = () => {
    if (!fromSentence) return;
    const { exact, similar } = matches();
    const pick = (value) => { state.choice = value; error.textContent = ''; drawWhich(); drawBack(); };
    const now = target();
    const option = (value, label, sub) => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(state.choice === value), onclick: () => pick(value) }, h('b', {}, label), sub);
    const options = exact.length ? exact : similar;
    if (!name.value.trim()) which.replaceChildren();
    else if (!options.length) which.replaceChildren(h('p', { class: 'when' }, 'New item'));
    else if (exact.length === 1 && !state.choice) {
      which.replaceChildren(h('div', { class: 'known' }, h('p', {}, 'Updates your ', h('b', {}, now.name), '. Last seen:'), tape(latest(now)),
        h('button', { type: 'button', class: 'btn small', onclick: () => pick('new') }, 'It’s a different one')));
    } else {
      which.replaceChildren(h('div', { class: 'ask-same', role: 'group', 'aria-label': 'Is this something you already have?' },
        h('p', {}, h('b', {}, options.length === 1 ? `Is this your ${options[0].item.name}?` : 'Is this one of these?')),
        options.map((m) => option(m.item.id, `Same item: ${m.item.name}`, tape(latest(m.item)))),
        option('new', 'New item', h('span', { class: 'when' }, `Saves “${name.value.trim()}” separately`))));
    }
  };

  // "Mike returned the drill" with no location: suggest where it was before it was lent.
  let filledBack = false;
  const drawBack = () => {
    if (!f.back || f.place || f.spot) return;
    const from = target() && lastPut(target());
    if (from && !place.value && !spot.value) { place.value = from.place; spot.value = from.spot; filledBack = true; backNote.hidden = false; }
    else if (!from && filledBack) { place.value = spot.value = ''; filledBack = false; backNote.hidden = true; }
  };
  const backNote = h('p', { class: 'when', hidden: true }, 'Filled in with where it was before you lent it. Change it if it went somewhere else.');

  const where = h('div', { class: 'stack' }, field('Room or place', place, f.guessedPlace && 'Filled in because you’ve used this spot before.'), field('Exact spot', spot), backNote);
  const who = h('div', { class: 'stack' }, field('Who has it', person));
  const kinds = [['put', 'Put away'], ['lend', 'Lent out']].map(([value, label]) => h('button', { type: 'button', class: 'seg', onclick: () => { state.kind = value; drawKind(); } }, label));
  const drawKind = () => {
    where.hidden = state.kind !== 'put';
    who.hidden = state.kind !== 'lend';
    kinds.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 0) === (state.kind === 'put'))));
  };
  name.addEventListener('input', () => { state.choice = null; drawWhich(); drawBack(); });

  const fail = (message, el) => { error.textContent = message; el?.focus(); error.scrollIntoView({ block: 'nearest' }); };

  const save = () => guard(async () => {
    const label = name.value.trim();
    if (fromSentence && !label) return fail('What is the item called?', name);
    if (fromSentence && !state.choice) {
      const { exact, similar } = matches();
      if (exact.length > 1 || (!exact.length && similar.length)) return fail('Is it something you already have? Pick Same item or New item.', which.querySelector('.choice'));
    }
    if (state.kind === 'put' && !place.value.trim() && !spot.value.trim()) return fail('Where is it? Fill in a room or a spot.', place);
    if (state.kind === 'lend' && !person.value.trim()) return fail('Who has it? Fill in a name.', person);
    if (!date.value) return fail('Pick a date.', date);
    if (date.value > today()) return fail('That date hasn’t happened yet.', date);

    const put = state.kind === 'put';
    const entry = {
      id: f.event?.id || newId(), kind: state.kind,
      place: put ? place.value.trim() : '', spot: put ? spot.value.trim() : '', person: put ? '' : person.value.trim(),
      date: date.value, ts: f.event?.ts || Date.now(), said: f.said || '',
    };
    const old = target();
    await commit({ old, label, entry, photo: state.photo, learn: fromSentence });
    render();
  });

  const picker = f.event ? null : photoPicker(null, (data) => { state.photo = data || undefined; });
  sheet.replaceChildren(h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save(); } },
    h('h2', { id: 'sheet-title' }, f.title || 'Check this'),
    fromSentence && f.said && h('q', {}, f.said),
    f.warning && h('p', { class: 'hint' }, f.warning),
    fromSentence && [field('Item', name), which],
    h('div', { class: 'segs', role: 'group', 'aria-label': 'What happened' }, kinds),
    where, who, field('Date', date), picker?.el, error,
    h('div', { class: 'sheet-buttons' },
      h('button', { type: 'button', class: 'btn', onclick: () => sheet.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, 'Save')),
    fromSentence && f.said && f.name && h('button', { type: 'button', class: 'btn quiet', onclick: () => { sheet.close(); show({ type: 'ask', item: name.value.trim() || f.name }); } }, 'I was asking, not saving'),
    f.event && f.item.events.length > 1 && twoTap('Delete this entry', 'Tap again to delete it', () => guard(async () => {
      await store({ ...f.item, events: f.item.events.filter((e) => e.id !== f.event.id) });
      sheet.close();
      toast('Entry deleted');
      render();
    })),
    datalist('dl-places', known.places), datalist('dl-spots', [...new Set(known.spots.map((s) => s.spot))]), datalist('dl-people', knownPeople())));
  drawKind();
  drawWhich();
  drawBack();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  // Keep the phone keyboard down so the whole answer can be read first.
  const title = $('#sheet-title');
  title.tabIndex = -1;
  title.focus();
}

// ---- backup ----

function viewBackup() {
  let last = null;
  let changes = 0;
  try { last = localStorage.getItem('gb-backup'); changes = Number(localStorage.getItem('gb-changes') || 0); } catch { /* storage off */ }
  const area = h('div', { 'aria-live': 'polite' });
  const file = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', 'aria-label': 'Choose a backup file' });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try { area.replaceChildren(importChoices(db.readBackup(await f.text()))); } catch (err) { area.replaceChildren(h('p', { class: 'error' }, err.message)); }
  });
  return page('Backup',
    h('p', {}, 'Everything is saved on this device only. If you lose the phone or delete the app, a backup file is the only way to get it back.'),
    h('p', { class: 'when' }, last ? `Last backup ${niceDate(last)}, ${plural(changes, 'change')} since.` : 'No backup made yet.'),
    h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn primary', disabled: !items.length, onclick: () => guard(() => exportBackup(area)) }, `Export ${plural(items.length, 'item')}`),
      h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'Import a backup')),
    file, area,
    h('section', { class: 'stack' }, h('h3', {}, 'Voice'),
      h('button', { type: 'button', class: 'btn', role: 'switch', 'aria-checked': String(talksBack()), onclick: () => { setTalksBack(!talksBack()); prime(); render(); } }, talksBack() ? 'Talks back: on' : 'Talks back: off'),
      canRetry() && h('button', { type: 'button', class: 'btn', onclick: () => { useKeyboard(false); talk(); } }, 'Try listening without the keyboard')),
    h('section', {}, h('h3', {}, 'About dictation'), h('p', {}, 'Gear Brain never sends your items or photos anywhere. When you talk to it, your phone or browser may send the sound to Apple or Google to turn it into words, the same as its own dictation.')));
}

async function exportBackup(area) {
  const blob = new Blob([db.makeBackup(items, await db.allPhotos())], { type: 'application/json' });
  const file = new File([blob], `gear-brain-${today()}.json`, { type: 'application/json' });
  const done = () => {
    try { localStorage.setItem('gb-backup', today()); localStorage.setItem('gb-changes', '0'); } catch { /* storage off */ }
    toast('Backup made');
    render();
  };
  const download = () => {
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    done();
  };
  // On a phone the share sheet offers "Save to Files", AirDrop and so on.
  if (!matchMedia('(pointer: coarse)').matches || !navigator.canShare?.({ files: [file] })) { download(); return; }
  const share = async () => {
    try { await navigator.share({ files: [file] }); done(); } catch (err) {
      if (err.name === 'AbortError') return; // closed the share sheet
      area.replaceChildren(h('p', {}, 'Your backup is ready.'), h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn primary', onclick: share }, 'Save or send it'), h('button', { type: 'button', class: 'btn', onclick: download }, 'Download it')));
    }
  };
  await share();
}

function importChoices(backup) {
  const bring = (replace) => guard(async () => {
    let photos = backup.photos;
    if (!replace) {
      // Keep my photo when my copy of the item is the newer one.
      const have = new Set((await db.allPhotos()).map((p) => p.id));
      const theirs = new Map(backup.items.map((i) => [i.id, i.updatedAt]));
      photos = photos.filter((p) => !have.has(p.id) || theirs.get(p.id) > (items.find((i) => i.id === p.id)?.updatedAt || 0));
    }
    await db.writeAll(replace ? backup.items : db.mergeItems(items, backup.items), photos, { replace });
    items = await db.allItems();
    home.result = null;
    countChange();
    toast(`${plural(backup.items.length, 'item')} imported`);
    render();
  });
  const made = backup.exportedAt && !Number.isNaN(Date.parse(backup.exportedAt)) ? ` from ${niceDate(isoDate(new Date(backup.exportedAt)))}` : '';
  return h('section', { class: 'answer' }, h('h2', {}, `Backup${made}`),
    h('p', {}, `${plural(backup.items.length, 'item')}, ${plural(backup.photos.length, 'photo')}`),
    h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => bring(false) }, items.length ? 'Add to what I have' : 'Import'),
      items.length > 0 && twoTap('Replace everything', `Tap again to erase your ${plural(items.length, 'item')}`, () => bring(true))));
}

// ---- putting it on screen ----

const page = (title, ...kids) => [h('header', { class: 'bar' }, h('h1', {}, title)), h('div', { class: 'pad' }, kids)];

function render() {
  const [, tab = '', arg = ''] = location.hash.split('/');
  let id = arg;
  try { id = decodeURIComponent(arg); } catch { /* odd link */ }
  const views = { '': viewMenu, find: viewFind, answer: viewAnswer, places: () => (id ? viewPlace(id) : viewPlaces()), lent: viewLent, backup: viewBackup, item: () => viewItem(id) };
  const view = tab === 'answer' && !home.result ? viewMenu : views[tab] || viewMenu;
  document.body.classList.toggle('menu', view === viewMenu);
  $('#view').replaceChildren(...[view()].flat(9).filter(Boolean));
}

window.addEventListener('hashchange', () => {
  if ($('#sheet').open) $('#sheet').close();
  if ($('#talk').open) $('#talk').close();
  render();
  window.scrollTo(0, 0);
});
$('#sheet').addEventListener('close', () => stopAuto());
$('#talk').addEventListener('close', stopHearing);
$('#talk-button').addEventListener('click', talk);
// Any tap other than Talk lets an iPhone speak later on.
document.addEventListener('click', (e) => { if (!e.target.closest('.talk, #talk-button, #talk')) prime(); });

try {
  items = await db.allItems();
  render();
} catch (err) {
  console.error(err);
  $('#view').replaceChildren(...page('Can’t open storage', h('p', {}, 'This browser is blocking saved data. Turn off Private Browsing, then open Gear Brain again.')).flat(9));
}
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  // A new version just arrived: switch to it, unless something is open.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!document.querySelector('dialog[open]') && !/input|textarea/i.test(document.activeElement?.tagName)) location.reload(); });
}
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
