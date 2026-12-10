import React, { useMemo } from 'react';
import { View } from 'react-native';
import * as DB from '../db';
import { getKey } from '../secure';
import { useApp } from '../ctx';
import { C, G } from '../theme';
import { T, Icon, Card, Btn, Page, SectionTitle, Check, Progress, Empty } from '../ui';
import { inr, iso, short } from '../lib';

export default function Today() {
  const { ver, bump, go, open } = useApp();
  const d = useMemo(() => ({
    bal: DB.totalBalance(), ws: DB.wallets().length, st: DB.billStatus(),
    tasks: DB.openTasks(), goals: DB.activeGoals().slice(0, 2),
    meals: DB.mealsOn(iso()), ex: DB.exerciseOn(iso()),
  }), [ver]);
  return (
    <Page>
      <Card onPress={() => go('money')} style={{ gap: G.xs }}>
        <T v="label-md" c={C.textVar}>Total active balance</T>
        <T v="display">{inr(d.bal)}</T>
        <T v="label-md" c={C.textVar}>{d.ws} wallet{d.ws === 1 ? '' : 's'} · tap to open money</T>
      </Card>
      {d.st.short > 0 ? (
        <View style={{ backgroundColor: C.errorContainer, borderRadius: 12, padding: G.md, flexDirection: 'row', gap: G.sm, alignItems: 'center' }}>
          <Icon n="warning" c={C.onErrorContainer} />
          <T v="label-lg" c={C.onErrorContainer} style={{ flex: 1 }}>Short {inr(d.st.short)} for flagged bills due by {short(d.st.until)}</T>
        </View>
      ) : null}
      <Card>
        <SectionTitle title="Open tasks" right="See all" onRight={() => go('goals')} />
        {d.tasks.length === 0 ? <Empty text="Nothing pending." /> : d.tasks.slice(0, 3).map((t) => (
          <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.low, borderRadius: 12, padding: G.md }}>
            <T v="body-md" style={{ flex: 1 }}>{t.title}</T>
            <Check on={false} onPress={() => { DB.toggleTask(t.id, true); bump(); }} />
          </View>
        ))}
      </Card>
      <Card>
        <SectionTitle title="Goals" right="See all" onRight={() => go('goals')} />
        {d.goals.length === 0 ? <Empty text="No active goals." /> : d.goals.map((g) => (
          <View key={g.id} style={{ gap: 4 }}>
            <T v="label-lg">{g.title}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}><Progress value={g.progress} /><T v="label-md" c={C.secondary}>{g.progress}%</T></View>
          </View>
        ))}
      </Card>
      <Card onPress={() => go('health')}>
        <SectionTitle title="Health today" />
        <T v="body-md" c={C.textVar}>{d.meals.length} meal{d.meals.length === 1 ? '' : 's'} · {d.ex.length} activit{d.ex.length === 1 ? 'y' : 'ies'}{d.meals.length ? ` · last: ${d.meals[d.meals.length - 1].what}` : ''}</T>
      </Card>
      <Btn kind="secondary" icon="auto-awesome" label="Ask the Gemini coach" onPress={async () => open((await getKey()) ? 'coach' : 'settings-key')} />
    </Page>
  );
}
