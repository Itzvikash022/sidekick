import React, { useMemo, useState } from 'react';
import { View, TextInput, ScrollView, Pressable } from 'react-native';
import * as DB from '../db';
import * as Vault from '../vault';
import { useApp } from '../ctx';
import { C, G, R, TY } from '../theme';
import { T, Icon, IconBtn, Card, Badge, Empty } from '../ui';

const TONE = {
  Money: 'info',
  Bill: 'warning',
  Due: 'error',
  Task: 'neutral',
  Goal: 'success',
  Note: 'info',
  Meal: 'success',
  Exercise: 'info',
  Vault: 'warning',
};

export default function Search({ onBack }) {
  const { go } = useApp();
  const [q, setQ] = useState('');

  const results = useMemo(() => {
    const s = q.trim();
    if (!s) return [];
    let vaultHits = [];
    try {
      vaultHits = Vault.searchVault(s);
    } catch {}
    return [...DB.searchAll(s), ...vaultHits];
  }, [q]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm, paddingHorizontal: G.xl, paddingVertical: G.md }}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.low, borderRadius: R.md, paddingHorizontal: G.md, gap: G.xs }}>
          <Icon n="search" s={18} c={C.textVar} />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Search money, bills, tasks, notes, health, vault…"
            placeholderTextColor={C.outline}
            style={[TY['body-lg'], { flex: 1, color: C.text, paddingVertical: 10 }]}
          />
          {q ? (
            <Pressable onPress={() => setQ('')} hitSlop={8}>
              <Icon n="close" s={18} c={C.textVar} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 40, gap: G.sm }}>
        {!q.trim() ? (
          <Empty text="Type anything to search across transactions, bills, dues, tasks, goals, notes, meals, exercise, and vault documents." />
        ) : results.length === 0 ? (
          <Empty text={`No matches for "${q.trim()}".`} />
        ) : (
          results.map((r) => (
            <Card
              key={r.id}
              onPress={() => go(r.tab)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: G.lg, gap: G.md }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <T v="label-lg" numberOfLines={1}>{r.title}</T>
                {r.sub ? <T v="label-md" c={C.textVar} numberOfLines={1}>{r.sub}</T> : null}
              </View>
              <Badge label={r.kind} tone={TONE[r.kind] || 'neutral'} />
            </Card>
          ))
        )}
      </ScrollView>
    </View>
  );
}
