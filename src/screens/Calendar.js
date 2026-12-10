import React, { useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import * as DB from '../db';
import { useApp } from '../ctx';
import { C, G, R } from '../theme';
import { T, IconBtn, Card, Page, Badge, Empty, SectionTitle } from '../ui';
import { iso, longDay, inr, signed } from '../lib';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['M','T','W','T','F','S','S'];
const p2 = (n) => String(n).padStart(2, '0');

export default function Calendar({ onBack }) {
  const { ver, go } = useApp();
  const today = iso();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [selected, setSelected] = useState(today);

  const ym = `${cursor.y}-${p2(cursor.m + 1)}`;
  const dots = useMemo(() => DB.monthDots(ym), [ym, ver]);
  const details = useMemo(() => DB.dayDetails(selected), [selected, ver]);

  const cells = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const total = new Date(cursor.y, cursor.m + 1, 0).getDate();
    const list = [];
    for (let i = 0; i < offset; i++) list.push(null);
    for (let d = 1; d <= total; d++) list.push(`${ym}-${p2(d)}`);
    return list;
  }, [cursor, ym]);

  const shiftMonth = (delta) => {
    const d = new Date(cursor.y, cursor.m + delta, 1);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: G.xl, paddingVertical: G.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
          <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
          <T v="title-md">Calendar</T>
        </View>
        <Pressable onPress={() => { const d = new Date(); setCursor({ y: d.getFullYear(), m: d.getMonth() }); setSelected(today); }}>
          <T v="label-md" c={C.secondary}>Today</T>
        </Pressable>
      </View>

      <Page>
        <Card style={{ gap: G.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <IconBtn icon="chevron-left" label="Previous month" onPress={() => shiftMonth(-1)} />
            <T v="title-md">{MONTHS[cursor.m]} {cursor.y}</T>
            <IconBtn icon="chevron-right" label="Next month" onPress={() => shiftMonth(1)} />
          </View>

          <View style={{ flexDirection: 'row' }}>
            {DOW.map((d, i) => (
              <View key={i} style={{ width: '14.28%', alignItems: 'center', paddingVertical: 4 }}>
                <T v="label-md" c={C.textVar}>{d}</T>
              </View>
            ))}
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {cells.map((dateStr, idx) => {
              if (!dateStr) return <View key={`e-${idx}`} style={{ width: '14.28%', height: 44 }} />;
              const dayNum = parseInt(dateStr.slice(8), 10);
              const isSel = dateStr === selected;
              const isToday = dateStr === today;
              const dm = dots[dateStr] || {};
              return (
                <Pressable
                  key={dateStr}
                  onPress={() => setSelected(dateStr)}
                  style={{
                    width: '14.28%',
                    height: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: R.md,
                    backgroundColor: isSel ? C.primary : isToday ? C.low : 'transparent',
                  }}
                >
                  <T v="label-lg" c={isSel ? C.onPrimary : isToday ? C.primary : C.text}>{dayNum}</T>
                  <View style={{ flexDirection: 'row', gap: 3, height: 6, alignItems: 'center' }}>
                    {dm.bill ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: isSel ? '#fff' : C.error }} /> : null}
                    {dm.debt ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: isSel ? '#fff' : C.warning }} /> : null}
                    {dm.tx ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: isSel ? '#fff' : C.secondary }} /> : null}
                    {dm.health ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: isSel ? '#fff' : C.success }} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.md, paddingTop: G.xs }}>
            {[[C.error, 'Bill due'], [C.warning, 'Debt due'], [C.secondary, 'Money'], [C.success, 'Health']].map(([col, lbl]) => (
              <View key={lbl} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: col }} />
                <T v="label-sm" c={C.textVar}>{lbl}</T>
              </View>
            ))}
          </View>
        </Card>

        <SectionTitle title={selected === today ? `Today · ${longDay(selected)}` : longDay(selected)} />

        {details.bills.length === 0 && details.debts.length === 0 && details.tx.length === 0 && details.meals.length === 0 && details.exercise.length === 0 && details.weights.length === 0 ? (
          <Empty text="Nothing logged or due on this date." />
        ) : (
          <View style={{ gap: G.sm }}>
            {details.bills.map((b) => (
              <Card key={`b-${b.id}`} onPress={() => go('money')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <View style={{ gap: 2 }}><T v="label-lg">{b.name}</T><Badge label="Bill due" tone="error" /></View>
                <T v="title-md">{inr(b.amount)}</T>
              </Card>
            ))}
            {details.debts.map((d) => (
              <Card key={`d-${d.id}`} onPress={() => go('money')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <View style={{ gap: 2 }}><T v="label-lg">{d.person}</T><Badge label={d.direction === 'i_owe' ? 'You owe' : 'Owed to you'} tone="warning" /></View>
                <T v="title-md">{inr(d.amount)}</T>
              </Card>
            ))}
            {details.tx.map((t) => (
              <Card key={`t-${t.id}`} onPress={() => go('money')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <View style={{ gap: 2 }}><T v="label-lg">{t.note || t.category || 'Entry'}</T><T v="label-md" c={C.textVar}>{t.category || 'Other'}</T></View>
                <T v="title-md" c={t.type === 'spend' ? C.primary : C.success}>{signed(t.type === 'spend' ? -t.amount : t.amount)}</T>
              </Card>
            ))}
            {details.weights.map((w) => (
              <Card key={`w-${w.id}`} onPress={() => go('health')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <T v="label-lg">Weight logged</T><T v="title-md">{w.weight} kg</T>
              </Card>
            ))}
            {details.meals.map((m) => (
              <Card key={`m-${m.id}`} onPress={() => go('health')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <View style={{ flex: 1 }}><T v="label-lg">{m.what}</T><T v="label-md" c={C.textVar}>Meal · {m.time}{m.qty ? ` · ${m.qty}` : ''}</T></View>
              </Card>
            ))}
            {details.exercise.map((e) => (
              <Card key={`e-${e.id}`} onPress={() => go('health')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.lg }}>
                <View style={{ flex: 1 }}><T v="label-lg">{e.what}</T><T v="label-md" c={C.textVar}>Exercise · {e.time}{e.qty ? ` · ${e.qty}` : ''}</T></View>
              </Card>
            ))}
          </View>
        )}
      </Page>
    </View>
  );
}
