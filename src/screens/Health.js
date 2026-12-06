import React, { useMemo, useState, useEffect } from 'react';
import { View, Pressable } from 'react-native';
import * as DB from '../db';
import { useApp } from '../ctx';
import { C, G } from '../theme';
import { T, Icon, Card, Btn, Page, SectionTitle, Field, Sheet, Chip, IconBtn, Empty } from '../ui';
import { iso, hhmm, addDays, longDay, short, num, validDate, validTime } from '../lib';

export const GOALS = ['Lose weight', 'Lose belly fat', 'Maintain', 'Gain weight'];

function LogSheet({ cfg, date, onClose }) {
  const { bump } = useApp();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!cfg) return; setErr('');
    setF(cfg.item ? { ...cfg.item } : { what: '', qty: '', date, time: hhmm() });
  }, [cfg]);
  const save = () => {
    if (!f.what?.trim()) return setErr('Describe it');
    if (!validTime(f.time || '')) return setErr('Time must be HH:mm');
    if (!validDate(f.date)) return setErr('Date must be YYYY-MM-DD');
    DB.saveLog(cfg.table, { ...f, what: f.what.trim() }); bump(); onClose();
  };
  const meal = cfg?.table === 'meals';
  return (
    <Sheet visible={!!cfg} title={`${cfg?.item ? 'Edit' : 'Log'} ${meal ? 'meal' : 'exercise'}`} onClose={onClose} footer={[
      cfg?.item ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delLog(cfg.table, cfg.item.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Field label={meal ? 'What did you eat?' : 'Activity'} value={f.what} onChangeText={(v) => setF({ ...f, what: v })} placeholder={meal ? 'Grilled paneer bowl, dal, 2 rotis' : 'Brisk walk'} />
      <Field label={meal ? 'How much?' : 'Duration or amount'} value={f.qty || ''} onChangeText={(v) => setF({ ...f, qty: v })} placeholder={meal ? '1 plate' : '30 min'} />
      <View style={{ flexDirection: 'row', gap: G.sm }}>
        <View style={{ flex: 1 }}><Field label="Date" value={f.date} onChangeText={(v) => setF({ ...f, date: v })} /></View>
        <View style={{ flex: 1 }}><Field label="Time (24h)" value={f.time} onChangeText={(v) => setF({ ...f, time: v })} placeholder="13:15" /></View>
      </View>
      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

function ProfileSheet({ visible, onClose }) {
  const { bump } = useApp();
  const [h, setH] = useState(''); const [g, setG] = useState('Lose weight');
  useEffect(() => { if (visible) { setH(DB.getSet('height', '')); setG(DB.getSet('goal', 'Lose weight')); } }, [visible]);
  return (
    <Sheet visible={visible} title="Health profile" onClose={onClose} footer={[<Btn key="s" label="Save" style={{ flex: 1 }} onPress={() => { DB.setSet('height', h); DB.setSet('goal', g); bump(); onClose(); }} />]}>
      <Field label="Height (cm)" value={h} onChangeText={setH} keyboardType="decimal-pad" />
      <T v="label-md" c={C.textVar}>Goal profile (shapes the coach's advice)</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>{GOALS.map((x) => <Chip key={x} label={x} on={g === x} onPress={() => setG(x)} />)}</View>
    </Sheet>
  );
}

function WeightSheet({ visible, onClose }) {
  const { bump } = useApp();
  const [w, setW] = useState(''); const [dt, setDt] = useState(iso());
  useEffect(() => { if (visible) { setW(''); setDt(iso()); } }, [visible]);
  return (
    <Sheet visible={visible} title="Log weight" onClose={onClose} footer={[<Btn key="s" label="Save" style={{ flex: 1 }} onPress={() => { if (num(w) > 0 && validDate(dt)) { DB.addWeight(num(w), dt); bump(); onClose(); } }} />]}>
      <Field label="Weight (kg)" value={w} onChangeText={setW} keyboardType="decimal-pad" />
      <Field label="Date" value={dt} onChangeText={setDt} />
    </Sheet>
  );
}

export default function Health() {
  const { ver } = useApp();
  const [day, setDay] = useState(iso());
  const [log, setLog] = useState(null);
  const [profile, setProfile] = useState(false);
  const [wt, setWt] = useState(false);
  const d = useMemo(() => ({ w: DB.weights(3), meals: DB.mealsOn(day), ex: DB.exerciseOn(day), goal: DB.getSet('goal', 'Lose weight'), h: DB.getSet('height', '') }), [ver, day]);
  const last = d.w[d.w.length - 1];
  const item = (table, it, icon) => (
    <Card key={it.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: G.lg }} onPress={() => setLog({ table, item: it })}>
      <View style={{ gap: 4, flex: 1 }}><T v="label-lg">{it.what}</T><T v="label-md" c={C.textVar}>{it.time}{it.qty ? ` · ${it.qty}` : ''}</T></View>
      <Icon n="edit" s={18} c={C.textVar} />
    </Card>
  );
  return (
    <Page>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable onPress={() => setProfile(true)}><T v="label-md" c={C.textVar}>Goal: {d.goal}{d.h ? ` · ${d.h} cm` : ''}  ›</T></Pressable>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T v="display">{last ? `${last.weight} kg` : '-- kg'}</T>
          <Btn kind="outline" icon="monitor-weight" label="Log weight" onPress={() => setWt(true)} />
        </View>
        {d.w.length ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {d.w.map((x) => <View key={x.id}><T v="label-md" c={C.textVar}>{short(x.date)}</T><T v="title-md">{x.weight} kg</T></View>)}
          </View>
        ) : <T v="label-md" c={C.textVar}>No weigh-ins yet.</T>}
      </Card>
      <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: G.md }}>
        <IconBtn icon="chevron-left" label="Previous day" onPress={() => setDay(addDays(day, -1))} />
        <T v="label-lg">{day === iso() ? 'Today · ' : ''}{longDay(day)}</T>
        <IconBtn icon="chevron-right" label="Next day" onPress={() => setDay(addDays(day, 1))} />
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T v="title-lg">Meals</T><Btn small icon="add" label="Log meal" onPress={() => setLog({ table: 'meals', item: null })} />
      </View>
      {d.meals.length ? d.meals.map((m) => item('meals', m)) : <Empty text="No meals logged for this day." />}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T v="title-lg">Exercise</T><Btn small kind="outline" label="Log exercise" onPress={() => setLog({ table: 'exercise', item: null })} />
      </View>
      {d.ex.length ? d.ex.map((m) => item('exercise', m)) : <Empty text="No exercise logged for this day." />}
      <T v="label-md" c={C.textVar}>Log only what you ate and how much. Calories live in your nutrition app.</T>
      <LogSheet cfg={log} date={day} onClose={() => setLog(null)} />
      <ProfileSheet visible={profile} onClose={() => setProfile(false)} />
      <WeightSheet visible={wt} onClose={() => setWt(false)} />
    </Page>
  );
}
