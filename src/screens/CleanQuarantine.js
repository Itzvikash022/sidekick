import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, FlatList, Alert, StyleSheet } from 'react-native';
import * as DB from '../db';
import * as Storage from '../../modules/sidekick-storage';
import { fmtBytes, fmtDate, daysUntil } from '../clean';
import { C, G, R } from '../theme';
import { T, Icon, IconBtn, Card, Btn, Badge, Empty } from '../ui';

export default function CleanQuarantine({ onBack, onChanged }) {
  const [rows, setRows] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [emptying, setEmptying] = useState(false);

  const reload = useCallback(() => {
    setRows(DB.cleanQuarantineList());
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const totalSize = useMemo(() => rows.reduce((a, r) => a + (Number(r.size) || 0), 0), [rows]);

  const handleRestore = async (item) => {
    setBusyId(item.id);
    try {
      const res = await Storage.restoreFromQuarantine(item.quarantine_path, item.original_path);
      if (res?.restored) {
        DB.cleanQuarantineRemove([item.id]);
        reload();
        if (onChanged) onChanged();
        Alert.alert('Restored', `Moved back to:\n${res.restoredPath || item.original_path}`);
      } else {
        Alert.alert('Could not restore', res?.error || 'Restore failed.');
      }
    } catch (e) {
      Alert.alert('Could not restore', e?.message || 'Restore failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteOne = (item) => {
    Alert.alert(
      'Delete permanently?',
      `This removes "${item.original_path.split('/').pop()}" (${fmtBytes(item.size)}) immediately. There is no undo.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: async () => {
            setBusyId(item.id);
            try {
              const res = await Storage.deletePathsPermanently([item.quarantine_path]);
              DB.cleanQuarantineRemove([item.id]);
              const freed = res?.freedBytes || item.size || 0;
              DB.cleanAddFreedBytes(freed);
              reload();
              if (onChanged) onChanged();
              Alert.alert('Space freed', `Deleted permanently (${fmtBytes(freed)}).`);
            } catch (e) {
              Alert.alert('Delete failed', e?.message || 'Could not delete file.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const handleEmptyAll = () => {
    if (!rows.length) return;
    Alert.alert(
      'Empty quarantine?',
      `Permanently delete ${rows.length} item${rows.length === 1 ? '' : 's'} (${fmtBytes(totalSize)})? There is no undo.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Empty quarantine',
          style: 'destructive',
          onPress: async () => {
            setEmptying(true);
            try {
              const paths = rows.map((r) => r.quarantine_path).filter(Boolean);
              const res = await Storage.deletePathsPermanently(paths);
              DB.cleanQuarantineRemove(rows.map((r) => r.id));
              const freed = res?.freedBytes || totalSize;
              DB.cleanAddFreedBytes(freed);
              reload();
              if (onChanged) onChanged();
              Alert.alert('Quarantine emptied', `Freed ${fmtBytes(freed)}.`);
            } catch (e) {
              Alert.alert('Could not empty quarantine', e?.message || 'Please try again.');
            } finally {
              setEmptying(false);
            }
          },
        },
      ]
    );
  };

  const renderItem = ({ item }) => {
    const name = (item.original_path || '').split('/').pop() || 'Item';
    const days = daysUntil(item.expires_at);
    const busy = busyId === item.id;
    return (
      <Card style={{ gap: G.sm, padding: G.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}>
          <Icon n="folder-delete" s={22} c={C.warning} />
          <View style={{ flex: 1 }}>
            <T v="label-lg" numberOfLines={1}>{name}</T>
            <T v="label-sm" c={C.textVar} numberOfLines={2}>{item.original_path}</T>
          </View>
          <Badge label={fmtBytes(item.size)} tone="neutral" />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T v="label-sm" c={C.textVar}>
            Moved {fmtDate(item.moved_at)} · expires in {days}d
          </T>
        </View>
        <View style={{ flexDirection: 'row', gap: G.sm, marginTop: 2 }}>
          <Btn
            small
            kind="outline"
            icon="restore"
            label="Restore"
            disabled={busy || emptying}
            style={{ flex: 1 }}
            onPress={() => handleRestore(item)}
          />
          <Btn
            small
            kind="danger"
            icon="delete-forever"
            label="Delete now"
            disabled={busy || emptying}
            style={{ flex: 1 }}
            onPress={() => handleDeleteOne(item)}
          />
        </View>
      </Card>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.header}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
        <View style={{ flex: 1 }}>
          <T v="title-md">Quarantine</T>
          <T v="label-sm" c={C.textVar}>
            {rows.length} item{rows.length === 1 ? '' : 's'} · {fmtBytes(totalSize)} · 30-day hold
          </T>
        </View>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 110, gap: G.md }}
        renderItem={renderItem}
        ListHeaderComponent={
          rows.length > 0 ? (
            <View style={{ backgroundColor: C.warningC, padding: G.md, borderRadius: R.md, marginBottom: G.xs }}>
              <T v="label-md" c={C.onWarningC}>
                Quarantined items stay on the same storage volume until restored or expired (30 days), then auto-purge on app start.
              </T>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Icon n="restore-from-trash" s={48} c={C.outline} />
            <T v="title-md">Quarantine is empty</T>
            <Empty text="Files removed from Clutter finder wait here for 30 days so you can restore them anytime." />
          </View>
        }
      />

      {rows.length > 0 ? (
        <View style={styles.footer}>
          <Btn
            kind="primary"
            icon="delete-sweep"
            disabled={emptying}
            label={emptying ? 'Deleting...' : `Empty quarantine (${fmtBytes(totalSize)})`}
            onPress={handleEmptyAll}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: G.md,
    paddingHorizontal: G.xl,
    paddingVertical: G.sm,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 64,
    gap: G.sm,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: G.xl,
    paddingTop: G.md,
    backgroundColor: C.bg,
    borderTopWidth: 1,
    borderTopColor: C.cont,
  },
});
