import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, FlatList, Pressable, Alert, Dimensions, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import * as DB from '../db';
import { DELETE_BATCH_SIZE, fmtBytes } from '../clean';
import { C, G, R } from '../theme';
import { T, Icon, IconBtn, Btn, Sheet, Badge, Empty } from '../ui';

const COLS = 3;
const GAP = 8;
const TILE_W = Math.floor((Dimensions.get('window').width - G.xl * 2 - GAP * (COLS - 1)) / COLS);

export default function CleanQueue({ onBack, onDeleted }) {
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const reload = useCallback(() => {
    const list = DB.cleanQueueList();
    setRows(list);
    setSelected(new Set(list.map((r) => r.asset_id)));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const toggleItem = useCallback((id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const unmarkItem = useCallback((id) => {
    DB.cleanQueueRemove([id]);
    DB.cleanDelReviewed(id);
    reload();
  }, [reload]);

  const selectAll = () => setSelected(new Set(rows.map((r) => r.asset_id)));
  const selectNone = () => setSelected(new Set());

  const chosen = useMemo(() => rows.filter((r) => selected.has(r.asset_id)), [rows, selected]);
  const chosenSize = useMemo(() => chosen.reduce((a, r) => a + (Number(r.size) || 0), 0), [chosen]);
  const totalSize = useMemo(() => rows.reduce((a, r) => a + (Number(r.size) || 0), 0), [rows]);

  const handleConfirmDelete = async () => {
    if (!chosen.length || deleting) return;
    setDeleting(true);
    setConfirmOpen(false);
    try {
      const ids = chosen.map((r) => String(r.asset_id));
      let deletedOk = false;
      try {
        // Call deleteAssetsAsync once when within a reasonable batch so Android 11+ shows one system dialog
        if (ids.length <= 200) {
          deletedOk = await MediaLibrary.deleteAssetsAsync(ids);
        } else {
          // For very large queues, batch in chunks
          let anyOk = false;
          for (let i = 0; i < ids.length; i += DELETE_BATCH_SIZE) {
            const chunk = ids.slice(i, i + DELETE_BATCH_SIZE);
            const ok = await MediaLibrary.deleteAssetsAsync(chunk);
            if (!ok) {
              deletedOk = anyOk;
              break;
            }
            anyOk = true;
            deletedOk = true;
          }
        }
      } catch {
        deletedOk = false;
      }

      if (!deletedOk) {
        Alert.alert(
          'Deletion cancelled',
          'Nothing was deleted. Your review queue is still saved.'
        );
        setDeleting(false);
        return;
      }

      DB.cleanQueueRemove(ids);
      DB.cleanAddFreedBytes(chosenSize);
      reload();
      if (onDeleted) onDeleted(chosen.length, chosenSize);
      Alert.alert(
        'Space freed',
        `Deleted ${chosen.length} item${chosen.length === 1 ? '' : 's'} (${fmtBytes(chosenSize)}).`
      );
    } catch (e) {
      Alert.alert('Could not delete items', e?.message || 'Please try again. Your queue was kept.');
    } finally {
      setDeleting(false);
    }
  };

  const renderItem = ({ item }) => {
    const isSel = selected.has(item.asset_id);
    return (
      <Pressable
        onPress={() => toggleItem(item.asset_id)}
        onLongPress={() =>
          Alert.alert(
            item.name || 'Queued item',
            `${fmtBytes(item.size)} · Remove from review queue?`,
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Unmark', onPress: () => unmarkItem(item.asset_id) },
            ]
          )
        }
        style={[styles.tile, isSel && styles.tileSel]}
      >
        {item.media_type === 'audio' ? (
          <View style={styles.audioTile}>
            <Icon n="audiotrack" s={28} c={C.secondary} />
            <T v="label-sm" numberOfLines={1} style={{ paddingHorizontal: 4 }}>
              {item.name || 'Audio'}
            </T>
          </View>
        ) : (
          <Image
            source={{ uri: item.uri }}
            style={styles.tileImg}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        )}
        {item.media_type === 'video' ? (
          <View style={styles.videoTag}>
            <Icon n="videocam" s={12} c="#fff" />
          </View>
        ) : null}
        <View style={[styles.checkCircle, isSel && styles.checkCircleOn]}>
          {isSel ? <Icon n="check" s={14} c="#fff" /> : null}
        </View>
        <View style={styles.sizeTag}>
          <T v="label-sm" c="#fff" style={{ fontSize: 10 }}>
            {item.size > 0 ? fmtBytes(item.size) : '—'}
          </T>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.header}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
        <View style={{ flex: 1 }}>
          <T v="title-md">Review queue</T>
          <T v="label-sm" c={C.textVar}>
            {rows.length} item{rows.length === 1 ? '' : 's'} · {fmtBytes(totalSize)} total
          </T>
        </View>
      </View>

      {rows.length > 0 ? (
        <View style={styles.toolbar}>
          <Badge label={`${chosen.length} selected`} tone={chosen.length ? 'error' : 'neutral'} />
          <View style={{ flexDirection: 'row', gap: G.sm }}>
            <Pressable onPress={selectAll} hitSlop={8}>
              <T v="label-md" c={C.secondary}>Select all</T>
            </Pressable>
            <Pressable onPress={selectNone} hitSlop={8}>
              <T v="label-md" c={C.textVar}>Select none</T>
            </Pressable>
          </View>
        </View>
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={(item) => String(item.asset_id)}
        numColumns={COLS}
        columnWrapperStyle={rows.length ? { gap: GAP } : undefined}
        contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 110, gap: GAP }}
        renderItem={renderItem}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Icon n="check-circle-outline" s={48} c={C.outline} />
            <T v="title-md">Review queue is empty</T>
            <Empty text="Swipe left on photos, videos, or audio to queue items here before deleting." />
          </View>
        }
      />

      {rows.length > 0 ? (
        <View style={styles.footer}>
          <Btn
            kind="primary"
            icon="delete-forever"
            disabled={!chosen.length || deleting}
            label={
              deleting
                ? 'Waiting for Android confirmation...'
                : `Delete ${chosen.length} item${chosen.length === 1 ? '' : 's'} (${fmtBytes(chosenSize)})`
            }
            onPress={() => setConfirmOpen(true)}
          />
        </View>
      ) : null}

      <Sheet
        visible={confirmOpen}
        title="Delete permanently?"
        onClose={() => setConfirmOpen(false)}
        footer={[
          <Btn key="c" kind="outline" label="Cancel" style={{ flex: 1 }} onPress={() => setConfirmOpen(false)} />,
          <Btn
            key="d"
            kind="primary"
            icon="delete-forever"
            label={`Delete ${chosen.length}`}
            style={{ flex: 1 }}
            onPress={handleConfirmDelete}
          />,
        ]}
      >
        <T v="body-lg">
          You are about to delete <T v="label-lg">{chosen.length} item{chosen.length === 1 ? '' : 's'}</T> totaling{' '}
          <T v="label-lg">{fmtBytes(chosenSize)}</T>.
        </T>
        <T v="body-md" c={C.textVar}>
          Android deletes media permanently once you confirm in the system dialog. There is no undo after confirmation. Undo applies only while items are still in this queue.
        </T>
        <T v="label-md" c={C.textVar}>
          If you tap Cancel in the Android dialog, nothing is deleted and your queue stays intact.
        </T>
      </Sheet>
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
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: G.xl,
    paddingBottom: G.sm,
  },
  tile: {
    width: TILE_W,
    height: TILE_W,
    borderRadius: R.md,
    overflow: 'hidden',
    backgroundColor: C.high,
    position: 'relative',
  },
  tileSel: {
    borderWidth: 2,
    borderColor: C.primary,
  },
  tileImg: {
    width: '100%',
    height: '100%',
  },
  audioTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.lowest,
    gap: 4,
  },
  videoTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(24,28,30,0.72)',
    borderRadius: R.full,
    padding: 3,
  },
  checkCircle: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: 'rgba(24,28,30,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleOn: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  sizeTag: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    backgroundColor: 'rgba(24,28,30,0.68)',
    borderRadius: R.sm,
    paddingHorizontal: 5,
    paddingVertical: 1,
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
