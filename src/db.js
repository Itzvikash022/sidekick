import * as SQLite from 'expo-sqlite';
import { iso, addDays, addMonths } from './lib';

export const db = SQLite.openDatabaseSync('sidekick.db');
export const TABLES = ['settings','wallets','categories','transactions','tx_splits','bills','debts','tasks','goals','weight_log','meals','exercise','chat'];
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
