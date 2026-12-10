import * as SQLite from 'expo-sqlite';
import * as FS from 'expo-file-system';
import * as Doc from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { iso, addDays } from './lib';

const vdb = SQLite.openDatabaseSync('vault.db');
const all = (sql, ...p) => vdb.getAllSync(sql, p);
const one = (sql, ...p) => vdb.getFirstSync(sql, p);
const run = (sql, ...p) => vdb.runSync(sql, p);

const VAULT_DIR = () => FS.documentDirectory + 'vault/';
let ready = false;

export const FOLDER_COLORS = ['#93000B', '#286475', '#2E7D32', '#6A4C93', '#B26A00', '#455A64'];

export function initVault() {
  if (ready) return;
  vdb.execSync('PRAGMA journal_mode = WAL;');
  vdb.execSync(`
    CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT DEFAULT '#286475', created_at TEXT);
    CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY AUTOINCREMENT, folder_id INTEGER, name TEXT NOT NULL, file_name TEXT NOT NULL, mime TEXT, size INTEGER DEFAULT 0, uri TEXT NOT NULL, tags TEXT DEFAULT '', note TEXT DEFAULT '', expiry_date TEXT DEFAULT '', favorite INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS doc_fields(id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, label TEXT NOT NULL, value TEXT NOT NULL, secret INTEGER DEFAULT 1);
  `);
  const cnt = one('SELECT COUNT(*) AS c FROM folders')?.c ?? 0;
  if (cnt === 0) {
    const seeds = [
      ['IDs', '#93000B'],
      ['Bills & Receipts', '#286475'],
      ['Medical', '#2E7D32'],
      ['Education', '#6A4C93'],
      ['Other', '#455A64'],
    ];
    seeds.forEach(([n, c]) => run('INSERT INTO folders(name,color,created_at) VALUES(?,?,?)', n, c, iso()));
  }
  ready = true;
}

export const folders = () => {
  initVault();
  return all('SELECT f.*, (SELECT COUNT(*) FROM docs d WHERE d.folder_id=f.id) AS doc_count FROM folders f ORDER BY f.id');
};

export function saveFolder({ id, name, color }) {
  initVault();
  if (id) run('UPDATE folders SET name=?,color=? WHERE id=?', name, color || '#286475', id);
  else run('INSERT INTO folders(name,color,created_at) VALUES(?,?,?)', name, color || '#286475', iso());
}

export function delFolder(id) {
  initVault();
  vdb.withTransactionSync(() => {
    run('UPDATE docs SET folder_id=NULL WHERE folder_id=?', id);
    run('DELETE FROM folders WHERE id=?', id);
  });
}

export function docs({ folderId = null, favOnly = false, query = '', sort = 'newest' } = {}) {
  initVault();
  const where = [];
  const params = [];
  if (folderId !== null) {
    where.push('d.folder_id=?');
    params.push(folderId);
  }
  if (favOnly) where.push('d.favorite=1');
  if (query.trim()) {
    const q = `%${query.trim()}%`;
    where.push('(d.name LIKE ? OR d.tags LIKE ? OR d.note LIKE ?)');
    params.push(q, q, q);
  }
  const order = sort === 'name'
    ? 'd.name COLLATE NOCASE ASC'
    : sort === 'expiry'
      ? "CASE WHEN d.expiry_date='' OR d.expiry_date IS NULL THEN 1 ELSE 0 END, d.expiry_date ASC, d.id DESC"
      : 'd.favorite DESC, d.id DESC';
  const sql = `SELECT d.*, f.name AS folder_name, f.color AS folder_color FROM docs d LEFT JOIN folders f ON f.id=d.folder_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`;
  return all(sql, ...params);
}

export async function importDoc(folderId = null) {
  initVault();
  const r = await Doc.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  const asset = r.assets[0];
  await FS.makeDirectoryAsync(VAULT_DIR(), { intermediates: true });
  const safeName = (asset.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_');
  const dest = `${VAULT_DIR()}${Date.now()}-${safeName}`;
  await FS.copyAsync({ from: asset.uri, to: dest });
  const title = (asset.name || 'Document').replace(/\.[^.]+$/, '');
  const now = iso();
  const id = run(
    'INSERT INTO docs(folder_id,name,file_name,mime,size,uri,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    folderId,
    title,
    asset.name || safeName,
    asset.mimeType || 'application/octet-stream',
    asset.size || 0,
    dest,
    now,
    now
  ).lastInsertRowId;
  return one('SELECT * FROM docs WHERE id=?', id);
}

export function saveDocMeta({ id, name, folder_id, tags, note, expiry_date, favorite }) {
  initVault();
  run(
    'UPDATE docs SET name=?,folder_id=?,tags=?,note=?,expiry_date=?,favorite=?,updated_at=? WHERE id=?',
    name,
    folder_id ?? null,
    tags || '',
    note || '',
    expiry_date || '',
    favorite ? 1 : 0,
    iso(),
    id
  );
}

export const toggleFavorite = (id, fav) => {
  initVault();
  run('UPDATE docs SET favorite=? WHERE id=?', fav ? 1 : 0, id);
};

export async function delDoc(doc) {
  initVault();
  if (doc?.uri) await FS.deleteAsync(doc.uri, { idempotent: true }).catch(() => {});
  vdb.withTransactionSync(() => {
    run('DELETE FROM doc_fields WHERE doc_id=?', doc.id);
    run('DELETE FROM docs WHERE id=?', doc.id);
  });
}

export async function shareDoc(doc) {
  if (!doc?.uri) return;
  const info = await FS.getInfoAsync(doc.uri);
  if (!info.exists) throw new Error('File is missing from vault storage.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(doc.uri, { mimeType: doc.mime || '*/*', dialogTitle: doc.name });
}

export const fieldsFor = (docId) => {
  initVault();
  return all('SELECT * FROM doc_fields WHERE doc_id=? ORDER BY id', docId);
};

export function saveField({ id, doc_id, label, value, secret }) {
  initVault();
  if (id) run('UPDATE doc_fields SET label=?,value=?,secret=? WHERE id=?', label, value, secret ? 1 : 0, id);
  else run('INSERT INTO doc_fields(doc_id,label,value,secret) VALUES(?,?,?,?)', doc_id, label, value, secret ? 1 : 0);
}

export const delField = (id) => {
  initVault();
  run('DELETE FROM doc_fields WHERE id=?', id);
};

export function expiringDocs(days = 60) {
  initVault();
  const limit = addDays(iso(), days);
  return all("SELECT * FROM docs WHERE expiry_date IS NOT NULL AND expiry_date!='' AND expiry_date<=? ORDER BY expiry_date ASC", limit);
}

export function searchVault(query) {
  initVault();
  const s = query.trim();
  if (!s) return [];
  const q = `%${s}%`;
  return all('SELECT id,name,tags,expiry_date FROM docs WHERE name LIKE ? OR tags LIKE ? OR note LIKE ? ORDER BY id DESC LIMIT 10', q, q, q)
    .map((d) => ({
      kind: 'Vault',
      id: `vault-${d.id}`,
      title: d.name,
      sub: [d.tags, d.expiry_date ? `Exp ${d.expiry_date}` : ''].filter(Boolean).join(' · ') || 'Vault document',
      tab: 'vault',
    }));
}

export function maskValue(val, secret) {
  if (!secret || !val) return val;
  if (val.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, val.length - 4))} ${val.slice(-4)}`;
}

export function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
