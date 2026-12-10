import * as N from 'expo-notifications';
import { Platform } from 'react-native';
import { getSet, setSet, billStatus } from './db';
import { iso, addDays, inr, short, pd } from './lib';

N.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function ensurePerm() {
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync('bills', { name: 'Bill reminders', importance: N.AndroidImportance.HIGH });
  }
  await N.setNotificationCategoryAsync('bill_reminder', [
    { identifier: 'snooze', buttonTitle: 'Snooze 1 day', options: { opensAppToForeground: false } },
    { identifier: 'done', buttonTitle: 'Mark paid', options: { opensAppToForeground: false } },
  ]).catch(() => {});
  let s = await N.getPermissionsAsync();
  if (!s.granted && s.canAskAgain) s = await N.requestPermissionsAsync();
  return s.granted;
}

const at9 = (dateStr) => { const d = pd(dateStr); d.setHours(9, 0, 0, 0); return d; };
const DATE = N.SchedulableTriggerInputTypes?.DATE ?? 'date';

async function schedule(title, body, when, extra = {}) {
  if (when.getTime() <= Date.now() + 5000) return;
  await N.scheduleNotificationAsync({ content: { title, body, ...extra }, trigger: { type: DATE, date: when, channelId: 'bills' } });
}

export async function syncAlerts() {
  if (getSet('notif', '1') !== '1') { await N.cancelAllScheduledNotificationsAsync(); return; }
  if (!(await ensurePerm())) return;
  await N.cancelAllScheduledNotificationsAsync();
  const st = billStatus();
  const leads = getSet('lead_days', '1,0').split(',').map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
  for (const b of st.flagged) {
    const extra = { categoryIdentifier: 'bill_reminder', data: { billId: b.id } };
    for (const d of leads) {
      const label = d === 0 ? 'Bill due today' : d === 1 ? 'Bill due tomorrow' : `Bill due in ${d} days`;
      await schedule(label, `${b.name} · ${inr(b.amount)}`, at9(addDays(b.next_due, -d)), extra);
    }
  }
  if (st.short > 0) {
    const body = `Short ${inr(st.short)} for flagged bills due by ${short(st.until)}.`;
    if (getSet('last_alert') !== iso()) {
      setSet('last_alert', iso());
      await N.scheduleNotificationAsync({ content: { title: 'Balance below upcoming bills', body }, trigger: null });
    }
    await schedule('Balance still below upcoming bills', body, at9(addDays(iso(), 1)));
  }
}
