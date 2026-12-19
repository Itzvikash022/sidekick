import * as SQLite from 'expo-sqlite';
import { iso, addDays, addMonths } from './lib';

export const db = SQLite.openDatabaseSync('sidekick.db');
export const TABLES = ['settings','wallets','categories','transactions','tx_splits','bills','debts','tasks','goals','notes','weight_log','meals','exercise','chat','clean_reviewed'];
const all = (sql, ...p) => db.getAllSync(sql, p);
const one = (sql, ...p) => db.getFirstSync(sql, p);
const run = (sql, ...p) => db.runSync(sql, p);

export function init() {
  db.execSync('PRAGMA journal_mode = WAL;');
  const v = one('PRAGMA user_version')?.user_version ?? 0;
  if (v < 1) {
    db.execSync(`
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS wallets(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT DEFAULT 'bank', opening REAL DEFAULT 0, archived INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS transactions(id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, amount REAL NOT NULL, category TEXT, note TEXT, date TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tx_splits(id INTEGER PRIMARY KEY AUTOINCREMENT, tx_id INTEGER NOT NULL, wallet_id INTEGER NOT NULL, amount REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS bills(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, amount REAL NOT NULL, next_due TEXT NOT NULL, recurrence TEXT DEFAULT 'monthly', flagged INTEGER DEFAULT 1, active INTEGER DEFAULT 1);
      CREATE TABLE IF NOT EXISTS debts(id INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT NOT NULL, direction TEXT NOT NULL, amount REAL NOT NULL, note TEXT, due_date TEXT, settled INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, done INTEGER DEFAULT 0, created_at TEXT, done_at TEXT);
      CREATE TABLE IF NOT EXISTS goals(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, scope TEXT, start_date TEXT, end_date TEXT, progress INTEGER DEFAULT 0, notes TEXT);
      CREATE TABLE IF NOT EXISTS weight_log(id INTEGER PRIMARY KEY AUTOINCREMENT, weight REAL NOT NULL, date TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meals(id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT NOT NULL, qty TEXT, date TEXT NOT NULL, time TEXT);
      CREATE TABLE IF NOT EXISTS exercise(id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT NOT NULL, qty TEXT, date TEXT NOT NULL, time TEXT);
      CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, text TEXT NOT NULL, note TEXT, ts TEXT);
    `);
    run("INSERT INTO wallets(name,kind) VALUES('Main wallet','cash')");
    ['Food','Groceries','Transport','Shopping','Bills','Health','Fun','Other'].forEach((n) => run("INSERT INTO categories(name,type) VALUES(?, 'spend')", n));
    ['Salary','Freelance','Gift','Refund','Other'].forEach((n) => run("INSERT INTO categories(name,type) VALUES(?, 'income')", n));
    db.execSync('PRAGMA user_version = 1');
  }
  if (v < 2) {
    db.execSync(`
      CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT, pinned INTEGER DEFAULT 0, updated_at TEXT);
    `);
    db.execSync('PRAGMA user_version = 2');
  }
  if (v < 3) {
    db.execSync(`
      CREATE TABLE IF NOT EXISTS clean_reviewed(asset_id TEXT PRIMARY KEY, decision TEXT, decided_at TEXT);
      CREATE TABLE IF NOT EXISTS clean_queue(asset_id TEXT PRIMARY KEY, uri TEXT, name TEXT, size INTEGER, media_type TEXT, created_at TEXT);
      CREATE TABLE IF NOT EXISTS clean_quarantine(id INTEGER PRIMARY KEY, original_path TEXT, quarantine_path TEXT, size INTEGER, moved_at TEXT, expires_at TEXT);
      CREATE TABLE IF NOT EXISTS clean_stats(key TEXT PRIMARY KEY, value TEXT);
    `);
    db.execSync('PRAGMA user_version = 3');
  }
}

export const getSet = (k, d = '') => one('SELECT value FROM settings WHERE key=?', k)?.value ?? d;
export const setSet = (k, v) => run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', k, String(v));

/* ---------- money ---------- */
const BAL = `SELECT w.*, w.opening + COALESCE((SELECT SUM(CASE t.type WHEN 'income' THEN s.amount ELSE -s.amount END) FROM tx_splits s JOIN transactions t ON t.id=s.tx_id WHERE s.wallet_id=w.id),0) AS balance FROM wallets w`;
export const wallets = (withArchived = false) => all(`${BAL} ${withArchived ? '' : 'WHERE w.archived=0'} ORDER BY w.id`);
export const totalBalance = () => wallets().reduce((a, w) => a + w.balance, 0);
export function saveWallet({ id, name, kind, opening, archived }) {
  if (id) run('UPDATE wallets SET name=?,kind=?,opening=?,archived=? WHERE id=?', name, kind, opening, archived ? 1 : 0, id);
  else run('INSERT INTO wallets(name,kind,opening) VALUES(?,?,?)', name, kind, opening);
}
export const categories = (type) => all('SELECT * FROM categories WHERE type=? ORDER BY id', type);
export const addCategory = (name, type) => run('INSERT INTO categories(name,type) VALUES(?,?)', name, type);
export const delCategory = (id) => run('DELETE FROM categories WHERE id=?', id);

export function txList(limit = 60) {
  return all(`SELECT t.*, json_group_array(json_object('wid',s.wallet_id,'w',w.name,'a',s.amount)) AS sp
    FROM transactions t LEFT JOIN tx_splits s ON s.tx_id=t.id LEFT JOIN wallets w ON w.id=s.wallet_id
    GROUP BY t.id ORDER BY t.date DESC, t.id DESC LIMIT ?`, limit)
    .map((r) => ({ ...r, sp: JSON.parse(r.sp).filter((x) => x.wid != null) }));
}
export function saveTx({ id, type, amount, category, note, date, splits }) {
  db.withTransactionSync(() => {
    if (id) {
      run('UPDATE transactions SET type=?,amount=?,category=?,note=?,date=? WHERE id=?', type, amount, category, note, date, id);
      run('DELETE FROM tx_splits WHERE tx_id=?', id);
    } else {
      id = run('INSERT INTO transactions(type,amount,category,note,date) VALUES(?,?,?,?,?)', type, amount, category, note, date).lastInsertRowId;
    }
    splits.forEach((s) => run('INSERT INTO tx_splits(tx_id,wallet_id,amount) VALUES(?,?,?)', id, s.wallet_id, s.amount));
  });
}
export function delTx(id) {
  db.withTransactionSync(() => { run('DELETE FROM tx_splits WHERE tx_id=?', id); run('DELETE FROM transactions WHERE id=?', id); });
}
export const spendByCategory = (from) => all("SELECT COALESCE(category,'Other') AS category, SUM(amount) AS total, COUNT(*) AS n FROM transactions WHERE type='spend' AND date>=? GROUP BY category ORDER BY total DESC", from);
export const bigSpends = (from, n = 5) => all("SELECT category,note,amount,date FROM transactions WHERE type='spend' AND date>=? ORDER BY amount DESC LIMIT ?", from, n);

/* ---------- bills ---------- */
export const bills = () => all('SELECT * FROM bills WHERE active=1 ORDER BY next_due');
export const billById = (id) => one('SELECT * FROM bills WHERE id=?', id);
export const snoozeBill = (id, days = 1) => {
  const b = billById(id);
  if (b) run('UPDATE bills SET next_due=? WHERE id=?', addDays(b.next_due, days), id);
};
export function saveBill({ id, name, amount, next_due, recurrence, flagged }) {
  if (id) run('UPDATE bills SET name=?,amount=?,next_due=?,recurrence=?,flagged=? WHERE id=?', name, amount, next_due, recurrence, flagged ? 1 : 0, id);
  else run('INSERT INTO bills(name,amount,next_due,recurrence,flagged) VALUES(?,?,?,?,?)', name, amount, next_due, recurrence, flagged ? 1 : 0);
}
export const delBill = (id) => run('DELETE FROM bills WHERE id=?', id);
export function markPaid(bill, walletId) {
  db.withTransactionSync(() => {
    if (walletId) saveTx({ type: 'spend', amount: bill.amount, category: 'Bills', note: bill.name, date: iso(), splits: [{ wallet_id: walletId, amount: bill.amount }] });
    if (bill.recurrence === 'monthly') run('UPDATE bills SET next_due=? WHERE id=?', addMonths(bill.next_due, 1), bill.id);
    else if (bill.recurrence === 'annual') run('UPDATE bills SET next_due=? WHERE id=?', addMonths(bill.next_due, 12), bill.id);
    else run('UPDATE bills SET active=0 WHERE id=?', bill.id);
  });
}
export function billStatus() {
  const days = parseInt(getSet('horizon_days', '30'), 10) || 30;
  const until = addDays(iso(), days);
  const flagged = bills().filter((b) => b.flagged && b.next_due <= until);
  const need = flagged.reduce((a, b) => a + b.amount, 0);
  const bal = totalBalance();
  return { need, bal, short: Math.max(0, need - bal), flagged, until, days };
}

/* ---------- debts ---------- */
export const debts = () => all('SELECT * FROM debts ORDER BY settled, id DESC');
export function saveDebt({ id, person, direction, amount, note, due_date }) {
  if (id) run('UPDATE debts SET person=?,direction=?,amount=?,note=?,due_date=? WHERE id=?', person, direction, amount, note, due_date, id);
  else run('INSERT INTO debts(person,direction,amount,note,due_date) VALUES(?,?,?,?,?)', person, direction, amount, note, due_date);
}
export const settleDebt = (id, v = 1) => run('UPDATE debts SET settled=? WHERE id=?', v, id);
export const delDebt = (id) => run('DELETE FROM debts WHERE id=?', id);

/* ---------- tasks & goals ---------- */
export const openTasks = () => all('SELECT * FROM tasks WHERE done=0 ORDER BY id DESC');
export const doneTasks = () => all('SELECT * FROM tasks WHERE done=1 ORDER BY done_at DESC');
export const addTask = (title) => run('INSERT INTO tasks(title,created_at) VALUES(?,?)', title, iso());
export const toggleTask = (id, done) => run('UPDATE tasks SET done=?, done_at=? WHERE id=?', done ? 1 : 0, done ? iso() : null, id);
export const renameTask = (id, title) => run('UPDATE tasks SET title=? WHERE id=?', title, id);
export const delTask = (id) => run('DELETE FROM tasks WHERE id=?', id);
export const activeGoals = () => all('SELECT * FROM goals WHERE end_date>=? ORDER BY end_date, id', iso());
export const archivedGoals = () => all('SELECT * FROM goals WHERE end_date<? ORDER BY end_date DESC', iso());
export function saveGoal({ id, title, scope, start_date, end_date, notes }) {
  if (id) run('UPDATE goals SET title=?,scope=?,start_date=?,end_date=?,notes=? WHERE id=?', title, scope, start_date, end_date, notes, id);
  else run('INSERT INTO goals(title,scope,start_date,end_date,notes) VALUES(?,?,?,?,?)', title, scope, start_date, end_date, notes);
}
export const setProgress = (id, p) => run('UPDATE goals SET progress=? WHERE id=?', Math.round(p), id);
export const delGoal = (id) => run('DELETE FROM goals WHERE id=?', id);
export function goalStatus(g) {
  if (g.progress >= 100) return ['Done', 'success'];
  if (g.end_date < iso()) return ['Ended', 'warning'];
  if (g.progress > 0) return ['In progress', 'info'];
  return ['Not started', 'warning'];
}

/* ---------- health ---------- */
export const weights = (n = 3) => all('SELECT * FROM weight_log ORDER BY date DESC, id DESC LIMIT ?', n).reverse();
export const addWeight = (weight, date) => run('INSERT INTO weight_log(weight,date) VALUES(?,?)', weight, date);
export const mealsOn = (d) => all('SELECT * FROM meals WHERE date=? ORDER BY time', d);
export const exerciseOn = (d) => all('SELECT * FROM exercise WHERE date=? ORDER BY time', d);
export const mealsSince = (d) => all('SELECT * FROM meals WHERE date>=? ORDER BY date,time', d);
export const exerciseSince = (d) => all('SELECT * FROM exercise WHERE date>=? ORDER BY date,time', d);
export function saveLog(table, { id, what, qty, date, time }) {
  if (id) run(`UPDATE ${table} SET what=?,qty=?,date=?,time=? WHERE id=?`, what, qty, date, time, id);
  else run(`INSERT INTO ${table}(what,qty,date,time) VALUES(?,?,?,?)`, what, qty, date, time);
}
export const delLog = (table, id) => run(`DELETE FROM ${table} WHERE id=?`, id);

/* ---------- chat ---------- */
export const chatAll = (n = 40) => all('SELECT * FROM chat ORDER BY id DESC LIMIT ?', n).reverse();
export const addChat = (role, text, note = null) => run('INSERT INTO chat(role,text,note,ts) VALUES(?,?,?,?)', role, text, note, new Date().toISOString());
export const clearChat = () => run('DELETE FROM chat');

/* ---------- quick notes ---------- */
export const notesList = () => all('SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC, id DESC');
export function saveNote({ id, title, body, pinned }) {
  const ts = new Date().toISOString();
  if (id) run('UPDATE notes SET title=?,body=?,pinned=?,updated_at=? WHERE id=?', title, body || '', pinned ? 1 : 0, ts, id);
  else run('INSERT INTO notes(title,body,pinned,updated_at) VALUES(?,?,?,?)', title, body || '', pinned ? 1 : 0, ts);
}
export const toggleNotePin = (id, pinned) => run('UPDATE notes SET pinned=? WHERE id=?', pinned ? 1 : 0, id);
export const delNote = (id) => run('DELETE FROM notes WHERE id=?', id);

/* ---------- search & calendar ---------- */
export function searchAll(query) {
  const q = `%${query.trim()}%`;
  if (!query.trim()) return [];
  const res = [];
  all('SELECT id,type,amount,category,note,date FROM transactions WHERE note LIKE ? OR category LIKE ? ORDER BY date DESC LIMIT 15', q, q)
    .forEach((r) => res.push({ kind: 'Money', id: `tx-${r.id}`, title: r.note || r.category || 'Entry', sub: `${r.type === 'spend' ? '-' : '+'}₹${r.amount} · ${r.category || 'Other'} · ${r.date}`, tab: 'money' }));
  all('SELECT id,name,amount,next_due FROM bills WHERE active=1 AND name LIKE ? ORDER BY next_due LIMIT 10', q)
    .forEach((r) => res.push({ kind: 'Bill', id: `bill-${r.id}`, title: r.name, sub: `₹${r.amount} · due ${r.next_due}`, tab: 'money' }));
  all('SELECT id,person,direction,amount,note FROM debts WHERE person LIKE ? OR note LIKE ? ORDER BY id DESC LIMIT 10', q, q)
    .forEach((r) => res.push({ kind: 'Due', id: `debt-${r.id}`, title: r.person, sub: `${r.direction === 'i_owe' ? 'You owe' : 'Owed'} ₹${r.amount}${r.note ? ` · ${r.note}` : ''}`, tab: 'money' }));
  all('SELECT id,title,done FROM tasks WHERE title LIKE ? ORDER BY done, id DESC LIMIT 10', q)
    .forEach((r) => res.push({ kind: 'Task', id: `task-${r.id}`, title: r.title, sub: r.done ? 'Completed' : 'Open', tab: 'goals' }));
  all('SELECT id,title,scope,progress FROM goals WHERE title LIKE ? OR notes LIKE ? ORDER BY end_date DESC LIMIT 10', q, q)
    .forEach((r) => res.push({ kind: 'Goal', id: `goal-${r.id}`, title: r.title, sub: `${r.scope || 'Goal'} · ${r.progress}%`, tab: 'goals' }));
  all('SELECT id,title,body FROM notes WHERE title LIKE ? OR body LIKE ? ORDER BY pinned DESC, id DESC LIMIT 10', q, q)
    .forEach((r) => res.push({ kind: 'Note', id: `note-${r.id}`, title: r.title, sub: (r.body || '').slice(0, 60), tab: 'goals' }));
  all('SELECT id,what,qty,date,time FROM meals WHERE what LIKE ? ORDER BY date DESC LIMIT 10', q)
    .forEach((r) => res.push({ kind: 'Meal', id: `meal-${r.id}`, title: r.what, sub: `${r.date}${r.time ? ` ${r.time}` : ''}${r.qty ? ` · ${r.qty}` : ''}`, tab: 'health' }));
  all('SELECT id,what,qty,date,time FROM exercise WHERE what LIKE ? ORDER BY date DESC LIMIT 10', q)
    .forEach((r) => res.push({ kind: 'Exercise', id: `ex-${r.id}`, title: r.what, sub: `${r.date}${r.time ? ` ${r.time}` : ''}${r.qty ? ` · ${r.qty}` : ''}`, tab: 'health' }));
  return res;
}

export function monthDots(ym) {
  const like = `${ym}-%`;
  const map = {};
  const mark = (d, k) => { if (!d) return; if (!map[d]) map[d] = {}; map[d][k] = true; };
  all('SELECT next_due FROM bills WHERE active=1 AND next_due LIKE ?', like).forEach((r) => mark(r.next_due, 'bill'));
  all('SELECT due_date FROM debts WHERE settled=0 AND due_date LIKE ?', like).forEach((r) => mark(r.due_date, 'debt'));
  all('SELECT date FROM transactions WHERE date LIKE ?', like).forEach((r) => mark(r.date, 'tx'));
  all('SELECT date FROM meals WHERE date LIKE ?', like).forEach((r) => mark(r.date, 'health'));
  all('SELECT date FROM exercise WHERE date LIKE ?', like).forEach((r) => mark(r.date, 'health'));
  all('SELECT date FROM weight_log WHERE date LIKE ?', like).forEach((r) => mark(r.date, 'health'));
  return map;
}

export function dayDetails(date) {
  return {
    bills: all('SELECT * FROM bills WHERE active=1 AND next_due=?', date),
    debts: all('SELECT * FROM debts WHERE settled=0 AND due_date=?', date),
    tx: all('SELECT * FROM transactions WHERE date=? ORDER BY id DESC', date),
    meals: mealsOn(date),
    exercise: exerciseOn(date),
    weights: all('SELECT * FROM weight_log WHERE date=?', date),
  };
}

/* ---------- cleaner ---------- */
export const cleanReviewedIds = (decision = null) =>
  (decision
    ? all('SELECT asset_id FROM clean_reviewed WHERE decision=?', decision)
    : all('SELECT asset_id FROM clean_reviewed')
  ).map((r) => r.asset_id);

export const cleanReviewedMap = () => {
  const m = {};
  all('SELECT asset_id, decision FROM clean_reviewed').forEach((r) => { m[r.asset_id] = r.decision; });
  return m;
};

export const cleanSetReviewed = (assetId, decision) =>
  run('INSERT OR REPLACE INTO clean_reviewed(asset_id, decision, decided_at) VALUES(?,?,?)', String(assetId), decision, new Date().toISOString());

export const cleanDelReviewed = (assetId) =>
  run('DELETE FROM clean_reviewed WHERE asset_id=?', String(assetId));

export const cleanResetReviewed = () =>
  run('DELETE FROM clean_reviewed');

export const cleanQueueList = () =>
  all('SELECT * FROM clean_queue ORDER BY created_at DESC');

export const cleanQueueCount = () => {
  const r = one('SELECT COUNT(*) AS c, COALESCE(SUM(size),0) AS s FROM clean_queue');
  return { count: r?.c ?? 0, totalSize: r?.s ?? 0 };
};

export const cleanQueueAdd = ({ asset_id, uri, name, size, media_type }) =>
  run('INSERT OR REPLACE INTO clean_queue(asset_id, uri, name, size, media_type, created_at) VALUES(?,?,?,?,?,?)',
    String(asset_id), uri || '', name || '', Math.max(0, Math.round(size || 0)), media_type || 'photo', new Date().toISOString());

export const cleanQueueRemove = (assetIds) => {
  if (!assetIds?.length) return;
  db.withTransactionSync(() => {
    assetIds.forEach((id) => run('DELETE FROM clean_queue WHERE asset_id=?', String(id)));
  });
};

export const cleanQueueClear = () =>
  run('DELETE FROM clean_queue');

export const cleanQuarantineList = () =>
  all('SELECT * FROM clean_quarantine ORDER BY moved_at DESC');

export const cleanQuarantineExpired = (nowIso = new Date().toISOString()) =>
  all('SELECT * FROM clean_quarantine WHERE expires_at <= ?', nowIso);

export const cleanQuarantineAdd = ({ original_path, quarantine_path, size, retentionDays = 30 }) => {
  const moved = new Date();
  const expires = new Date(moved.getTime() + retentionDays * 86400000);
  return run('INSERT INTO clean_quarantine(original_path, quarantine_path, size, moved_at, expires_at) VALUES(?,?,?,?,?)',
    original_path, quarantine_path, Math.max(0, Math.round(size || 0)), moved.toISOString(), expires.toISOString());
};

export const cleanQuarantineRemove = (ids) => {
  if (!ids?.length) return;
  db.withTransactionSync(() => {
    ids.forEach((id) => run('DELETE FROM clean_quarantine WHERE id=?', id));
  });
};

export const cleanGetStat = (key, fallback = '') =>
  one('SELECT value FROM clean_stats WHERE key=?', key)?.value ?? fallback;

export const cleanSetStat = (key, value) =>
  run('INSERT OR REPLACE INTO clean_stats(key, value) VALUES(?,?)', key, String(value));

export const cleanAddFreedBytes = (bytes) => {
  const add = Math.max(0, Math.round(bytes || 0));
  if (!add) return parseInt(cleanGetStat('total_freed_bytes', '0'), 10) || 0;
  const cur = parseInt(cleanGetStat('total_freed_bytes', '0'), 10) || 0;
  const next = cur + add;
  cleanSetStat('total_freed_bytes', String(next));
  return next;
};
