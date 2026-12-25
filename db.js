// Everything is kept in this browser's own database (IndexedDB). Nothing is sent anywhere.
//
// item:  { id, name, aliases: [text], events: [event], updatedAt }
// event: { id, kind: 'put' | 'lend', place, spot, person, date: 'YYYY-MM-DD', ts, said }
// photo: { id: item id, data: 'data:image/jpeg;base64,...' }

let opening;
function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('gear-brain', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('items', { keyPath: 'id' });
      req.result.createObjectStore('photos', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['items', 'photos'], mode);
    const req = work(tx.objectStore('items'), tx.objectStore('photos'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not save'));
  });
}

export const allItems = () => run('readonly', (items) => items.getAll());
export const allPhotos = () => run('readonly', (_, photos) => photos.getAll());
export const getPhoto = async (id) => (await run('readonly', (_, photos) => photos.get(id)))?.data || null;

/** photo: undefined = leave alone, null = remove, text = replace. Item and photo save together or not at all. */
export const saveItem = (item, photo) => run('readwrite', (items, photos) => {
  items.put(item);
  if (photo === null) photos.delete(item.id);
  else if (photo) photos.put({ id: item.id, data: photo });
});

export const deleteItem = (id) => run('readwrite', (items, photos) => { items.delete(id); photos.delete(id); });

export const writeAll = (newItems, newPhotos, { replace }) => run('readwrite', (items, photos) => {
  if (replace) { items.clear(); photos.clear(); }
  newItems.forEach((i) => items.put(i));
  newPhotos.forEach((p) => photos.put(p));
});

// ---- backups ----

export function makeBackup(items, photos) {
  return JSON.stringify({ app: 'gear-brain', version: 1, exportedAt: new Date().toISOString(), items, photos });
}

const text = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Checks a backup file and keeps only what the app understands. Throws a readable message if it is not one. */
export function readBackup(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("That file isn't a Gear Brain backup."); }
  if (data?.app !== 'gear-brain' || !Array.isArray(data.items)) throw new Error("That file isn't a Gear Brain backup.");
  if (data.version > 1) throw new Error('That backup came from a newer version of Gear Brain. Update the app, then try again.');
  const items = data.items.filter((i) => i && text(i.id) && text(i.name)).map((i) => ({
    id: text(i.id),
    name: text(i.name),
    aliases: (Array.isArray(i.aliases) ? i.aliases : []).map((a) => text(a)).filter(Boolean),
    updatedAt: Number(i.updatedAt) || 0,
    events: (Array.isArray(i.events) ? i.events : []).filter((e) => e && text(e.id) && isDate(e.date) && ['put', 'lend'].includes(e.kind)).map((e) => ({
      id: text(e.id), kind: e.kind, place: text(e.place), spot: text(e.spot), person: text(e.person), date: e.date, ts: Number(e.ts) || 0, said: text(e.said, 1000),
    })),
  }));
  const ids = new Set(items.map((i) => i.id));
  const photos = (Array.isArray(data.photos) ? data.photos : [])
    .filter((p) => p && ids.has(p.id) && typeof p.data === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.data))
    .map((p) => ({ id: p.id, data: p.data }));
  return { items, photos, exportedAt: text(data.exportedAt) };
}

/** Adds a backup to what is here: same item = histories joined, newest name wins. */
export function mergeItems(mine, theirs) {
  const byId = new Map(mine.map((i) => [i.id, i]));
  return theirs.map((t) => {
    const m = byId.get(t.id);
    if (!m) return t;
    const [newer, older] = m.updatedAt >= t.updatedAt ? [m, t] : [t, m];
    const events = new Map([...older.events, ...newer.events].map((e) => [e.id, e]));
    return { ...newer, aliases: [...new Set([...newer.aliases, ...older.aliases])], events: [...events.values()] };
  });
}
