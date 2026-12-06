import * as DB from './db';
import { getKey } from './secure';
import { iso, addDays, inr, short } from './lib';

const GOAL_HINT = {
  'Lose weight': 'The user wants to lose weight. Favour a modest calorie deficit, protein, vegetables, fewer late heavy meals and regular walking.',
  'Lose belly fat': 'The user wants to lose belly fat. Favour a modest calorie deficit, high protein, fewer refined carbs and sugary snacks, no heavy late meals, plus steady activity.',
  Maintain: 'The user wants to maintain weight. Favour balance, consistency and regular movement.',
  'Gain weight': 'The user wants to gain weight. Favour a calorie surplus, protein at every meal, calorie-dense whole foods and strength training; flag skipped meals.',
};

function profileBlock() {
  const w = DB.weights(5).map((x) => `${x.date}: ${x.weight}kg`).join(', ') || 'none';
  return `PROFILE: height ${DB.getSet('height', '?')}cm, goal "${DB.getSet('goal', 'Lose weight')}", weigh-ins: ${w}`;
}
function mealsBlock() {
  const from = addDays(iso(), -6);
  const m = DB.mealsSince(from).map((x) => `${x.date} ${x.time || ''} ${x.what} (${x.qty || 'n/a'})`).join('\n') || 'none logged';
  const e = DB.exerciseSince(addDays(iso(), -13)).map((x) => `${x.date} ${x.what} (${x.qty || ''})`).join('\n') || 'none logged';
  return `MEALS (last 7 days):\n${m}\nEXERCISE (last 14 days):\n${e}`;
}
function moneyBlock() {
  const from = addDays(iso(), -29);
  const cats = DB.spendByCategory(from).map((c) => `${c.category}: ${inr(c.total)} (${c.n}x)`).join('; ') || 'no spending';
  const big = DB.bigSpends(from).map((b) => `${b.date} ${b.category} ${b.note || ''} ${inr(b.amount)}`).join('; ');
  const st = DB.billStatus();
  const bills = st.flagged.map((b) => `${b.name} ${inr(b.amount)} due ${short(b.next_due)}`).join('; ') || 'none';
  return `MONEY: balance ${inr(st.bal)}. Spend by category (30 days): ${cats}. Largest spends: ${big || 'none'}. Flagged bills ahead: ${bills}. Short by ${inr(st.short)}.`;
}
function goalsBlock() {
  const t = DB.openTasks().slice(0, 10).map((x) => x.title).join('; ') || 'none';
  const g = DB.activeGoals().map((x) => `${x.title} (${x.scope}, ${x.progress}%)`).join('; ') || 'none';
  return `OPEN TASKS: ${t}\nGOALS: ${g}`;
}

const SCOPES = {
  meals: [() => [profileBlock(), mealsBlock()], '7-day meals & weight'],
  money: [() => [moneyBlock()], '30-day spending & bills'],
  goals: [() => [goalsBlock()], 'tasks & goals'],
  all: [() => [profileBlock(), mealsBlock(), moneyBlock(), goalsBlock()], 'meals, money, tasks & goals'],
};

export async function askCoach(prompt, scope = 'all', history = []) {
  const key = await getKey();
  if (!key) throw new Error('Add your Gemini API key in Settings first.');
  const model = DB.getSet('model', 'gemini-2.5-flash');
  const [build, label] = SCOPES[scope] || SCOPES.all;
  const system = `You are the user's private personal coach inside an offline-first personal app called Sidekick. You only see compact summaries the user chose to send.
Be direct, candid and practical. No cheerleading, no filler, no emojis, no markdown headings. Plain text, under 180 words unless asked for more.
Judge patterns, not single meals: an occasional burger is fine; repeated late-night junk, skipped meals or no movement is not. Call out bad patterns plainly and give one or two concrete fixes.
${GOAL_HINT[DB.getSet('goal', 'Lose weight')] || ''}
For money, name wasteful categories and what to cut. You are not a doctor; do not diagnose. Use the rupee symbol.
TODAY: ${iso()}`;
  const contents = [
    ...history.slice(-6).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] })),
    { role: 'user', parts: [{ text: `${build().join('\n\n')}\n\nQUESTION: ${prompt}` }] },
  ];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error?.message || `Gemini returned ${res.status}.`);
    const text = j?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    if (!text) throw new Error('Gemini returned an empty answer. Try rephrasing.');
    return { text: text.trim(), note: `Summary sent: ${label}` };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Request timed out. Check your connection.');
    if (String(e.message).includes('Network request failed')) throw new Error('No connection. AI features need internet.');
    throw e;
  } finally { clearTimeout(timer); }
}
