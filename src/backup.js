import * as FS from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Doc from 'expo-document-picker';
import { db, TABLES } from './db';
import { iso } from './lib';

const dump = () => {
  const tables = {};
  TABLES.forEach((t) => { tables[t] = db.getAllSync(`SELECT * FROM ${t}`); });
  return JSON.stringify({ app: 'sidekick', version: 1, exported_at: new Date().toISOString(), tables });
};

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
  if (data?.app !== 'sidekick' || !data.tables) throw new Error('That file is not a Sidekick backup.');
  if (data.version > 1) throw new Error('This backup is from a newer app version.');
  await FS.writeAsStringAsync(FS.documentDirectory + 'pre-import-safety.json', dump());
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
  return true;
}
