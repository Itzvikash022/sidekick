import React, { useEffect, useRef, useState } from 'react';
import { View, ScrollView, TextInput, Pressable, ActivityIndicator } from 'react-native';
import * as DB from '../db';
import { askCoach } from '../ai';
import { getKey } from '../secure';
import { useApp } from '../ctx';
import { C, G, R, TY } from '../theme';
import { T, Icon, IconBtn, Chip } from '../ui';

const QUICK = [['Review today\u2019s meals', 'meals', 'Review what I ate this week and be honest about it. What should I change?'], ['Summarise my spending', 'money', 'Summarise my spending and tell me what I should cut or avoid.'], ['Pending goals & tasks', 'goals', 'Summarise my pending goals and tasks and what to focus on first.']];

export default function Coach({ onBack }) {
  const { ver, bump, open } = useApp();
  const [msgs, setMsgs] = useState(() => DB.chatAll());
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { setTimeout(() => ref.current?.scrollToEnd({ animated: true }), 50); }, [msgs, busy]);
  const send = async (prompt, scope = 'all') => {
    const q = (prompt || text).trim(); if (!q || busy) return;
    if (!(await getKey())) { open('settings-key'); return; }
    setText(''); DB.addChat('user', q); const hist = DB.chatAll(); setMsgs(hist); setBusy(true);
    try {
      const r = await askCoach(q, scope, hist.slice(0, -1));
      DB.addChat('model', r.text, r.note);
    } catch (e) { DB.addChat('error', e.message); }
    setBusy(false); setMsgs(DB.chatAll()); bump();
  };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md, paddingHorizontal: G.xl, paddingVertical: G.md }}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
        <View style={{ flex: 1 }}><T v="title-md">Gemini coach</T><T v="label-md" c={C.secondary}>On-demand · {DB.getSet('goal', 'Lose weight')}</T></View>
        <Chip label="Clear" onPress={() => { DB.clearChat(); setMsgs([]); }} />
      </View>
      <ScrollView ref={ref} contentContainerStyle={{ padding: G.xl, gap: G.md }} keyboardShouldPersistTaps="handled">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: G.sm }}>
          {QUICK.map(([l, s, p]) => <Chip key={l} label={l} onPress={() => send(p, s)} />)}
        </ScrollView>
        {msgs.length === 0 ? <T v="body-md" c={C.textVar}>Ask about meals, money or goals. Only a compact summary is sent, and only when you ask.</T> : null}
        {msgs.map((m) => m.role === 'user' ? (
          <View key={m.id} style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: C.secondary, borderRadius: R.lg, padding: G.md }}><T v="body-md" c="#fff">{m.text}</T></View>
        ) : (
          <View key={m.id} style={{ alignSelf: 'flex-start', maxWidth: '92%', backgroundColor: m.role === 'error' ? C.errorContainer : C.lowest, borderRadius: R.lg, padding: G.md, gap: 6 }}>
            {m.role === 'model' ? <T v="label-md" c={C.primary}>Coach · profile-aware</T> : null}
            <T v="body-md" c={m.role === 'error' ? C.onErrorContainer : C.text}>{m.text}</T>
            {m.note ? <T v="label-sm" c={C.textVar}>{m.note}</T> : null}
          </View>
        ))}
        {busy ? <View style={{ flexDirection: 'row', gap: G.sm, alignItems: 'center' }}><ActivityIndicator color={C.secondary} /><T v="label-md" c={C.textVar}>Thinking…</T></View> : null}
        <View style={{ flexDirection: 'row', gap: G.sm, backgroundColor: C.low, borderRadius: R.md, padding: G.md, alignItems: 'center' }}>
          <Icon n="shield" s={16} c={C.secondary} /><T v="label-md" c={C.textVar} style={{ flex: 1 }}>Only compact summaries are sent to Gemini when you ask.</T>
        </View>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: G.sm, padding: G.md, paddingHorizontal: G.xl, alignItems: 'center' }}>
        <TextInput value={text} onChangeText={setText} placeholder="Ask about meals, money, or goals…" placeholderTextColor={C.outline} onSubmitEditing={() => send()}
          style={[TY['body-lg'], { flex: 1, backgroundColor: C.low, borderRadius: R.md, paddingHorizontal: G.md, paddingVertical: 10, color: C.text }]} />
        <Pressable onPress={() => send()} style={{ width: 44, height: 44, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}><Icon n="send" s={20} c="#fff" /></Pressable>
      </View>
    </View>
  );
}
