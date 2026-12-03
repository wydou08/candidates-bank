// All file access goes through here: the team's data folder (local or cloud-synced), opened with the browser's folder access.
export const DIRS = ['candidates', 'resumes', 'archive', '_users'];

let root = null;
export const getRoot = () => root;

/* ---------- remember the folder between visits (IndexedDB) ---------- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('rdb', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function kv(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', mode);
    const q = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(q?.result);
    tx.onerror = () => rej(tx.error);
  });
}
export async function savedFolder() {
  try { return await kv('readonly', s => s.get('root')); } catch { return null; }
}

/* Connect to a folder handle: check permission, create any missing subfolders, remember it. */
export async function connect(handle) {
  let perm = await handle.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') throw new Error('Write permission was not granted.');
  const present = [];
  let entries = 0;
  for await (const [name, h] of handle.entries()) {
    if (name.startsWith('.') || name === 'desktop.ini') continue;   // ignore hidden/system files
    entries++;
    if (h.kind === 'directory') present.push(name);
  }
  // Guard against picking the wrong folder: use an existing bank, or start a new one in an EMPTY folder.
  if (entries && !DIRS.some(d => present.includes(d))) {
    throw new Error(`"${handle.name}" isn't a candidates bank folder (no candidates/, resumes/ or archive/ inside). ` +
      'To start a new bank, pick an empty folder.');
  }
  for (const d of DIRS) await handle.getDirectoryHandle(d, { create: true });
  root = handle;
  try { await kv('readwrite', s => s.put(handle, 'root')); } catch { /* not fatal */ }
  return handle.name;
}

const dir = name => root.getDirectoryHandle(name);

export async function readJSON(dirName, file) {
  const fh = await (await dir(dirName)).getFileHandle(file);
  return JSON.parse(await (await fh.getFile()).text());
}

export async function writeJSON(dirName, file, obj) {
  const fh = await (await dir(dirName)).getFileHandle(file, { create: true });
  const w = await fh.createWritable();
  await w.write(JSON.stringify(obj, null, 2));
  await w.close();
}

export async function writeBlob(dirName, file, blob) {
  const fh = await (await dir(dirName)).getFileHandle(file, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}

export async function readBlob(path) {
  const [d, f] = path.split('/');
  const fh = await (await dir(d)).getFileHandle(f);
  return fh.getFile();
}

export async function remove(dirName, file) {
  try { await (await dir(dirName)).removeEntry(file); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
}

/* Read every .json in a folder. Skips broken files and sync-conflict copies, reporting them. */
export async function listJSON(dirName) {
  const out = [], problems = [];
  for await (const [name, h] of (await dir(dirName)).entries()) {
    if (h.kind !== 'file' || !name.endsWith('.json') || name.startsWith('_')) continue;
    try { out.push(JSON.parse(await (await h.getFile()).text())); }
    catch { problems.push(`${dirName}/${name}`); }
  }
  return { items: out, problems };
}
