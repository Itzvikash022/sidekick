import * as FS from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Doc from 'expo-document-picker';
import { db, TABLES, getSet, setSet } from './db';
import { iso } from './lib';

const AUTO_FILE = () => FS.documentDirectory + 'sidekick-auto-backup.json';

const dump = () => {
  const tables = {};
  TABLES.forEach((t) => { tables[t] = db.getAllSync(`SELECT * FROM ${t}`); });
  return JSON.stringify({ app: 'sidekick', version: 1, exported_at: new Date().toISOString(), tables });
};

function restorePayload(data) {
  if (data?.app !== 'sidekick' || !data.tables) throw new Error('That file is not a Sidekick backup.');
  if (data.version > 1) throw new Error('This backup is from a newer app version.');
  db.withTransactionSync(() => {
    [...TABLES].reverse().forEach((t) => db.runSync(`DELETE FROM ${t}`));
    TABLES.forEach((t) => {
      const cols = db.getAllSync(`PRAGMA table_info(${t})`).map((c) => c.name);
      (data.tables[t] || []).forEach((row) => {
        const keys = Object.keys(row).filter((k) => cols.includes(k));
        if (!keys.length) return;
        db.runSync(`INSERT INTO ${t}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, keys.map((k) => row[k]));
      });
    });
  });
}

export async function exportBackup() {
  const uri = FS.cacheDirectory + `sidekick-backup-${iso()}.json`;
  await FS.writeAsStringAsync(uri, dump());
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Export backup' });
}

export async function importBackup() {
  const r = await Doc.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (r.canceled) return false;
  let data;
  try { data = JSON.parse(await FS.readAsStringAsync(r.assets[0].uri)); } catch { throw new Error('That file is not a valid backup.'); }
  await FS.writeAsStringAsync(FS.documentDirectory + 'pre-import-safety.json', dump());
  restorePayload(data);
  return true;
}

export async function runAutoBackup(force = false) {
  if (!force && getSet('auto_backup', '1') !== '1') return false;
  const last = parseInt(getSet('last_auto_backup_ts', '0'), 10) || 0;
  if (!force && Date.now() - last < 24 * 3600 * 1000) return false;
  await FS.writeAsStringAsync(AUTO_FILE(), dump());
  setSet('last_auto_backup_ts', String(Date.now()));
  setSet('last_auto_backup_date', iso());
  return true;
}

export async function autoBackupInfo() {
  const info = await FS.getInfoAsync(AUTO_FILE());
  return { exists: !!info.exists, date: getSet('last_auto_backup_date', ''), uri: AUTO_FILE() };
}

export async function restoreAutoBackup() {
  const info = await FS.getInfoAsync(AUTO_FILE());
  if (!info.exists) throw new Error('No auto-backup found yet.');
  const data = JSON.parse(await FS.readAsStringAsync(AUTO_FILE()));
  await FS.writeAsStringAsync(FS.documentDirectory + 'pre-import-safety.json', dump());
  restorePayload(data);
  return true;
}

export async function shareAutoBackup() {
  const info = await FS.getInfoAsync(AUTO_FILE());
  if (!info.exists) await runAutoBackup(true);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(AUTO_FILE(), { mimeType: 'application/json', dialogTitle: 'Share auto-backup' });
}
