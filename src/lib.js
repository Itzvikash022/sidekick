const p2 = (n) => String(n).padStart(2, '0');
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

export const iso = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const hhmm = (d = new Date()) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const pd = (s) => new Date(s + 'T00:00:00');
export const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
export const addMonths = (s, n) => {
  const d = pd(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last)); return iso(d);
};
export const short = (s) => { const d = pd(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const longDay = (s) => { const d = pd(s); return `${DAY[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`; };
export const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(pd(s)) === s;
export const validTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const weekRange = () => { const dow = (pd(iso()).getDay() + 6) % 7; const a = addDays(iso(), -dow); return [a, addDays(a, 6)]; };
export const monthRange = () => { const n = new Date(); return [iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(new Date(n.getFullYear(), n.getMonth() + 1, 0))]; };
export const num = (s) => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return isNaN(v) ? 0 : v; };

export function inr(n) {
  const v = Math.abs(n || 0);
  const [i, d] = (v % 1 ? v.toFixed(2) : String(Math.round(v))).split('.');
  let r = i.slice(-3); const rest = i.slice(0, -3);
  if (rest) r = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + r;
  return '₹' + r + (d ? '.' + d : '');
}
export const signed = (n) => (n < 0 ? '-' : '+') + inr(n);
