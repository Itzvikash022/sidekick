import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Pressable, AppState, BackHandler, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans';
import { SpaceMono_400Regular } from '@expo-google-fonts/space-mono';
import * as ScreenCapture from 'expo-screen-capture';
import * as N from 'expo-notifications';
import * as DB from './src/db';
import { getPin } from './src/secure';
import { syncAlerts } from './src/notify';
import { runAutoBackup } from './src/backup';
import { AppCtx } from './src/ctx';
import { C } from './src/theme';
import { T, Icon, Header } from './src/ui';
import Lock from './src/screens/Lock';
import Today from './src/screens/Today';
import Money from './src/screens/Money';
import Goals from './src/screens/Goals';
import Health from './src/screens/Health';
import Vault from './src/screens/Vault';
import Coach from './src/screens/Coach';
import Settings from './src/screens/Settings';
import Search from './src/screens/Search';
import Calendar from './src/screens/Calendar';

const TABS = [
  ['today', 'Today', 'today', Today],
  ['money', 'Money', 'account-balance-wallet', Money],
  ['goals', 'Goals', 'flag', Goals],
  ['health', 'Health', 'favorite', Health],
  ['vault', 'Vault', 'folder', Vault],
];

export default function App() {
  const [fontsOk] = useFonts({ SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold, InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, SpaceMono_400Regular });
  const [ready, setReady] = useState(false);
  const [hasPin, setHasPin] = useState(null);
  const [locked, setLocked] = useState(true);
  const [ver, setVer] = useState(0);
  const [tab, setTab] = useState('today');
  const [overlay, setOverlay] = useState(null);
  const timer = useRef(null);
  const bgAt = useRef(0);

  useEffect(() => { DB.init(); getPin().then((p) => { setHasPin(!!p); setReady(true); }); }, []);
  useEffect(() => {
    if (ready && !locked) {
      syncAlerts().catch(() => {});
      runAutoBackup().catch(() => {});
    }
  }, [ready, locked]);

  useEffect(() => {
    if (!ready) return;
    if (DB.getSet('block_screenshots', '1') === '1') ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    else ScreenCapture.allowScreenCaptureAsync().catch(() => {});
  }, [ready, ver]);

  useEffect(() => {
    const sub = N.addNotificationResponseReceivedListener((res) => {
      const action = res.actionIdentifier;
      const billId = res.notification?.request?.content?.data?.billId;
      if (!billId) return;
      if (action === 'snooze') {
        DB.snoozeBill(billId, 1);
        bump();
      } else if (action === 'done') {
        const b = DB.billById(billId);
        if (b) { DB.markPaid(b, null); bump(); }
      }
    });
    return () => sub.remove();
  }, [bump]);

  const bump = useCallback(() => {
    setVer((v) => v + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => syncAlerts().catch(() => {}), 800);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') bgAt.current = Date.now();
      else if (s === 'active' && bgAt.current) {
        const mins = parseInt(DB.getSet('lock_timeout', '1'), 10);
        if (Date.now() - bgAt.current >= mins * 60000) setLocked(true);
        bgAt.current = 0;
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlay) { setOverlay(null); return true; }
      if (tab !== 'today') { setTab('today'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [overlay, tab]);

  if (!fontsOk || !ready) return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.primary} /></View>;

  const ctx = { ver, bump, go: (t) => { setOverlay(null); setTab(t); }, open: setOverlay, lock: () => setLocked(true) };
  const Screen = TABS.find((t) => t[0] === tab)[3];

  return (
    <SafeAreaProvider>
      <AppCtx.Provider value={ctx}>
        <StatusBar style="dark" />
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
          {hasPin === false || locked ? (
            <Lock key={hasPin ? 'unlock' : 'setup'} mode={hasPin ? 'unlock' : 'setup'} onDone={() => { setHasPin(true); setLocked(false); }} />
          ) : overlay === 'coach' ? <Coach onBack={() => setOverlay(null)} />
            : overlay === 'settings' || overlay === 'settings-key' ? <Settings onBack={() => setOverlay(null)} openKey={overlay === 'settings-key'} />
            : overlay === 'search' ? <Search onBack={() => setOverlay(null)} />
            : overlay === 'calendar' ? <Calendar onBack={() => setOverlay(null)} />
            : (
              <>
                <Header
                  onLock={() => setLocked(true)}
                  onSettings={() => setOverlay('settings')}
                  onSearch={() => setOverlay('search')}
                  onCalendar={() => setOverlay('calendar')}
                />
                <View style={{ flex: 1 }}><Screen /></View>
                <View style={{ flexDirection: 'row', backgroundColor: C.lowest, borderTopWidth: 1, borderTopColor: C.cont }}>
                  {TABS.map(([k, l, ic]) => (
                    <Pressable key={k} onPress={() => setTab(k)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, gap: 2 }}>
                      <Icon n={ic} s={22} c={tab === k ? C.primary : C.textVar} />
                      <T v="label-md" c={tab === k ? C.primary : C.textVar}>{l}</T>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
        </SafeAreaView>
      </AppCtx.Provider>
    </SafeAreaProvider>
  );
}
