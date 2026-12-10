import React, { useMemo, useState, useEffect } from 'react';
import { View, Pressable, Alert, Switch, Modal } from 'react-native';
import * as DB from '../db';
import { getPin, setPin, getKey, setKey, delKey } from '../secure';
import { exportBackup, importBackup, runAutoBackup, autoBackupInfo, restoreAutoBackup, shareAutoBackup } from '../backup';
import { syncAlerts } from '../notify';
import { useApp } from '../ctx';
import { C, G } from '../theme';
import { T, Icon, IconBtn, Card, Btn, Page, Field, Sheet, Chip, Seg } from '../ui';
import { PinPad } from './Lock';
import { GOALS } from './Health';
import { num, inr } from '../lib';

const TIMEOUTS = [[0, 'Immediately'], [1, '1 min'], [5, '5 min'], [15, '15 min']];
const KINDS = [['bank', 'Bank'], ['cash', 'Cash'], ['card', 'Card']];
const LEADS = [['0', 'On day only'], ['1,0', '1 day + on day'], ['3,1,0', '3, 1 day + on day'], ['7,3,1,0', '7, 3, 1 day + on day']];

const Group = ({ title, children }) => <Card style={{ gap: G.xs, paddingVertical: G.lg }}><T v="title-lg" style={{ marginBottom: G.sm }}>{title}</T>{children}</Card>;
const Row = ({ label, sub, value, onPress, right }) => (
  <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, gap: G.md }}>
    <View style={{ flex: 1 }}><T v="label-lg">{label}</T>{sub ? <T v="label-md" c={C.textVar}>{sub}</T> : null}</View>
    {right || (value ? <T v="label-md" c={C.secondary}>{value}</T> : null)}
    {onPress && !right ? <Icon n="chevron-right" c={C.textVar} /> : null}
  </Pressable>
);

function PinChange({ visible, onClose }) {
  const [step, setStep] = useState('old'); const [first, setFirst] = useState('');
  useEffect(() => { if (visible) setStep('old'); }, [visible]);
  const done = async (p) => {
    if (step === 'old') { if (p !== (await getPin())) return 'Wrong PIN'; setStep('new'); }
    else if (step === 'new') { setFirst(p); setStep('confirm'); }
    else { if (p !== first) { setStep('new'); return 'PINs did not match'; } await setPin(p); onClose(); Alert.alert('PIN changed'); }
  };
  const t = { old: ['Current PIN', 'Enter your current PIN'], new: ['New PIN', 'Choose a new 4-digit PIN'], confirm: ['Confirm PIN', 'Enter the new PIN again'] }[step];
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ padding: G.xl, paddingBottom: 0 }}><IconBtn icon="close" label="Close" onPress={onClose} /></View>
        <PinPad key={step} title={t[0]} subtitle={t[1]} onComplete={done} />
      </View>
    </Modal>
  );
}

function KeySheet({ visible, onClose }) {
  const { bump } = useApp();
  const [k, setK] = useState(''); const [m, setM] = useState('');
  useEffect(() => { if (visible) { setK(''); setM(DB.getSet('model', 'gemini-2.5-flash')); } }, [visible]);
  return (
    <Sheet visible={visible} title="Gemini API key" onClose={onClose} footer={[
      <Btn key="r" kind="danger" label="Remove key" onPress={async () => { await delKey(); bump(); onClose(); }} />,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={async () => { if (k.trim()) await setKey(k.trim()); DB.setSet('model', m.trim() || 'gemini-2.5-flash'); bump(); onClose(); }} />,
    ]}>
      <Field label="API key" value={k} onChangeText={setK} secureTextEntry autoCapitalize="none" placeholder="Paste a new key (leave empty to keep current)" />
      <Field label="Model" value={m} onChangeText={setM} autoCapitalize="none" />
      <T v="label-md" c={C.textVar}>The key is kept in the device's secure storage and never included in backups.</T>
    </Sheet>
  );
}

function ManageSheet({ visible, onClose }) {
  const { ver, bump } = useApp();
  const [tab, setTab] = useState('wallets');
  const [w, setW] = useState(null); const [cn, setCn] = useState(''); const [ct, setCt] = useState('spend');
  const d = useMemo(() => visible ? ({ ws: DB.wallets(true), sp: DB.categories('spend'), inc: DB.categories('income') }) : null, [visible, ver]);
  const saveW = () => { if (!w.name?.trim()) return; DB.saveWallet({ ...w, name: w.name.trim(), opening: num(w.opening) }); setW(null); bump(); };
  return (
    <Sheet visible={visible} title="Wallets & categories" onClose={onClose}>
      <Seg options={[['wallets', 'Wallets'], ['cats', 'Categories']]} value={tab} onChange={setTab} />
      {tab === 'wallets' && d ? (
        <>
          {d.ws.map((x) => <Row key={x.id} label={x.name + (x.archived ? ' (archived)' : '')} sub={`${KINDS.find((k) => k[0] === x.kind)?.[1] || 'Bank'} · ${inr(x.balance)}`} onPress={() => setW({ ...x, opening: String(x.opening) })} />)}
          {w ? (
            <View style={{ gap: G.sm, backgroundColor: C.low, borderRadius: 12, padding: G.md }}>
              <Field label="Name" value={w.name} onChangeText={(v) => setW({ ...w, name: v })} />
              <View style={{ flexDirection: 'row', gap: G.sm }}>{KINDS.map(([k, l]) => <Chip key={k} label={l} on={w.kind === k} onPress={() => setW({ ...w, kind: k })} />)}</View>
              <Field label="Opening balance (₹)" value={w.opening} onChangeText={(v) => setW({ ...w, opening: v })} keyboardType="decimal-pad" />
              {w.id ? <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T v="label-lg">Archived</T><Switch value={!!w.archived} onValueChange={(v) => setW({ ...w, archived: v })} trackColor={{ true: C.secondary }} /></View> : null}
              <Btn label="Save wallet" onPress={saveW} />
            </View>
          ) : <Btn kind="outline" icon="add" label="Add wallet" onPress={() => setW({ name: '', kind: 'bank', opening: '0' })} />}
        </>
      ) : null}
      {tab === 'cats' && d ? (
        <>
          {[['Spending', d.sp], ['Income', d.inc]].map(([l, list]) => (
            <View key={l} style={{ gap: G.sm }}>
              <T v="label-md" c={C.textVar}>{l}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>
                {list.map((c) => <Chip key={c.id} label={`${c.name}  ✕`} onPress={() => { DB.delCategory(c.id); bump(); }} />)}
              </View>
            </View>
          ))}
          <Seg options={[['spend', 'Spending'], ['income', 'Income']]} value={ct} onChange={setCt} />
          <Field label="New category" value={cn} onChangeText={setCn} />
          <Btn label="Add category" onPress={() => { if (cn.trim()) { DB.addCategory(cn.trim(), ct); setCn(''); bump(); } }} />
        </>
      ) : null}
    </Sheet>
  );
}

export default function Settings({ onBack, openKey = false }) {
  const { ver, bump } = useApp();
  const [hasKey, setHasKey] = useState(false);
  const [autoInfo, setAutoInfo] = useState({ exists: false, date: '' });
  const [pinS, setPinS] = useState(false); const [keyS, setKeyS] = useState(openKey); const [manage, setManage] = useState(false); const [goalS, setGoalS] = useState(false);
  useEffect(() => { if (openKey) setKeyS(true); }, [openKey]);
  useEffect(() => { getKey().then((k) => setHasKey(!!k)); autoBackupInfo().then(setAutoInfo).catch(() => {}); }, [ver, keyS]);
  const s = (k, d) => DB.getSet(k, d);
  const toggle = (k, d = '1') => { DB.setSet(k, s(k, d) === '1' ? '0' : '1'); bump(); if (k === 'notif') syncAlerts(); };
  const sw = (k) => <Switch value={s(k, '1') === '1'} onValueChange={() => toggle(k)} trackColor={{ true: C.secondary }} />;
  const timeout = parseInt(s('lock_timeout', '1'), 10);
  const run = async (fn, ok) => { try { const r = await fn(); if (r !== false && ok) { bump(); Alert.alert(ok); } } catch (e) { Alert.alert('Something went wrong', e.message); } };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md, paddingHorizontal: G.xl, paddingVertical: G.md }}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} /><T v="title-md">Settings & backup</T>
      </View>
      <Page>
        <Group title="Security">
          <Row label="Biometric unlock" sub="PIN remains fallback" right={sw('biometric')} />
          <Row label="Block screenshots" sub="Hides app content from screenshots & recents" right={sw('block_screenshots')} />
          <Row label="Change 4-digit PIN" onPress={() => setPinS(true)} />
          <Row label="Background lock timeout" value={TIMEOUTS.find((t) => t[0] === timeout)?.[1]} onPress={() => { const i = TIMEOUTS.findIndex((t) => t[0] === timeout); DB.setSet('lock_timeout', TIMEOUTS[(i + 1) % 4][0]); bump(); }} />
        </Group>
        <Group title="AI & health">
          <Row label="Gemini API key" sub="Saved in secure storage" value={hasKey ? 'Update' : 'Add'} onPress={() => setKeyS(true)} />
          <Row label="Health goal profile" value={s('goal', 'Lose weight')} onPress={() => setGoalS(true)} />
        </Group>
        <Group title="Money & alerts">
          <Row label="Manage wallets & categories" onPress={() => setManage(true)} />
          <Row label="Bill threshold notifications" sub="Checked when data changes and on app open" right={sw('notif')} />
          <Row label="Reminder lead days" sub="When to notify before a bill is due" value={LEADS.find((x) => x[0] === s('lead_days', '1,0'))?.[1] || '1 day + on day'}
            onPress={() => { const i = LEADS.findIndex((x) => x[0] === s('lead_days', '1,0')); DB.setSet('lead_days', LEADS[(i + 1) % LEADS.length][0]); bump(); syncAlerts(); }} />
          <Row label="Look-ahead window" sub="Flagged bills due within this many days count" value={`${s('horizon_days', '30')} days`} onPress={() => { const o = [15, 30, 45, 60]; const i = o.indexOf(parseInt(s('horizon_days', '30'), 10)); DB.setSet('horizon_days', o[(i + 1) % o.length]); bump(); syncAlerts(); }} />
        </Group>
        <Group title="Backup & restore">
          <Row label="Daily auto-backup" sub={autoInfo.exists ? `Last saved: ${autoInfo.date || 'ready'}` : 'Saves a local safety copy daily'} right={sw('auto_backup')} />
          <T v="label-md" c={C.textVar}>Exports your local data as one file. The API key and PIN are never included. Use the share sheet to send it to Gmail or Drive.</T>
          <View style={{ flexDirection: 'row', gap: G.sm, marginTop: G.sm }}>
            <Btn kind="secondary" icon="file-upload" label="Export file" style={{ flex: 1 }} onPress={() => run(exportBackup)} />
            <Btn kind="outline" icon="file-download" label="Import backup" style={{ flex: 1 }}
              onPress={() => Alert.alert('Import backup', 'This replaces all current data. A safety copy is saved first.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Choose file', onPress: () => run(importBackup, 'Backup restored') }])} />
          </View>
          <View style={{ flexDirection: 'row', gap: G.sm, marginTop: G.xs }}>
            <Btn kind="soft" icon="save" label="Auto-backup now" style={{ flex: 1 }} onPress={() => run(() => runAutoBackup(true), 'Auto-backup saved')} />
            {autoInfo.exists ? (
              <Btn kind="outline" icon="restore" label="Restore auto" style={{ flex: 1 }}
                onPress={() => Alert.alert('Restore auto-backup', `Restore from ${autoInfo.date || 'latest auto-backup'}?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Restore', onPress: () => run(restoreAutoBackup, 'Auto-backup restored') }])} />
            ) : null}
          </View>
          {autoInfo.exists ? <Btn kind="outline" icon="share" label="Share auto-backup file" style={{ marginTop: G.xs }} onPress={() => run(shareAutoBackup)} /> : null}
        </Group>
      </Page>
      <PinChange visible={pinS} onClose={() => setPinS(false)} />
      <KeySheet visible={keyS} onClose={() => setKeyS(false)} />
      <ManageSheet visible={manage} onClose={() => setManage(false)} />
      <Sheet visible={goalS} title="Health goal profile" onClose={() => setGoalS(false)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>{GOALS.map((g) => <Chip key={g} label={g} on={s('goal', 'Lose weight') === g} onPress={() => { DB.setSet('goal', g); bump(); setGoalS(false); }} />)}</View>
      </Sheet>
    </View>
  );
}
