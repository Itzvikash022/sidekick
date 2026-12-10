import React, { useMemo, useState, useEffect } from 'react';
import { View, Switch, Pressable } from 'react-native';
import Slider from '@react-native-community/slider';
import * as DB from '../db';
import { useApp } from '../ctx';
import { C, G } from '../theme';
import { T, Icon, IconBtn, Card, Btn, Page, SectionTitle, Check, Field, Sheet, Chip, Badge, Seg, Empty } from '../ui';
import { iso, short, validDate, weekRange, monthRange } from '../lib';

function TaskSheet({ task, onClose }) {
  const { bump } = useApp();
  const [title, setTitle] = useState('');
  useEffect(() => { setTitle(task?.title || ''); }, [task]);
  return (
    <Sheet visible={!!task} title="Edit task" onClose={onClose} footer={[
      <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delTask(task.id); bump(); onClose(); }} />,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={() => { if (title.trim()) { DB.renameTask(task.id, title.trim()); bump(); onClose(); } }} />,
    ]}>
      <Field label="Title" value={title} onChangeText={setTitle} />
    </Sheet>
  );
}

function GoalSheet({ goal, visible, onClose }) {
  const { bump } = useApp();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible) return;
    setErr('');
    if (goal?.id) setF({ ...goal });
    else { const [a, b] = weekRange(); setF({ title: '', scope: 'This week', start_date: a, end_date: b, notes: '' }); }
  }, [visible, goal]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const scope = (s) => {
    const [a, b] = s === 'This week' ? weekRange() : s === 'This month' ? monthRange() : [f.start_date, f.end_date];
    setF((x) => ({ ...x, scope: s, start_date: a, end_date: b }));
  };
  const save = () => {
    if (!f.title?.trim()) return setErr('Add a title');
    if (!validDate(f.start_date) || !validDate(f.end_date)) return setErr('Dates must be YYYY-MM-DD');
    if (f.end_date < f.start_date) return setErr('End date is before start date');
    DB.saveGoal({ ...f, title: f.title.trim() }); bump(); onClose();
  };
  return (
    <Sheet visible={visible} title={goal?.id ? 'Edit goal' : 'New goal'} onClose={onClose} footer={[
      goal?.id ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delGoal(goal.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save goal" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Field label="Goal" value={f.title} onChangeText={set('title')} placeholder="Run 25 km before Sunday" />
      <View style={{ flexDirection: 'row', gap: G.sm }}>
        {['This week', 'This month', 'Custom'].map((s) => <Chip key={s} label={s} on={f.scope === s} onPress={() => scope(s)} />)}
      </View>
      <View style={{ flexDirection: 'row', gap: G.sm }}>
        <View style={{ flex: 1 }}><Field label="Start" value={f.start_date} onChangeText={(v) => setF((x) => ({ ...x, start_date: v, scope: 'Custom' }))} placeholder="YYYY-MM-DD" /></View>
        <View style={{ flex: 1 }}><Field label="End" value={f.end_date} onChangeText={(v) => setF((x) => ({ ...x, end_date: v, scope: 'Custom' }))} placeholder="YYYY-MM-DD" /></View>
      </View>
      <Field label="Notes" value={f.notes} onChangeText={set('notes')} multiline />
      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

function GoalCard({ g, onEdit }) {
  const { bump } = useApp();
  const [p, setP] = useState(g.progress);
  useEffect(() => setP(g.progress), [g.progress]);
  const [label, tone] = DB.goalStatus({ ...g, progress: p });
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T v="label-md" c={C.textVar}>{g.scope} · {short(g.start_date)} – {short(g.end_date)}</T>
        <Badge label={label} tone={tone} />
      </View>
      <Pressable onPress={onEdit}><T v="headline-md">{g.title}</T></Pressable>
      {g.notes ? <T v="body-md" c={C.textVar}>{g.notes}</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}>
        <Slider style={{ flex: 1, height: 32 }} minimumValue={0} maximumValue={100} step={1} value={p}
          minimumTrackTintColor={C.secondary} maximumTrackTintColor={C.cont} thumbTintColor={C.secondary}
          onValueChange={setP} onSlidingComplete={(v) => { DB.setProgress(g.id, v); bump(); }} />
        <T v="label-md" c={C.secondary} style={{ width: 36, textAlign: 'right' }}>{Math.round(p)}%</T>
      </View>
    </Card>
  );
}

function NoteSheet({ visible, note, onClose }) {
  const { bump } = useApp();
  const [f, setF] = useState({ title: '', body: '', pinned: false });
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible) return;
    setErr('');
    setF(note?.id ? { ...note, pinned: !!note.pinned } : { title: '', body: '', pinned: false });
  }, [visible, note]);
  const save = () => {
    if (!f.title?.trim()) return setErr('Add a title');
    DB.saveNote({ id: note?.id, title: f.title.trim(), body: f.body || '', pinned: f.pinned });
    bump(); onClose();
  };
  return (
    <Sheet visible={visible} title={note?.id ? 'Edit note' : 'New note'} onClose={onClose} footer={[
      note?.id ? <Btn key="d" kind="danger" label="Delete" onPress={() => { DB.delNote(note.id); bump(); onClose(); }} /> : null,
      <Btn key="s" label="Save note" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Field label="Title" value={f.title} onChangeText={(v) => setF((x) => ({ ...x, title: v }))} placeholder="Quick note title" />
      <Field label="Body" value={f.body} onChangeText={(v) => setF((x) => ({ ...x, body: v }))} placeholder="Write anything…" multiline />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T v="label-lg">Pin to top</T>
        <Switch value={!!f.pinned} onValueChange={(v) => setF((x) => ({ ...x, pinned: v }))} trackColor={{ true: C.secondary }} />
      </View>
      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

export default function Goals() {
  const { ver, bump } = useApp();
  const [mode, setMode] = useState('tasks');
  const [title, setTitle] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [showArch, setShowArch] = useState(false);
  const [editTask, setEditTask] = useState(null);
  const [goalSheet, setGoalSheet] = useState({ visible: false, goal: null });
  const [noteSheet, setNoteSheet] = useState({ visible: false, note: null });
  const d = useMemo(() => ({ open: DB.openTasks(), done: DB.doneTasks(), goals: DB.activeGoals(), arch: DB.archivedGoals(), notes: DB.notesList() }), [ver]);
  const add = () => { if (title.trim()) { DB.addTask(title.trim()); setTitle(''); bump(); } };
  const row = (t, done) => (
    <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.low, borderRadius: 12, padding: G.md }}>
      <Pressable style={{ flex: 1 }} onPress={() => setEditTask(t)}><T v="body-md" c={done ? C.textVar : C.text} style={done ? { textDecorationLine: 'line-through' } : null}>{t.title}</T></Pressable>
      <Check on={done} onPress={() => { DB.toggleTask(t.id, !done); bump(); }} />
    </View>
  );
  return (
    <Page>
      <Seg options={[['tasks', 'Tasks & Goals'], ['notes', `Notes (${d.notes.length})`]]} value={mode} onChange={setMode} />
      {mode === 'tasks' ? (
        <>
          <View style={{ flexDirection: 'row', gap: G.sm, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Field value={title} onChangeText={setTitle} placeholder="Add a task (title only)" onSubmitEditing={add} returnKeyType="done" /></View>
            <Btn label="Add" onPress={add} />
          </View>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}><T v="title-lg">Tasks</T><Badge label={String(d.open.length)} tone="neutral" /></View>
              <Pressable onPress={() => setShowDone((x) => !x)}><T v="label-md" c={C.secondary}>{showDone ? 'Hide' : 'Show'} completed ({d.done.length})</T></Pressable>
            </View>
            {d.open.length === 0 ? <Empty text="No open tasks." /> : d.open.map((t) => row(t, false))}
            {showDone ? d.done.map((t) => row(t, true)) : null}
          </Card>
          <SectionTitle title="Goals" right="+ New goal" onRight={() => setGoalSheet({ visible: true, goal: null })} />
          {d.goals.length === 0 ? <Empty text="No active goals. Add one for this week or month." /> : d.goals.map((g) => <GoalCard key={g.id} g={g} onEdit={() => setGoalSheet({ visible: true, goal: g })} />)}
          {d.arch.length ? (
            <>
              <Pressable onPress={() => setShowArch((x) => !x)}><T v="label-md" c={C.secondary}>{showArch ? 'Hide' : 'Show'} archived goals ({d.arch.length})</T></Pressable>
              {showArch ? d.arch.map((g) => <GoalCard key={g.id} g={g} onEdit={() => setGoalSheet({ visible: true, goal: g })} />) : null}
            </>
          ) : null}
        </>
      ) : (
        <>
          <SectionTitle title="Quick notes" right="+ New note" onRight={() => setNoteSheet({ visible: true, note: null })} />
          {d.notes.length === 0 ? <Empty text="No notes yet. Save quick thoughts, lists, or reminders." /> : d.notes.map((n) => (
            <Card key={n.id} onPress={() => setNoteSheet({ visible: true, note: n })} style={{ padding: G.lg, gap: G.xs }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: G.sm }}>
                <T v="label-lg" style={{ flex: 1 }}>{n.title}</T>
                <IconBtn
                  icon={n.pinned ? 'push-pin' : 'outlined-flag'}
                  label={n.pinned ? 'Unpin' : 'Pin'}
                  size={32}
                  bg={n.pinned ? C.secondaryContainer : C.low}
                  c={n.pinned ? C.onSecondaryContainer : C.textVar}
                  onPress={() => { DB.toggleNotePin(n.id, !n.pinned); bump(); }}
                />
              </View>
              {n.body ? <T v="body-md" c={C.textVar} numberOfLines={3}>{n.body}</T> : null}
            </Card>
          ))}
        </>
      )}
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
      <GoalSheet visible={goalSheet.visible} goal={goalSheet.goal} onClose={() => setGoalSheet({ visible: false, goal: null })} />
      <NoteSheet visible={noteSheet.visible} note={noteSheet.note} onClose={() => setNoteSheet({ visible: false, note: null })} />
    </Page>
  );
}
