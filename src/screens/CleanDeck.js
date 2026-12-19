import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Pressable,
  ActivityIndicator,
  AccessibilityInfo,
  Dimensions,
  StyleSheet,
} from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import * as DB from '../db';
import {
  PAGE_SIZE,
  fetchMediaPage,
  loadAlbumsForCategory,
  getAssetDetailsSafe,
  fmtBytes,
  fmtDate,
} from '../clean';
import { C, G, R } from '../theme';
import { T, Icon, IconBtn, Btn, Badge } from '../ui';

const { width: SCREEN_W } = Dimensions.get('window');
const SWIPE_THRESHOLD = SCREEN_W * 0.28;

function VideoCard({ uri, active }) {
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });

  useEffect(() => {
    if (!active && player) {
      try {
        player.pause();
        setPlaying(false);
      } catch {}
    }
  }, [active, player]);

  const toggle = () => {
    if (!player) return;
    try {
      if (playing) {
        player.pause();
        setPlaying(false);
      } else {
        player.play();
        setPlaying(true);
      }
    } catch {}
  };

  return (
    <Pressable onPress={toggle} style={styles.mediaFill}>
      <VideoView
        player={player}
        style={styles.mediaFill}
        nativeControls={false}
        contentFit="contain"
      />
      {!playing ? (
        <View style={styles.playOverlay}>
          <View style={styles.playCircle}>
            <Icon n="play-arrow" s={36} c="#fff" />
          </View>
          <View style={styles.mutedBadge}>
            <Icon n="volume-off" s={14} c="#fff" />
            <T v="label-md" c="#fff">Tap to play muted</T>
          </View>
        </View>
      ) : (
        <View style={styles.playingHint}>
          <Icon n="volume-off" s={14} c="#fff" />
          <T v="label-md" c="#fff">Muted · tap to pause</T>
        </View>
      )}
    </Pressable>
  );
}

function AudioCard({ asset, meta }) {
  return (
    <View style={styles.audioBox}>
      <View style={styles.audioIconWrap}>
        <Icon n="audiotrack" s={56} c={C.secondary} />
      </View>
      <T v="title-lg" style={{ textAlign: 'center', paddingHorizontal: G.xl }} numberOfLines={2}>
        {asset.filename || 'Audio file'}
      </T>
      <T v="body-md" c={C.textVar}>
        {meta.size > 0 ? fmtBytes(meta.size) : 'Audio'}
        {asset.duration ? ` · ${Math.round(asset.duration)}s` : ''}
      </T>
    </View>
  );
}

export default function CleanDeck({ category, options, onBack, onOpenQueue }) {
  const [items, setItems] = useState([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [metaMap, setMetaMap] = useState({});
  const [history, setHistory] = useState([]);
  const [queueCount, setQueueCount] = useState(() => DB.cleanQueueCount().count);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const cursorRef = useRef(null);
  const albumIdsRef = useRef([]);
  const albumIndexRef = useRef(0);
  const reviewedRef = useRef({});
  const busyRef = useRef(false);

  const tx = useSharedValue(0);
  const ty = useSharedValue(0);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => setReduceMotion(!!v)).catch(() => {});
  }, []);

  const loadMeta = useCallback(async (asset) => {
    if (!asset?.id || metaMap[asset.id]) return;
    const info = await getAssetDetailsSafe(asset);
    setMetaMap((prev) => (prev[asset.id] ? prev : { ...prev, [asset.id]: info }));
  }, [metaMap]);

  const shuffleInPlace = (arr) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      reviewedRef.current = DB.cleanReviewedMap();
      const albums = await loadAlbumsForCategory(category);
      albumIdsRef.current = albums.map((a) => a.id);
      albumIndexRef.current = 0;
      cursorRef.current = null;

      let collected = [];
      let total = 0;
      let more = true;
      let guard = 0;

      while (collected.length < 24 && more && guard < 8) {
        guard++;
        const page = await fetchMediaPage({
          category,
          sort: options.sort,
          dateFrom: options.dateFrom,
          dateTo: options.dateTo,
          onlyUnreviewed: options.onlyUnreviewed,
          cursor: cursorRef.current,
          albumIds: albumIdsRef.current,
          albumIndex: albumIndexRef.current,
          reviewedMap: reviewedRef.current,
          pageSize: PAGE_SIZE,
        });
        cursorRef.current = page.cursor;
        albumIndexRef.current = page.albumIndex;
        more = page.hasNextPage;
        total = Math.max(total, page.totalCount || 0);
        collected = collected.concat(page.assets);
      }

      if (options.sort === 'random') {
        collected = shuffleInPlace(collected);
      } else if (options.sort === 'largest') {
        const enriched = await Promise.all(
          collected.slice(0, 60).map(async (a) => {
            const info = await getAssetDetailsSafe(a);
            return { asset: a, info };
          })
        );
        enriched.sort((a, b) => (b.info.size || 0) - (a.info.size || 0));
        const nextMeta = {};
        enriched.forEach((e) => { nextMeta[e.asset.id] = e.info; });
        setMetaMap((prev) => ({ ...prev, ...nextMeta }));
        collected = enriched.map((e) => e.asset);
      }

      setItems(collected);
      setTotalCount(Math.max(total, collected.length));
      setHasNextPage(more);
      setIndex(0);
    } catch (e) {
      setErrorMsg(e?.message || 'Could not load media.');
    } finally {
      setLoading(false);
    }
  }, [category, options]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasNextPage) return;
    setLoadingMore(true);
    try {
      const page = await fetchMediaPage({
        category,
        sort: options.sort,
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        onlyUnreviewed: options.onlyUnreviewed,
        cursor: cursorRef.current,
        albumIds: albumIdsRef.current,
        albumIndex: albumIndexRef.current,
        reviewedMap: reviewedRef.current,
        pageSize: PAGE_SIZE,
      });
      cursorRef.current = page.cursor;
      albumIndexRef.current = page.albumIndex;
      setHasNextPage(page.hasNextPage);
      if (page.assets.length) {
        const nextList = options.sort === 'random' ? shuffleInPlace(page.assets) : page.assets;
        setItems((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return prev.concat(nextList.filter((x) => !seen.has(x.id)));
        });
      }
    } catch {}
    setLoadingMore(false);
  }, [category, options, hasNextPage, loadingMore]);

  const current = items[index] || null;
  const nextCard = items[index + 1] || null;

  useEffect(() => {
    if (current) loadMeta(current);
    if (nextCard) {
      loadMeta(nextCard);
      if (nextCard.mediaType === 'photo' && nextCard.uri) {
        Image.prefetch(nextCard.uri).catch(() => {});
      }
    }
    if (hasNextPage && items.length - index < 12) {
      loadMore();
    }
  }, [index, current, nextCard, hasNextPage, items.length, loadMeta, loadMore]);

  const commitDecision = useCallback((decision) => {
    const asset = items[index];
    if (!asset) {
      busyRef.current = false;
      tx.value = 0;
      ty.value = 0;
      return;
    }
    const meta = metaMap[asset.id] || { size: 0, localUri: asset.uri, folder: 'Media' };
    try {
      DB.cleanSetReviewed(asset.id, decision);
      reviewedRef.current[String(asset.id)] = decision;
      if (decision === 'delete') {
        DB.cleanQueueAdd({
          asset_id: asset.id,
          uri: meta.localUri || asset.uri,
          name: asset.filename || 'Media item',
          size: meta.size || 0,
          media_type: asset.mediaType || 'photo',
        });
      }
      setQueueCount(DB.cleanQueueCount().count);
      setHistory((prev) => [...prev, { index, asset, decision }]);
    } catch {}

    tx.value = 0;
    ty.value = 0;
    setIndex((i) => i + 1);
    busyRef.current = false;
  }, [items, index, metaMap, tx, ty]);

  const triggerAction = useCallback((decision) => {
    if (busyRef.current || !items[index]) return;
    busyRef.current = true;
    const targetX = decision === 'keep' ? SCREEN_W * 1.25 : -SCREEN_W * 1.25;
    if (reduceMotion) {
      commitDecision(decision);
    } else {
      tx.value = withTiming(targetX, { duration: 190 }, (finished) => {
        if (finished) runOnJS(commitDecision)(decision);
      });
    }
  }, [items, index, reduceMotion, commitDecision, tx]);

  const handleUndo = useCallback(() => {
    if (!history.length || busyRef.current) return;
    const last = history[history.length - 1];
    try {
      DB.cleanDelReviewed(last.asset.id);
      delete reviewedRef.current[String(last.asset.id)];
      if (last.decision === 'delete') {
        DB.cleanQueueRemove([last.asset.id]);
      }
      setQueueCount(DB.cleanQueueCount().count);
    } catch {}
    setHistory((prev) => prev.slice(0, -1));
    tx.value = 0;
    ty.value = 0;
    setIndex(last.index);
  }, [history, tx, ty]);

  const panGesture = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .onUpdate((e) => {
      if (busyRef.current) return;
      tx.value = e.translationX;
      ty.value = e.translationY * 0.15;
    })
    .onEnd((e) => {
      if (busyRef.current) return;
      if (e.translationX > SWIPE_THRESHOLD || e.velocityX > 850) {
        busyRef.current = true;
        if (reduceMotion) {
          runOnJS(commitDecision)('keep');
        } else {
          tx.value = withTiming(SCREEN_W * 1.25, { duration: 180 }, (finished) => {
            if (finished) runOnJS(commitDecision)('keep');
          });
        }
      } else if (e.translationX < -SWIPE_THRESHOLD || e.velocityX < -850) {
        busyRef.current = true;
        if (reduceMotion) {
          runOnJS(commitDecision)('delete');
        } else {
          tx.value = withTiming(-SCREEN_W * 1.25, { duration: 180 }, (finished) => {
            if (finished) runOnJS(commitDecision)('delete');
          });
        }
      } else {
        tx.value = reduceMotion ? 0 : withSpring(0, { damping: 18, stiffness: 220 });
        ty.value = reduceMotion ? 0 : withSpring(0, { damping: 18, stiffness: 220 });
      }
    });

  const cardStyle = useAnimatedStyle(() => {
    const rotate = reduceMotion ? 0 : interpolate(tx.value, [-SCREEN_W, 0, SCREEN_W], [-10, 0, 10], Extrapolation.CLAMP);
    return {
      transform: [
        { translateX: tx.value },
        { translateY: ty.value },
        { rotate: `${rotate}deg` },
      ],
    };
  });

  const keepStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [20, SWIPE_THRESHOLD], [0, 1], Extrapolation.CLAMP),
  }));

  const deleteStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [-SWIPE_THRESHOLD, -20], [1, 0], Extrapolation.CLAMP),
  }));

  const currentMeta = current ? metaMap[current.id] || { size: 0, folder: 'Media' } : null;
  const shownTotal = Math.max(totalCount, items.length);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.topBar}>
        <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
        <View style={{ flex: 1 }}>
          <T v="title-md" numberOfLines={1}>{category.label}</T>
          <T v="label-sm" c={C.textVar}>
            {loading ? 'Loading...' : current ? `${Math.min(index + 1, shownTotal)} of ${shownTotal}` : 'Done'}
          </T>
        </View>
        {queueCount > 0 ? (
          <Btn
            small
            kind="danger"
            icon="delete-outline"
            label={`Review ${queueCount}`}
            onPress={onOpenQueue}
          />
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
          <T v="body-md" c={C.textVar}>Loading media items...</T>
        </View>
      ) : errorMsg ? (
        <View style={styles.center}>
          <Icon n="error-outline" s={40} c={C.error} />
          <T v="title-md">{errorMsg}</T>
          <Btn label="Try again" onPress={loadInitial} />
        </View>
      ) : !current ? (
        <View style={styles.center}>
          <Icon n="check-circle-outline" s={56} c={C.success} />
          <T v="headline-md">All caught up</T>
          <T v="body-md" c={C.textVar} style={{ textAlign: 'center', paddingHorizontal: G.xl }}>
            {items.length === 0
              ? 'No items matched your filters. Try turning off "Only unreviewed items" or widening the date range.'
              : 'You reviewed every loaded item in this session.'}
          </T>
          <View style={{ flexDirection: 'row', gap: G.sm, marginTop: G.sm }}>
            <Btn kind="outline" label="Back to Clean" onPress={onBack} />
            {queueCount > 0 ? (
              <Btn kind="primary" icon="delete-outline" label={`Review ${queueCount} items`} onPress={onOpenQueue} />
            ) : null}
          </View>
        </View>
      ) : (
        <>
          <View style={styles.deckWrap}>
            {nextCard ? (
              <View style={[styles.card, styles.nextCard]}>
                {nextCard.mediaType === 'photo' ? (
                  <Image source={{ uri: nextCard.uri }} style={styles.mediaFill} contentFit="contain" />
                ) : (
                  <View style={styles.nextPlaceholder}>
                    <Icon n={nextCard.mediaType === 'video' ? 'videocam' : 'audiotrack'} s={40} c={C.outline} />
                  </View>
                )}
              </View>
            ) : null}

            <GestureDetector gesture={panGesture}>
              <Animated.View style={[styles.card, cardStyle]}>
                {current.mediaType === 'video' ? (
                  <VideoCard uri={currentMeta?.localUri || current.uri} active />
                ) : current.mediaType === 'audio' ? (
                  <AudioCard asset={current} meta={currentMeta} />
                ) : (
                  <Image
                    source={{ uri: current.uri }}
                    style={styles.mediaFill}
                    contentFit="contain"
                    transition={reduceMotion ? 0 : 120}
                  />
                )}

                <Animated.View style={[styles.stamp, styles.stampKeep, keepStampStyle]}>
                  <T v="title-lg" c={C.success}>KEEP</T>
                </Animated.View>
                <Animated.View style={[styles.stamp, styles.stampDelete, deleteStampStyle]}>
                  <T v="title-lg" c={C.primary}>DELETE</T>
                </Animated.View>

                <View style={styles.metaBar}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="label-lg" c="#fff" numberOfLines={1}>
                      {current.filename || 'Media file'}
                    </T>
                    <T v="label-sm" c="rgba(255,255,255,0.85)" numberOfLines={1}>
                      {currentMeta?.size > 0 ? fmtBytes(currentMeta.size) : 'Size pending'}
                      {current.creationTime ? ` · ${fmtDate(current.creationTime)}` : ''}
                      {currentMeta?.folder ? ` · ${currentMeta.folder}` : ''}
                    </T>
                  </View>
                  <Badge
                    label={current.mediaType === 'video' ? 'Video' : current.mediaType === 'audio' ? 'Audio' : 'Photo'}
                    tone="neutral"
                  />
                </View>
              </Animated.View>
            </GestureDetector>
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityLabel="Mark for delete"
              onPress={() => triggerAction('delete')}
              style={({ pressed }) => [styles.actionBtn, styles.delBtn, pressed && { opacity: 0.8 }]}
            >
              <Icon n="delete-outline" s={24} c={C.onErrorContainer} />
              <T v="label-md" c={C.onErrorContainer}>Delete</T>
            </Pressable>

            <Pressable
              accessibilityLabel="Undo last decision"
              onPress={handleUndo}
              disabled={!history.length}
              style={({ pressed }) => [
                styles.undoBtn,
                { opacity: history.length ? (pressed ? 0.75 : 1) : 0.4 },
              ]}
            >
              <Icon n="undo" s={22} c={C.text} />
              <T v="label-sm" c={C.textVar}>Undo</T>
            </Pressable>

            <Pressable
              accessibilityLabel="Keep item"
              onPress={() => triggerAction('keep')}
              style={({ pressed }) => [styles.actionBtn, styles.keepBtn, pressed && { opacity: 0.8 }]}
            >
              <Icon n="check" s={24} c={C.onSuccessC} />
              <T v="label-md" c={C.onSuccessC}>Keep</T>
            </Pressable>
          </View>

          <View style={{ alignItems: 'center', paddingBottom: G.md }}>
            <T v="label-sm" c={C.textVar}>Swipe left to delete · Swipe right to keep</T>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: G.md,
    paddingHorizontal: G.xl,
    paddingVertical: G.sm,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: G.md,
    padding: G.xl,
  },
  deckWrap: {
    flex: 1,
    marginHorizontal: G.xl,
    marginVertical: G.sm,
    position: 'relative',
  },
  card: {
    position: 'absolute',
    inset: 0,
    borderRadius: R.lg,
    backgroundColor: '#181C1E',
    overflow: 'hidden',
  },
  nextCard: {
    transform: [{ scale: 0.96 }],
    opacity: 0.6,
  },
  nextPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.high,
  },
  mediaFill: {
    width: '100%',
    height: '100%',
  },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.2)',
    gap: G.sm,
  },
  playCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(24,28,30,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mutedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(24,28,30,0.75)',
    paddingHorizontal: G.md,
    paddingVertical: 4,
    borderRadius: R.full,
  },
  playingHint: {
    position: 'absolute',
    top: G.md,
    right: G.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(24,28,30,0.72)',
    paddingHorizontal: G.sm,
    paddingVertical: 4,
    borderRadius: R.full,
  },
  audioBox: {
    flex: 1,
    backgroundColor: C.lowest,
    alignItems: 'center',
    justifyContent: 'center',
    gap: G.md,
  },
  audioIconWrap: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: C.low,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stamp: {
    position: 'absolute',
    top: G.xl,
    paddingHorizontal: G.md,
    paddingVertical: 6,
    borderRadius: R.sm,
    borderWidth: 3,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  stampKeep: {
    left: G.lg,
    borderColor: C.success,
  },
  stampDelete: {
    right: G.lg,
    borderColor: C.primary,
  },
  metaBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: G.sm,
    padding: G.lg,
    backgroundColor: 'rgba(24,28,30,0.72)',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: G.lg,
    paddingHorizontal: G.xl,
    paddingVertical: G.md,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: G.xs,
    paddingVertical: 14,
    borderRadius: R.md,
  },
  delBtn: {
    backgroundColor: C.errorContainer,
  },
  keepBtn: {
    backgroundColor: C.successC,
  },
  undoBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 60,
    height: 52,
    borderRadius: R.md,
    backgroundColor: C.cont,
  },
});
