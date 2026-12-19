import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, Switch, ActivityIndicator, StyleSheet } from 'react-native';
import * as DB from '../db';
import * as Storage from '../../modules/sidekick-storage';
import { useApp } from '../ctx';
import {
  MEDIA_CATEGORIES,
  getStorageOverview,
  checkMediaPermission,
  requestMediaPermission,
  loadCategorySummaries,
  fmtBytes,
} from '../clean';
import { C, G, R } from '../theme';
import { T, Icon, Card, Btn, Page, Progress, SectionTitle, Badge, Sheet, Chip, Field } from '../ui';
import CleanDeck from './CleanDeck';
import CleanQueue from './CleanQueue';
import CleanClutter from './CleanClutter';
import CleanQuarantine from './CleanQuarantine';

const SORTS = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['largest', 'Largest'],
  ['random', 'Random'],
];

export default function Clean() {
  const { ver, bump } = useApp();
  const [sub, setSub] = useState('home'); // home | deck | queue | clutter | quarantine
  const [storage, setStorage] = useState({ totalBytes: 0, freeBytes: 0, usedBytes: 0 });
  const [perm, setPerm] = useState({ granted: false, partial: false, canAskAgain: true });
  const [categories, setCategories] = useState(MEDIA_CATEGORIES.map((c) => ({ ...c, count: 0, present: true })));
  const [loadingCats, setLoadingCats] = useState(false);
  const [queueInfo, setQueueInfo] = useState(() => DB.cleanQueueCount());
  const [quarantineCount, setQuarantineCount] = useState(() => DB.cleanQuarantineList().length);
  const [freedTotal, setFreedTotal] = useState(() => parseInt(DB.cleanGetStat('total_freed_bytes', '0'), 10) || 0);

  // Pre-session filter sheet
  const [pendingCat, setPendingCat] = useState(null);
  const [sort, setSort] = useState('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(true);
  const [deckOpts, setDeckOpts] = useState(null);

  const refreshStats = useCallback(async () => {
    setQueueInfo(DB.cleanQueueCount());
    setQuarantineCount(DB.cleanQuarantineList().length);
    setFreedTotal(parseInt(DB.cleanGetStat('total_freed_bytes', '0'), 10) || 0);
    const s = await getStorageOverview();
    setStorage(s);
  }, []);

  const refreshMedia = useCallback(async () => {
    const p = await checkMediaPermission();
    setPerm(p);
    if (p.granted) {
      setLoadingCats(true);
      const list = await loadCategorySummaries();
      setCategories(list);
      setLoadingCats(false);
    }
  }, []);

  useEffect(() => {
    if (sub === 'home') {
      refreshStats();
      refreshMedia();
    }
  }, [sub, ver, refreshStats, refreshMedia]);

  const handleGrantMedia = async () => {
    const p = await requestMediaPermission();
    setPerm(p);
    if (p.granted) {
      setLoadingCats(true);
      const list = await loadCategorySummaries();
      setCategories(list);
      setLoadingCats(false);
    }
  };

  const openCategory = (cat) => {
    if (!perm.granted) {
      handleGrantMedia();
      return;
    }
    setPendingCat(cat);
  };

  const startSession = () => {
    if (!pendingCat) return;
    setDeckOpts({
      category: pendingCat,
      options: {
        sort,
        dateFrom: dateFrom.trim(),
        dateTo: dateTo.trim(),
        onlyUnreviewed,
      },
    });
    setPendingCat(null);
    setSub('deck');
  };

  if (sub === 'deck' && deckOpts) {
    return (
      <CleanDeck
        category={deckOpts.category}
        options={deckOpts.options}
        onBack={() => { setSub('home'); refreshStats(); }}
        onOpenQueue={() => setSub('queue')}
      />
    );
  }

  if (sub === 'queue') {
    return (
      <CleanQueue
        onBack={() => { setSub('home'); refreshStats(); }}
        onDeleted={() => { bump(); refreshStats(); }}
      />
    );
  }

  if (sub === 'clutter') {
    return (
      <CleanClutter
        onBack={() => { setSub('home'); refreshStats(); }}
        onOpenQuarantine={() => setSub('quarantine')}
        onChanged={() => { bump(); refreshStats(); }}
      />
    );
  }

  if (sub === 'quarantine') {
    return (
      <CleanQuarantine
        onBack={() => { setSub('home'); refreshStats(); }}
        onChanged={() => { bump(); refreshStats(); }}
      />
    );
  }

  const usedPct = storage.totalBytes > 0 ? Math.round((storage.usedBytes / storage.totalBytes) * 100) : 0;

  return (
    <Page>
      {/* Storage summary card */}
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <T v="label-md" c={C.textVar}>Device storage</T>
            <T v="headline-md">{fmtBytes(storage.freeBytes)} free</T>
          </View>
          <Badge label={`${usedPct}% used`} tone={usedPct > 85 ? 'error' : usedPct > 70 ? 'warning' : 'info'} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm }}>
          <Progress value={usedPct} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T v="label-sm" c={C.textVar}>{fmtBytes(storage.usedBytes)} used of {fmtBytes(storage.totalBytes)}</T>
          {freedTotal > 0 ? (
            <T v="label-sm" c={C.success}>Freed {fmtBytes(freedTotal)}</T>
          ) : null}
        </View>
      </Card>

      {/* Review queue banner */}
      {queueInfo.count > 0 ? (
        <Card
          onPress={() => setSub('queue')}
          style={{ backgroundColor: C.errorContainer, padding: G.lg }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
            <Icon n="delete-outline" s={24} c={C.onErrorContainer} />
            <View style={{ flex: 1 }}>
              <T v="title-md" c={C.onErrorContainer}>
                Review {queueInfo.count} item{queueInfo.count === 1 ? '' : 's'}
              </T>
              <T v="label-md" c={C.onErrorContainer}>
                {fmtBytes(queueInfo.totalSize)} queued for deletion · nothing deleted yet
              </T>
            </View>
            <Icon n="chevron-right" c={C.onErrorContainer} />
          </View>
        </Card>
      ) : null}

      {/* Part 1: Swipe cleaner */}
      <SectionTitle
        title="Swipe cleaner"
        right={loadingCats ? 'Scanning...' : perm.granted ? 'Refresh' : undefined}
        onRight={perm.granted ? refreshMedia : undefined}
      />

      {!perm.granted ? (
        <Card>
          <T v="title-md">Allow media access</T>
          <T v="body-md" c={C.textVar}>
            Sidekick needs access to your photos, videos, and audio to show them in the swipe deck. Everything stays on this device. No All files access is needed here.
          </T>
          <Btn icon="photo-library" label="Allow media access" onPress={handleGrantMedia} />
        </Card>
      ) : (
        <>
          {perm.partial ? (
            <View style={styles.notice}>
              <Icon n="info-outline" s={18} c={C.onWarningC} />
              <View style={{ flex: 1, gap: 4 }}>
                <T v="label-md" c={C.onWarningC}>
                  Only selected photos are shared with Sidekick. Grant full access to review your entire library.
                </T>
                <Pressable onPress={() => Storage.openAppDetailsSettings().catch(() => {})}>
                  <T v="label-md" c={C.primary}>Open app permissions</T>
                </Pressable>
              </View>
            </View>
          ) : null}

          <View style={{ gap: G.sm }}>
            {categories
              .filter((c) => c.present !== false)
              .map((cat) => (
                <Card key={cat.key} onPress={() => openCategory(cat)} style={{ padding: G.lg }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
                    <View style={styles.iconBox}>
                      <Icon n={cat.icon} s={22} c={C.secondary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <T v="title-md">{cat.label}</T>
                      <T v="label-sm" c={C.textVar}>
                        {loadingCats ? 'Counting...' : `${cat.count} item${cat.count === 1 ? '' : 's'}`}
                      </T>
                    </View>
                    {loadingCats ? <ActivityIndicator size="small" color={C.secondary} /> : <Icon n="chevron-right" c={C.textVar} />}
                  </View>
                </Card>
              ))}
          </View>
        </>
      )}

      {/* Part 2: Clutter finder */}
      <SectionTitle title="Deep storage" />

      <Card onPress={() => setSub('clutter')} style={{ padding: G.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
          <View style={[styles.iconBox, { backgroundColor: C.secondaryContainer }]}>
            <Icon n="folder-open" s={22} c={C.onSecondaryContainer} />
          </View>
          <View style={{ flex: 1 }}>
            <T v="title-md">Clutter finder</T>
            <T v="label-md" c={C.textVar}>
              Large files, old downloads, installers, duplicates, empty & cache folders
            </T>
          </View>
          <Icon n="chevron-right" c={C.textVar} />
        </View>
      </Card>

      <Card onPress={() => setSub('quarantine')} style={{ padding: G.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
          <View style={styles.iconBox}>
            <Icon n="restore-from-trash" s={22} c={C.warning} />
          </View>
          <View style={{ flex: 1 }}>
            <T v="title-md">Quarantine</T>
            <T v="label-md" c={C.textVar}>
              {quarantineCount > 0
                ? `${quarantineCount} item${quarantineCount === 1 ? '' : 's'} waiting · 30-day restore window`
                : 'No quarantined files'}
            </T>
          </View>
          <Icon n="chevron-right" c={C.textVar} />
        </View>
      </Card>

      <View style={{ height: 8 }} />

      {/* Pre-session sort & filter sheet */}
      <Sheet
        visible={!!pendingCat}
        title={pendingCat ? pendingCat.label : 'Start session'}
        onClose={() => setPendingCat(null)}
        footer={[
          <Btn key="c" kind="outline" label="Cancel" style={{ flex: 1 }} onPress={() => setPendingCat(null)} />,
          <Btn key="s" icon="play-arrow" label="Start swiping" style={{ flex: 1 }} onPress={startSession} />,
        ]}
      >
        <T v="label-md" c={C.textVar}>Sort order</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.sm }}>
          {SORTS.map(([k, l]) => (
            <Chip key={k} label={l} on={sort === k} onPress={() => setSort(k)} />
          ))}
        </View>
        <Field
          label="From date (optional, YYYY-MM-DD)"
          value={dateFrom}
          onChangeText={setDateFrom}
          placeholder="2024-01-01"
          autoCapitalize="none"
        />
        <Field
          label="To date (optional, YYYY-MM-DD)"
          value={dateTo}
          onChangeText={setDateTo}
          placeholder="2026-12-31"
          autoCapitalize="none"
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: G.xs }}>
          <View style={{ flex: 1 }}>
            <T v="label-lg">Only items I have not reviewed</T>
            <T v="label-sm" c={C.textVar}>Skips items you already marked Keep or Delete</T>
          </View>
          <Switch value={onlyUnreviewed} onValueChange={setOnlyUnreviewed} trackColor={{ true: C.secondary }} />
        </View>
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    backgroundColor: C.low,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: G.sm,
    backgroundColor: C.warningC,
    padding: G.md,
    borderRadius: R.md,
  },
});
