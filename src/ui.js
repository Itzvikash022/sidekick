import React from 'react';
import { View, Text, Pressable, TextInput, Modal, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { C, TY, G, R } from './theme';
import { longDay, iso } from './lib';

export const T = ({ v = 'body-md', c = C.text, style, children, ...p }) => (
  <Text {...p} style={[TY[v], { color: c }, style]}>{children}</Text>
);
export const Icon = ({ n, s = 20, c = C.text }) => <MaterialIcons name={n} size={s} color={c} />;
const press = (st) => ({ pressed }) => [st, pressed && { opacity: 0.8 }];

export const Card = ({ children, style, onPress, onLongPress }) => {
  const st = { backgroundColor: C.lowest, borderRadius: R.lg, padding: G.xl, gap: G.lg };
  return onPress || onLongPress
    ? <Pressable onPress={onPress} onLongPress={onLongPress} style={press([st, style])}>{children}</Pressable>
    : <View style={[st, style]}>{children}</View>;
};

export function Btn({ label, icon, onPress, kind = 'primary', small, disabled, style }) {
  const k = {
    primary: [C.primary, C.onPrimary, null], secondary: [C.secondary, '#fff', null],
    outline: [C.lowest, C.text, C.outlineVar], soft: [C.low, C.secondary, null], danger: [C.errorContainer, C.onErrorContainer, null],
  }[kind];
  return (
    <Pressable onPress={onPress} disabled={disabled} style={press([{
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: G.xs, backgroundColor: k[0],
      paddingHorizontal: small ? G.md : G.lg, paddingVertical: small ? 6 : 11, borderRadius: R.md, opacity: disabled ? 0.5 : 1,
      borderWidth: k[2] ? 1 : 0, borderColor: k[2] || 'transparent',
    }, style])}>
      {icon ? <Icon n={icon} s={small ? 16 : 18} c={k[1]} /> : null}
      <T v={small ? 'label-md' : 'label-lg'} c={k[1]}>{label}</T>
    </Pressable>
  );
}
export const IconBtn = ({ icon, onPress, label, bg = C.cont, c = C.text, size = 40 }) => (
  <Pressable accessibilityLabel={label} onPress={onPress} style={press({ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' })}>
    <Icon n={icon} s={20} c={c} />
  </Pressable>
);
export const Chip = ({ label, on, onPress }) => (
  <Pressable onPress={onPress} style={press({ paddingHorizontal: G.md, paddingVertical: 7, borderRadius: R.full, backgroundColor: on ? C.secondaryContainer : C.lowest, borderWidth: 1, borderColor: on ? C.secondaryContainer : C.outlineVar })}>
    <T v="label-md" c={on ? C.onSecondaryContainer : C.text}>{label}</T>
  </Pressable>
);
const TONES = {
  neutral: [C.cont, C.textVar], error: [C.errorContainer, C.onErrorContainer], success: [C.successC, C.onSuccessC],
  warning: [C.warningC, C.onWarningC], info: [C.secondaryContainer, C.onSecondaryContainer],
};
export const Badge = ({ label, tone = 'neutral' }) => (
  <View style={{ backgroundColor: TONES[tone][0], paddingHorizontal: G.sm, paddingVertical: 2, borderRadius: R.full, alignSelf: 'flex-start' }}>
    <T v="label-md" c={TONES[tone][1]}>{label}</T>
  </View>
);
export const Seg = ({ options, value, onChange }) => (
  <View style={{ flexDirection: 'row', backgroundColor: C.cont, borderRadius: R.md, padding: G.xs, gap: G.xs }}>
    {options.map(([k, l]) => (
      <Pressable key={k} onPress={() => onChange(k)} style={{ flex: 1, alignItems: 'center', paddingVertical: G.sm, borderRadius: R.sm, backgroundColor: value === k ? C.lowest : 'transparent' }}>
        <T v="label-lg" c={value === k ? C.text : C.textVar}>{l}</T>
      </Pressable>
    ))}
  </View>
);
export const Field = ({ label, style, multiline, ...p }) => (
  <View style={{ gap: 4 }}>
    {label ? <T v="label-md" c={C.textVar}>{label}</T> : null}
    <TextInput placeholderTextColor={C.outline} multiline={multiline} {...p}
      style={[TY['body-lg'], { color: C.text, backgroundColor: C.low, borderRadius: R.md, paddingHorizontal: G.md, paddingVertical: 10, minHeight: multiline ? 72 : undefined, textAlignVertical: multiline ? 'top' : 'center' }, style]} />
  </View>
);
export const Check = ({ on, onPress }) => (
  <Pressable onPress={onPress} hitSlop={10} style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? C.secondary : C.outline, backgroundColor: on ? C.secondary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
    {on ? <Icon n="check" s={16} c="#fff" /> : null}
  </Pressable>
);
export const Progress = ({ value }) => (
  <View style={{ height: 8, borderRadius: 4, backgroundColor: C.cont, overflow: 'hidden', flex: 1 }}>
    <View style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: 8, backgroundColor: C.secondary }} />
  </View>
);
export const SectionTitle = ({ title, right, onRight }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
    <T v="title-lg">{title}</T>
    {right ? <Pressable onPress={onRight} hitSlop={8}><T v="label-md" c={C.secondary}>{right}</T></Pressable> : null}
  </View>
);
export const Empty = ({ text }) => <T v="body-md" c={C.textVar} style={{ paddingVertical: G.sm }}>{text}</T>;

export function Sheet({ visible, title, onClose, children, footer }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(24,28,30,0.45)' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, maxHeight: '88%' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: G.xl, paddingBottom: G.sm }}>
            <T v="headline-md">{title}</T>
            <IconBtn icon="close" label="Close" onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: G.xl, paddingTop: G.sm, gap: G.md }}>{children}</ScrollView>
          {footer ? <View style={{ padding: G.xl, paddingTop: G.sm, flexDirection: 'row', gap: G.sm }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const Header = ({ onLock, onSettings, onSearch, onCalendar }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: G.xl, paddingTop: G.md, paddingBottom: G.md }}>
    <View>
      <T v="label-md" c={C.textVar}>{longDay(iso())} · Offline</T>
      <T v="headline-md">Sidekick</T>
    </View>
    <View style={{ flexDirection: 'row', gap: G.xs }}>
      {onSearch ? <IconBtn icon="search" label="Search" onPress={onSearch} /> : null}
      {onCalendar ? <IconBtn icon="calendar-today" label="Calendar" onPress={onCalendar} /> : null}
      <IconBtn icon="lock" label="Lock app" onPress={onLock} />
      <IconBtn icon="settings" label="Open settings" onPress={onSettings} />
    </View>
  </View>
);
export const Page = ({ children }) => (
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 40, gap: G.lg }}>{children}</ScrollView>
);
