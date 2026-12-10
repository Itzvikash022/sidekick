import React, { useMemo, useState, useEffect } from 'react';
import { View, Alert, Switch, Pressable, ScrollView } from 'react-native';
import * as DB from '../db';
import { useApp } from '../ctx';
import { C, G } from '../theme';
import { T, Icon, Card, Btn, Page, SectionTitle, Field, Sheet, Chip, Badge, Seg, Empty } from '../ui';
import { inr, signed, iso, addDays, short, num, validDate } from '../lib';

const KIND_ICON = { bank: 'account-balance', cash: 'payments', card: 'credit-card' };

function EntrySheet({ visible, edit, onClose }) {
  const { bump } = useApp();
  const ws = useMemo(() => (visible ? DB.wallets() : []), [visible]);
  const [type, setType] = useState('spend');
  const [amount, setAmount] = useState('');
  const [cat, setCat] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(iso());
  const [split, setSplit] = useState(false);
  const [wid, setWid] = useState(null);
  const [parts, setParts] = useState({});
  const [err, setErr] = useState('');
  const cats = useMemo(() => (visible ? DB.categories(type) : []), [visible, type]);
  useEffect(() => {
    if (!visible) return;
    setErr('');
    if (edit) {
      setType(edit.type); setAmount(String(edit.amount)); setCat(edit.category || ''); setNote(edit.note || ''); setDate(edit.date);
      setSplit(edit.sp.length > 1); setWid(edit.sp[0]?.wid ?? null);
      setParts(Object.fromEntries(edit.sp.map((s) => [s.wid, String(s.a)])));
    } else { setType('spend'); setAmount(''); setNote(''); setDate(iso()); setSplit(false); setWid(DB.wallets()[0]?.id ?? null); setParts({}); }
  }, [visible, edit]);
  useEffect(() => { if (visible && !cats.find((c) => c.name === cat)) setCat(cats[0]?.name || ''); }, [cats, visible]);
  const sum = ws.reduce((a, w) => a + num(parts[w.id]), 0);
  const save = () => {
    const total = num(amount);
    if (total <= 0) return setErr('Enter an amount');
    if (!validDate(date)) return setErr('Date must be YYYY-MM-DD');
    let splits;
    if (split) {
      splits = ws.map((w) => ({ wallet_id: w.id, amount: num(parts[w.id]) })).filter((s) => s.amount > 0);
      if (Math.abs(sum - total) > 0.009) return setErr(`Split adds up to ${inr(sum)}; needs ${inr(total)}`);
    } else {
      if (!wid) return setErr('Pick a wallet');
      splits = [{ wallet_id: wid, amount: total }];
    }
    DB.saveTx({ id: edit?.id, type, amount: total, category: cat, note: note.trim(), date, splits });
    bump(); onClose();
  };
  return (
    <Sheet visible={visible} title={edit ? 'Edit entry' : 'Add entry'} onClose={onClose} footer={[
      edit ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delTx(edit.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save entry" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Seg options={[['spend', 'Spend'], ['income', 'Income']]} value={type} onChange={setType} />
      <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
      <T v="label-md" c={C.textVar}>Category</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>{cats.map((c) => <Chip key={c.id} label={c.name} on={cat === c.name} onPress={() => setCat(c.name)} />)}</View>
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
      <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      <View style={{ flexDirection: 'row', gap: G.sm }}><Chip label="Today" on={date === iso()} onPress={() => setDate(iso())} /><Chip label="Yesterday" on={date === addDays(iso(), -1)} onPress={() => setDate(addDays(iso(), -1))} /></View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T v="label-lg">Split across wallets</T><Switch value={split} onValueChange={setSplit} trackColor={{ true: C.secondary }} />
      </View>
      {split ? (
        <View style={{ gap: G.sm }}>
          {ws.map((w) => (
            <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}>
              <T v="body-md" style={{ flex: 1 }}>{w.name}</T>
              <View style={{ width: 130 }}><Field value={parts[w.id] || ''} onChangeText={(v) => setParts((p) => ({ ...p, [w.id]: v }))} keyboardType="decimal-pad" placeholder="0" /></View>
            </View>
          ))}
          <T v="label-md" c={Math.abs(num(amount) - sum) < 0.01 ? C.success : C.textVar}>Remaining {inr(num(amount) - sum)}</T>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>{ws.map((w) => <Chip key={w.id} label={w.name} on={wid === w.id} onPress={() => setWid(w.id)} />)}</View>
      )}
      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

function BillSheet({ visible, bill, onClose }) {
  const { bump } = useApp();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible) return; setErr('');
    setF(bill ? { ...bill, amount: String(bill.amount), flagged: !!bill.flagged } : { name: '', amount: '', next_due: iso(), recurrence: 'monthly', flagged: true });
  }, [visible, bill]);
  const save = () => {
    if (!f.name?.trim()) return setErr('Add a name');
    if (num(f.amount) <= 0) return setErr('Enter an amount');
    if (!validDate(f.next_due)) return setErr('Date must be YYYY-MM-DD');
    DB.saveBill({ ...f, name: f.name.trim(), amount: num(f.amount) }); bump(); onClose();
  };
  return (
    <Sheet visible={visible} title={bill ? 'Edit bill' : 'Add bill'} onClose={onClose} footer={[
      bill ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delBill(bill.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save bill" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Field label="Name" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="Rent EMI" />
      <Field label="Amount (₹)" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v })} keyboardType="decimal-pad" />
      <Field label="Next due date" value={f.next_due} onChangeText={(v) => setF({ ...f, next_due: v })} placeholder="YYYY-MM-DD" />
      <View style={{ flexDirection: 'row', gap: G.sm }}>
        {[['monthly', 'Monthly'], ['annual', 'Annual'], ['once', 'One-time']].map(([k, l]) => <Chip key={k} label={l} on={f.recurrence === k} onPress={() => setF({ ...f, recurrence: k })} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}><T v="label-lg">Flag for reminders</T><T v="label-md" c={C.textVar}>Counts toward the balance warning. Off keeps it as a note only.</T></View>
        <Switch value={!!f.flagged} onValueChange={(v) => setF({ ...f, flagged: v })} trackColor={{ true: C.secondary }} />
      </View>
      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

function PaySheet({ bill, onClose }) {
  const { bump } = useApp();
  const ws = useMemo(() => (bill ? DB.wallets() : []), [bill]);
  const [wid, setWid] = useState(null);
  useEffect(() => { setWid(ws[0]?.id ?? null); }, [bill]);
  return (
    <Sheet visible={!!bill} title="Mark paid" onClose={onClose} footer={[<Btn key="s" label="Confirm" style={{ flex: 1 }} onPress={() => { DB.markPaid(bill, wid); bump(); onClose(); }} />]}>
      <T v="body-md" c={C.textVar}>{bill?.name} · {inr(bill?.amount)}. Record the payment from:</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>
        {ws.map((w) => <Chip key={w.id} label={w.name} on={wid === w.id} onPress={() => setWid(w.id)} />)}
        <Chip label="Do not record" on={wid === null} onPress={() => setWid(null)} />
      </View>
    </Sheet>
  );
}

function DebtSheet({ visible, debt, onClose }) {
  const { bump } = useApp();
  const [f, setF] = useState({});
  useEffect(() => { if (visible) setF(debt ? { ...debt, amount: String(debt.amount) } : { person: '', direction: 'i_owe', amount: '', note: '', due_date: '' }); }, [visible, debt]);
  const save = () => {
    if (!f.person?.trim() || num(f.amount) <= 0) return;
    DB.saveDebt({ ...f, person: f.person.trim(), amount: num(f.amount), due_date: validDate(f.due_date) ? f.due_date : null }); bump(); onClose();
  };
  return (
    <Sheet visible={visible} title={debt ? 'Edit due' : 'Add due'} onClose={onClose} footer={[
      debt ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delDebt(debt.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Seg options={[['i_owe', 'I owe'], ['owed_to_me', 'Owed to me']]} value={f.direction} onChange={(v) => setF({ ...f, direction: v })} />
      <Field label="Person" value={f.person} onChangeText={(v) => setF({ ...f, person: v })} />
      <Field label="Amount (₹)" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v })} keyboardType="decimal-pad" />
      <Field label="Due date (optional)" value={f.due_date || ''} onChangeText={(v) => setF({ ...f, due_date: v })} placeholder="YYYY-MM-DD" />
      <Field label="Note" value={f.note || ''} onChangeText={(v) => setF({ ...f, note: v })} />
    </Sheet>
  );
}

export default function Money() {
  const { ver, bump } = useApp();
  const [tab, setTab] = useState('tx');
  const [fType, setFType] = useState('all');
  const [fWal, setFWal] = useState(null);
  const [fCat, setFCat] = useState('');
  const [showF, setShowF] = useState(false);
  const [entry, setEntry] = useState({ visible: false, edit: null });
  const [billS, setBillS] = useState({ visible: false, bill: null });
  const [debtS, setDebtS] = useState({ visible: false, debt: null });
  const [pay, setPay] = useState(null);
  const d = useMemo(() => ({ ws: DB.wallets(), bal: DB.totalBalance(), tx: DB.txList(200), bills: DB.bills(), st: DB.billStatus(), debts: DB.debts() }), [ver]);
  const cats = useMemo(() => [...new Set(d.tx.map((t) => t.category).filter(Boolean))], [d.tx]);
  const filteredTx = useMemo(() => d.tx.filter((t) => {
    if (fType !== 'all' && t.type !== fType) return false;
    if (fWal && !t.sp.some((s) => s.wid === fWal)) return false;
    if (fCat && t.category !== fCat) return false;
    return true;
  }), [d.tx, fType, fWal, fCat]);
  const hasFilter = fType !== 'all' || fWal !== null || fCat !== '';
  const sub = (t) => t.sp.length > 1 ? `Split: ${t.sp.map((s) => `${s.w} ${inr(s.a)}`).join(' + ')} · ${short(t.date)}` : `${t.sp[0]?.w ?? 'No wallet'} · ${t.category || 'Other'} · ${short(t.date)}`;
  return (
    <Page>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ gap: 4 }}><T v="label-md" c={C.textVar}>Total active balance</T><T v="display">{inr(d.bal)}</T></View>
          <Btn icon="add" label="Add entry" onPress={() => setEntry({ visible: true, edit: null })} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>
          {d.ws.map((w) => (
            <View key={w.id} style={{ width: '48.5%', backgroundColor: C.low, borderRadius: 12, padding: G.md, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon n={KIND_ICON[w.kind] || 'account-balance-wallet'} s={16} c={C.secondary} /><T v="label-md" c={C.textVar} numberOfLines={1} style={{ flex: 1 }}>{w.name}</T></View>
              <T v="title-lg">{inr(w.balance)}</T>
            </View>
          ))}
        </View>
      </Card>
      <Seg options={[['tx', 'Timeline'], ['bills', 'Bills'], ['debts', 'Debts']]} value={tab} onChange={setTab} />
      {tab === 'tx' ? (
        <>
          <SectionTitle
            title={`Transactions${hasFilter ? ` (${filteredTx.length})` : ''}`}
            right={showF ? 'Hide filter' : hasFilter ? 'Filter · active' : 'Filter'}
            onRight={() => setShowF((x) => !x)}
          />
          {showF ? (
            <Card style={{ padding: G.md, gap: G.sm }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: G.xs }}>
                {[['all', 'All'], ['spend', 'Spend'], ['income', 'Income']].map(([k, l]) => (
                  <Chip key={k} label={l} on={fType === k} onPress={() => setFType(k)} />
                ))}
                {hasFilter ? <Chip label="Reset" on={false} onPress={() => { setFType('all'); setFWal(null); setFCat(''); }} /> : null}
              </ScrollView>
              {d.ws.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: G.xs }}>
                  <Chip label="All wallets" on={fWal === null} onPress={() => setFWal(null)} />
                  {d.ws.map((w) => <Chip key={w.id} label={w.name} on={fWal === w.id} onPress={() => setFWal(fWal === w.id ? null : w.id)} />)}
                </ScrollView>
              ) : null}
              {cats.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: G.xs }}>
                  <Chip label="All categories" on={fCat === ''} onPress={() => setFCat('')} />
                  {cats.map((c) => <Chip key={c} label={c} on={fCat === c} onPress={() => setFCat(fCat === c ? '' : c)} />)}
                </ScrollView>
              ) : null}
            </Card>
          ) : null}
          {filteredTx.length === 0 ? <Empty text={hasFilter ? 'No transactions match this filter.' : 'No entries yet.'} /> : filteredTx.map((t) => (
            <Card key={t.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }} onPress={() => setEntry({ visible: true, edit: t })}>
              <View style={{ flex: 1, gap: 4 }}>
                <T v="label-lg">{t.note || t.category || 'Entry'}</T>
                <T v="label-md" c={C.textVar}>{sub(t)}</T>
              </View>
              <T v="title-lg" c={t.type === 'spend' ? C.primary : C.success}>{signed(t.type === 'spend' ? -t.amount : t.amount)}</T>
            </Card>
          ))}
        </>
      ) : null}
      {tab === 'bills' ? (
        <>
          {d.st.flagged.length ? (
            <View style={{ backgroundColor: d.st.short > 0 ? C.errorContainer : C.successC, borderRadius: 12, padding: G.md, flexDirection: 'row', alignItems: 'center', gap: G.sm }}>
              <Icon n={d.st.short > 0 ? 'warning' : 'check-circle'} c={d.st.short > 0 ? C.onErrorContainer : C.onSuccessC} />
              <T v="label-lg" c={d.st.short > 0 ? C.onErrorContainer : C.onSuccessC} style={{ flex: 1 }}>{d.st.short > 0 ? `Short ${inr(d.st.short)} for flagged bills` : 'Balance covers flagged bills'}</T>
              <T v="label-md" c={d.st.short > 0 ? C.onErrorContainer : C.onSuccessC}>{inr(d.st.need)}</T>
            </View>
          ) : null}
          <SectionTitle title="Bills, EMIs & dues" right="+ Add bill" onRight={() => setBillS({ visible: true, bill: null })} />
          {d.bills.length === 0 ? <Empty text="No bills added." /> : d.bills.map((b) => (
            <Card key={b.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }} onPress={() => setBillS({ visible: true, bill: b })}>
              <View style={{ gap: 4, flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}><T v="label-lg">{b.name}</T><Badge label={b.flagged ? 'Flagged' : 'Unflagged'} tone={b.flagged ? 'error' : 'neutral'} /></View>
                <T v="label-md" c={C.textVar}>{b.flagged ? `Due ${short(b.next_due)} · ${b.recurrence}` : 'Note only · No reminder'}</T>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <T v="title-lg" c={b.flagged ? C.text : C.textVar}>{inr(b.amount)}</T>
                <Btn small kind="soft" label="Mark paid" onPress={() => setPay(b)} />
              </View>
            </Card>
          ))}
        </>
      ) : null}
      {tab === 'debts' ? (
        <>
          <SectionTitle title="Dues" right="+ Add due" onRight={() => setDebtS({ visible: true, debt: null })} />
          {d.debts.length === 0 ? <Empty text="Nothing owed either way." /> : d.debts.map((x) => (
            <Card key={x.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg, opacity: x.settled ? 0.55 : 1 }} onPress={() => setDebtS({ visible: true, debt: x })}>
              <View style={{ gap: 4, flex: 1 }}>
                <T v="label-lg">{x.person}</T>
                <T v="label-md" c={C.textVar}>{x.direction === 'i_owe' ? 'You owe' : 'Owed to you'}{x.due_date ? ` · by ${short(x.due_date)}` : ''}{x.note ? ` · ${x.note}` : ''}</T>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <T v="title-lg" c={x.direction === 'i_owe' ? C.primary : C.success}>{inr(x.amount)}</T>
                <Btn small kind="soft" label={x.settled ? 'Reopen' : 'Mark settled'} onPress={() => { DB.settleDebt(x.id, x.settled ? 0 : 1); bump(); }} />
              </View>
            </Card>
          ))}
        </>
      ) : null}
      <EntrySheet visible={entry.visible} edit={entry.edit} onClose={() => setEntry({ visible: false, edit: null })} />
      <BillSheet visible={billS.visible} bill={billS.bill} onClose={() => setBillS({ visible: false, bill: null })} />
      <DebtSheet visible={debtS.visible} debt={debtS.debt} onClose={() => setDebtS({ visible: false, debt: null })} />
      <PaySheet bill={pay} onClose={() => setPay(null)} />
    </Page>
  );
}
