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
  let s = await N.getPermissionsAsync();
  if (!s.granted && s.canAskAgain) s = await N.requestPermissionsAsync();
  return s.granted;
}

const at9 = (dateStr) => { const d = pd(dateStr); d.setHours(9, 0, 0, 0); return d; };
const DATE = N.SchedulableTriggerInputTypes?.DATE ?? 'date';

async function schedule(title, body, when) {
  if (when.getTime() <= Date.now() + 5000) return;
  await N.scheduleNotificationAsync({ content: { title, body }, trigger: { type: DATE, date: when, channelId: 'bills' } });
}

export async function syncAlerts() {
  if (getSet('notif', '1') !== '1') { await N.cancelAllScheduledNotificationsAsync(); return; }
  if (!(await ensurePerm())) return;
  await N.cancelAllScheduledNotificationsAsync();
  const st = billStatus();
  for (const b of st.flagged) {
    await schedule('Bill due tomorrow', `${b.name} · ${inr(b.amount)}`, at9(addDays(b.next_due, -1)));
    await schedule('Bill due today', `${b.name} · ${inr(b.amount)}`, at9(b.next_due));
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
