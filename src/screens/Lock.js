import React, { useEffect, useState, useCallback } from 'react';
import { View, Pressable } from 'react-native';
import * as LA from 'expo-local-authentication';
import { C, G, R } from '../theme';
import { T, Icon } from '../ui';
import { getPin, setPin } from '../secure';
import { getSet } from '../db';

export async function tryBiometric() {
  try {
    if (!(await LA.hasHardwareAsync()) || !(await LA.isEnrolledAsync())) return false;
    const r = await LA.authenticateAsync({ promptMessage: 'Unlock Sidekick', cancelLabel: 'Use PIN', disableDeviceFallback: true });
    return r.success;
  } catch { return false; }
}

export function PinPad({ title, subtitle, onComplete, onBio }) {
  const [d, setD] = useState('');
  const [err, setErr] = useState('');
  const press = async (k) => {
    if (k === 'del') { setD((x) => x.slice(0, -1)); return; }
    const n = (d + k).slice(0, 4); setD(n); setErr('');
    if (n.length === 4) {
      const e = await onComplete(n);
      setTimeout(() => { setD(''); setErr(e || ''); }, 120);
    }
  };
  const keys = ['1','2','3','4','5','6','7','8','9','bio','0','del'];
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingHorizontal: G.xl, justifyContent: 'space-between', paddingVertical: 48 }}>
      <View style={{ alignItems: 'center', gap: G.md }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.lowest, alignItems: 'center', justifyContent: 'center' }}><Icon n="lock" s={22} c={C.primary} /></View>
        <T v="headline-lg">{title}</T>
        <T v="body-md" c={C.textVar} style={{ textAlign: 'center' }}>{subtitle}</T>
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 28 }}>
          {[0,1,2,3].map((i) => <View key={i} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i < d.length ? C.primary : C.high }} />)}
        </View>
        <T v="label-md" c={C.error} style={{ height: 16 }}>{err}</T>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.md, justifyContent: 'center' }}>
        {keys.map((k) => {
          if (k === 'bio' && !onBio) return <View key={k} style={{ width: '30%', height: 60 }} />;
          const special = k === 'bio' || k === 'del';
          return (
            <Pressable key={k} onPress={() => (k === 'bio' ? onBio() : press(k))} style={({ pressed }) => ({ width: '30%', height: 60, borderRadius: R.md, backgroundColor: special ? C.cont : C.lowest, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
              {k === 'bio' ? <Icon n="fingerprint" s={26} c={C.secondary} /> : k === 'del' ? <Icon n="backspace" s={22} c={C.textVar} /> : <T v="headline-md">{k}</T>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function Lock({ mode, onDone }) {
  const [first, setFirst] = useState(null);
  const bioOn = mode === 'unlock' && getSet('biometric', '1') === '1';
  const bio = useCallback(async () => { if (await tryBiometric()) onDone(); }, [onDone]);
  useEffect(() => { if (bioOn) bio(); }, []);

  if (mode === 'setup') {
    return first === null
      ? <PinPad key="a" title="Create a PIN" subtitle="Choose a 4-digit PIN to protect your data." onComplete={async (p) => { setFirst(p); }} />
      : <PinPad key="b" title="Confirm PIN" subtitle="Enter the same PIN again." onComplete={async (p) => {
          if (p !== first) { setFirst(null); return 'PINs did not match. Start again.'; }
          await setPin(p); onDone();
        }} />;
  }
  return <PinPad title="Sidekick" subtitle={bioOn ? 'Enter PIN or use biometrics to unlock' : 'Enter PIN to unlock'}
    onBio={bioOn ? bio : undefined}
    onComplete={async (p) => { if (p === (await getPin())) onDone(); else return 'Wrong PIN'; }} />;
}
