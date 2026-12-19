import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  FlatList,
  Pressable,
  Alert,
  AppState,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import * as DB from '../db';
import * as Storage from '../../modules/sidekick-storage';
import { fmtBytes, fmtDate, getCleanConfig, looksLikeAppName } from '../clean';
import { C, G, R } from '../theme';
import { T, Icon, IconBtn, Card, Btn, Badge, Check, Sheet, Empty } from '../ui';

const CATEGORIES = [
  { key: 'largestFiles', title: 'Largest files', icon: 'storage', kind: 'files', desc: 'Top 100 files above your size threshold' },
  { key: 'oldDownloads', title: 'Old downloads', icon: 'history', kind: 'files', desc: 'Files in Download older than your age limit' },
  { key: 'installersAndArchives', title: 'Installers & archives', icon: 'archive', kind: 'files', desc: '.apk, .xapk, .zip, .rar, .7z files' },
  { key: 'unexpectedMedia', title: 'Unexpected places', icon: 'folder-special', kind: 'files', desc: 'Docs & images inside hidden or app-named folders' },
  { key: 'duplicates', title: 'Duplicates', icon: 'content-copy', kind: 'dups', desc: 'Exact copies verified by size and SHA-256 hash' },
  { key: 'cacheFolders', title: 'Cache-like folders', icon: 'cached', kind: 'folders', desc: '.thumbnails, .cache, temp, tmp, .trash' },
  { key: 'emptyFolders', title: 'Empty folders', icon: 'folder-open', kind: 'folders', desc: 'Folders with no files inside' },
  { key: 'topFolders', title: 'Folder size explorer', icon: 'account-tree', kind: 'explorer', desc: 'Top-level folders sorted by size' },
];

const IMG_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp']);

export default function CleanClutter({ onBack, onOpenQuarantine, onChanged }) {
  const [hasAccess, setHasAccess] = useState(() => Storage.hasAllFilesAccess());
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ scannedFiles: 0, scannedFolders: 0, totalBytes: 0, currentPath: '', phase: 'scanning' });
  const [result, setResult] = useState(null);
  const [activeCat, setActiveCat] = useState(null);
  const [selected, setSelected] = useState(() => new Map()); // path -> { path, size, name, isApp }
  const [detailItem, setDetailItem] = useState(null);
  const [explorerStack, setExplorerStack] = useState([]);
  const [explorerItems, setExplorerItems] = useState([]);
  const [explorerLoading, setExplorerLoading] = useState(false);
  const [confirmMove, setConfirmMove] = useState(false);
  const [moving, setMoving] = useState(false);
  const subRef = useRef(null);

  const checkAccess = useCallback(() => {
    setHasAccess(Storage.hasAllFilesAccess());
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkAccess();
    });
    return () => sub.remove();
  }, [checkAccess]);

  useEffect(() => {
    return () => {
      if (subRef.current) subRef.current.remove();
      Storage.cancelScan();
    };
  }, []);

  const startScan = useCallback(async () => {
    if (!Storage.isAvailable()) {
      Alert.alert('Native module unavailable', 'Rebuild the Android app with Expo prebuild to use Clutter finder.');
      return;
    }
    const cfg = getCleanConfig();
    setScanning(true);
    setSelected(new Map());
    setActiveCat(null);
    setProgress({ scannedFiles: 0, scannedFolders: 0, totalBytes: 0, currentPath: 'Starting scan...', phase: 'scanning' });

    if (subRef.current) subRef.current.remove();
    subRef.current = Storage.addScanProgressListener((ev) => {
      if (ev) setProgress(ev);
    });

    try {
      const res = await Storage.scanDirectory({
        largeThresholdBytes: cfg.largeThresholdBytes,
        oldDownloadDays: cfg.oldDownloadDays,
        excludedFolders: cfg.excludedFolders,
        includedFolders: cfg.includedFolders,
        includeDuplicates: true,
      });
      setResult(res);
      DB.cleanSetStat('last_scan_at', new Date().toISOString());
      DB.cleanSetStat('last_scan_files', String(res?.scannedFiles || 0));
      if (res?.cancelled) {
        Alert.alert('Scan cancelled', `Partial results from ${res.scannedFiles || 0} files are shown.`);
      }
    } catch (e) {
      Alert.alert('Scan failed', e?.message || 'Could not scan shared storage.');
    } finally {
      if (subRef.current) {
        subRef.current.remove();
        subRef.current = null;
      }
      setScanning(false);
    }
  }, []);

  const cancelScan = () => {
    Storage.cancelScan();
  };

  const toggleSelect = useCallback((item) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.path)) {
        next.delete(item.path);
      } else {
        next.set(item.path, {
          path: item.path,
          size: Number(item.size) || 0,
          name: item.name || item.path.split('/').pop(),
          looksLikeApp: !!(item.looksLikeApp || looksLikeAppName(item.path)),
        });
      }
      return next;
    });
  }, []);

  const selectedArray = useMemo(() => Array.from(selected.values()), [selected]);
  const selectedSize = useMemo(() => selectedArray.reduce((a, x) => a + (x.size || 0), 0), [selectedArray]);
  const hasAppSelected = useMemo(() => selectedArray.some((x) => x.looksLikeApp), [selectedArray]);

  const handleOpen = async (path) => {
    try {
      await Storage.openFile(path);
    } catch (e) {
      Alert.alert('Cannot open file', e?.message || 'No installed app can open this file.');
    }
  };

  const openFolder = async (folder) => {
    setExplorerLoading(true);
    setExplorerStack((prev) => [...prev, folder]);
    try {
      const kids = await Storage.listFolder(folder.path);
      setExplorerItems(kids || []);
    } catch {
      setExplorerItems([]);
    } finally {
      setExplorerLoading(false);
    }
  };

  const popFolder = async () => {
    const next = explorerStack.slice(0, -1);
    setExplorerStack(next);
    if (next.length > 0) {
      setExplorerLoading(true);
      try {
        const kids = await Storage.listFolder(next[next.length - 1].path);
        setExplorerItems(kids || []);
      } catch {
        setExplorerItems([]);
      } finally {
        setExplorerLoading(false);
      }
    }
  };

  const executeQuarantine = async () => {
    if (!selectedArray.length || moving) return;
    setConfirmMove(false);
    setMoving(true);
    try {
      const paths = selectedArray.map((x) => x.path);
      const res = await Storage.moveToQuarantine(paths);
      const moved = [];
      const crossVol = [];
      const failed = [];

      for (const r of res || []) {
        if (r.moved && r.quarantinePath) {
          DB.cleanQuarantineAdd({
            original_path: r.originalPath,
            quarantine_path: r.quarantinePath,
            size: r.size || 0,
            retentionDays: 30,
          });
          moved.push(r);
        } else if (r.crossVolume) {
          crossVol.push(r);
        } else {
          failed.push(r);
        }
      }

      const movedSet = new Set(moved.map((m) => m.originalPath));
      if (moved.length > 0) {
        // Prune moved items from current scan result state
        setResult((prev) => {
          if (!prev) return prev;
          const keepFile = (f) => !movedSet.has(f.path);
          return {
            ...prev,
            largestFiles: (prev.largestFiles || []).filter(keepFile),
            oldDownloads: (prev.oldDownloads || []).filter(keepFile),
            installersAndArchives: (prev.installersAndArchives || []).filter(keepFile),
            unexpectedMedia: (prev.unexpectedMedia || []).filter(keepFile),
            cacheFolders: (prev.cacheFolders || []).filter(keepFile),
            emptyFolders: (prev.emptyFolders || []).filter(keepFile),
            duplicates: (prev.duplicates || [])
              .map((g) => ({ ...g, files: (g.files || []).filter(keepFile) }))
              .filter((g) => g.files.length >= 2),
          };
        });
        setSelected((prev) => {
          const next = new Map(prev);
          movedSet.forEach((p) => next.delete(p));
          return next;
        });
        if (onChanged) onChanged();
      }

      if (crossVol.length > 0) {
        const cvPaths = crossVol.map((x) => x.originalPath);
        const cvSize = crossVol.reduce((a, x) => a + (x.size || 0), 0);
        Alert.alert(
          'Cross-volume delete required',
          `${crossVol.length} item${crossVol.length === 1 ? '' : 's'} (${fmtBytes(cvSize)}) cannot be renamed into quarantine on the same volume. Delete permanently instead? There is no undo.`,
          [
            { text: 'Keep files', style: 'cancel' },
            {
              text: 'Delete permanently',
              style: 'destructive',
              onPress: async () => {
                const delRes = await Storage.deletePathsPermanently(cvPaths);
                DB.cleanAddFreedBytes(delRes?.freedBytes || 0);
                setSelected((prev) => {
                  const next = new Map(prev);
                  cvPaths.forEach((p) => next.delete(p));
                  return next;
                });
                if (onChanged) onChanged();
                Alert.alert('Space freed', `Deleted ${delRes?.deletedCount || 0} item(s) (${fmtBytes(delRes?.freedBytes || 0)}).`);
              },
            },
          ]
        );
      } else if (moved.length > 0) {
        const movedBytes = moved.reduce((a, x) => a + (x.size || 0), 0);
        Alert.alert(
          'Moved to quarantine',
          `${moved.length} item${moved.length === 1 ? '' : 's'} (${fmtBytes(movedBytes)}) moved. You can restore them for 30 days.`
        );
      } else if (failed.length > 0) {
        Alert.alert('Could not move items', failed[0]?.error || 'Some files were no longer available.');
      }
    } catch (e) {
      Alert.alert('Quarantine failed', e?.message || 'Could not move selected items.');
    } finally {
      setMoving(false);
    }
  };

  const categorySummary = (cat) => {
    if (!result) return { count: 0, size: 0 };
    if (cat.kind === 'dups') {
      const groups = result.duplicates || [];
      return {
        count: groups.length,
        size: groups.reduce((a, g) => a + (Number(g.wastedBytes) || 0), 0),
        unit: groups.length === 1 ? 'group' : 'groups',
      };
    }
    const list = result[cat.key] || [];
    return {
      count: list.length,
      size: list.reduce((a, x) => a + (Number(x.size) || 0), 0),
    };
  };

  if (!Storage.isAvailable()) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={styles.header}>
          <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
          <T v="title-md">Clutter finder</T>
        </View>
        <View style={styles.center}>
          <Icon n="build-circle" s={48} c={C.outline} />
          <T v="title-md">Native build required</T>
          <T v="body-md" c={C.textVar} style={{ textAlign: 'center' }}>
            Clutter finder uses the local SidekickStorage Android module. Run a release or dev build with Expo prebuild to enable it. Media swipe cleaning still works.
          </T>
          <Btn label="Back to Clean" onPress={onBack} />
        </View>
      </View>
    );
  }

  if (!hasAccess) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={styles.header}>
          <IconBtn icon="arrow-back" label="Back" onPress={onBack} />
          <T v="title-md">Clutter finder</T>
        </View>
        <ScrollView contentContainerStyle={{ padding: G.xl, gap: G.lg }}>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
              <View style={styles.permIcon}>
                <Icon n="folder-open" s={28} c={C.secondary} />
              </View>
              <View style={{ flex: 1 }}>
                <T v="title-lg">All files access</T>
                <T v="label-md" c={C.textVar}>Needed only for Clutter finder</T>
              </View>
            </View>
            <T v="body-md">
              To find large files, old downloads, installers, duplicates, empty folders, and cache clutter in shared storage, Android requires the All files access permission.
            </T>
            <View style={{ gap: G.xs }}>
              <T v="label-md" c={C.textVar}>• Scans stay 100% on this device. Nothing leaves your phone.</T>
              <T v="label-md" c={C.textVar}>• Android/data, Android/obb, and system folders are always skipped.</T>
              <T v="label-md" c={C.textVar}>• Nothing is ever deleted automatically. Removed files go to a 30-day Quarantine.</T>
              <T v="label-md" c={C.textVar}>• If you skip this, Swipe cleaner for photos and videos still works normally.</T>
            </View>
            <Btn
              icon="settings"
              label="Open All files access settings"
              onPress={() => Storage.openAllFilesAccessSettings().catch(() => {})}
            />
            <Btn kind="outline" label="Check again" onPress={checkAccess} />
          </Card>
          <Btn kind="soft" label="Continue with media cleaner only" onPress={onBack} />
        </ScrollView>
      </View>
    );
  }

  const renderFileRow = (item) => {
    const isSel = selected.has(item.path);
    const isImg = IMG_EXTS.has((item.extension || '').toLowerCase());
    const appWarn = !!(item.looksLikeApp || looksLikeAppName(item.path));
    return (
      <Card key={item.path} style={{ padding: G.md, gap: G.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
          <Check on={isSel} onPress={() => toggleSelect(item)} />
          {isImg ? (
            <Image
              source={{ uri: `file://${item.path}` }}
              style={styles.thumb}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={styles.thumbIcon}>
              <Icon n={item.isDirectory ? 'folder' : 'insert-drive-file'} s={22} c={C.secondary} />
            </View>
          )}
          <Pressable style={{ flex: 1, gap: 2 }} onPress={() => toggleSelect(item)}>
            <T v="label-lg" numberOfLines={1}>{item.name || item.path.split('/').pop()}</T>
            <T v="label-sm" c={C.textVar} numberOfLines={1}>{item.relPath || item.path}</T>
            <T v="label-sm" c={C.textVar}>
              {item.size >= 0 ? fmtBytes(item.size) : 'Folder'}
              {item.modifiedAt ? ` · ${fmtDate(item.modifiedAt)}` : ''}
            </T>
          </Pressable>
        </View>
        {appWarn ? (
          <View style={styles.appWarn}>
            <Icon n="warning" s={14} c={C.onWarningC} />
            <T v="label-sm" c={C.onWarningC}>Looks like an app folder. Review carefully before removing.</T>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: G.xs }}>
          {!item.isDirectory ? (
            <Btn small kind="soft" icon="open-in-new" label="Open" onPress={() => handleOpen(item.path)} />
          ) : null}
          <Btn small kind="outline" icon="info-outline" label="Details" onPress={() => setDetailItem(item)} />
          <Btn
            small
            kind={isSel ? 'danger' : 'outline'}
            label={isSel ? 'Selected' : 'Select'}
            onPress={() => toggleSelect(item)}
          />
        </View>
      </Card>
    );
  };

  const activeDef = activeCat ? CATEGORIES.find((c) => c.key === activeCat) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.header}>
        <IconBtn
          icon="arrow-back"
          label="Back"
          onPress={() => {
            if (activeCat === 'topFolders' && explorerStack.length > 0) {
              popFolder();
            } else if (activeCat) {
              setActiveCat(null);
              setExplorerStack([]);
            } else {
              onBack();
            }
          }}
        />
        <View style={{ flex: 1 }}>
          <T v="title-md" numberOfLines={1}>
            {activeCat === 'topFolders' && explorerStack.length > 0
              ? explorerStack[explorerStack.length - 1].name
              : activeDef
              ? activeDef.title
              : 'Clutter finder'}
          </T>
          <T v="label-sm" c={C.textVar}>
            {scanning
              ? `${Math.round(progress.scannedFiles || 0)} files scanned`
              : result
              ? `${Math.round(result.scannedFiles || 0)} files · ${fmtBytes(result.totalBytes || 0)}`
              : 'Ready to scan shared storage'}
          </T>
        </View>
        <IconBtn icon="restore-from-trash" label="Open quarantine" onPress={onOpenQuarantine} />
      </View>

      {scanning ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
          <T v="title-lg">
            {progress.phase === 'hashing' ? 'Checking duplicates...' : 'Scanning storage...'}
          </T>
          <T v="body-md" c={C.textVar}>
            {Math.round(progress.scannedFiles || 0)} files · {Math.round(progress.scannedFolders || 0)} folders
          </T>
          <T v="label-sm" c={C.textVar} numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: G.xl }}>
            {progress.currentPath || ''}
          </T>
          <Btn kind="outline" icon="stop" label="Cancel scan" onPress={cancelScan} />
        </View>
      ) : !result ? (
        <ScrollView contentContainerStyle={{ padding: G.xl, gap: G.lg }}>
          <Card>
            <T v="title-lg">Find hidden clutter</T>
            <T v="body-md" c={C.textVar}>
              Scans shared storage off the main thread. Nothing is selected by default and nothing leaves this device.
            </T>
            <Btn icon="search" label="Start scan" onPress={startScan} />
          </Card>
          <Card style={{ gap: G.sm }}>
            <T v="title-md">What gets checked</T>
            {CATEGORIES.map((c) => (
              <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', gap: G.sm, paddingVertical: 4 }}>
                <Icon n={c.icon} s={20} c={C.secondary} />
                <View style={{ flex: 1 }}>
                  <T v="label-lg">{c.title}</T>
                  <T v="label-sm" c={C.textVar}>{c.desc}</T>
                </View>
              </View>
            ))}
          </Card>
        </ScrollView>
      ) : !activeCat ? (
        <FlatList
          data={CATEGORIES}
          keyExtractor={(c) => c.key}
          contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 120, gap: G.md }}
          ListHeaderComponent={
            <View style={{ flexDirection: 'row', gap: G.sm, marginBottom: G.xs }}>
              <Btn small kind="outline" icon="refresh" label="Rescan" style={{ flex: 1 }} onPress={startScan} />
              <Btn small kind="soft" icon="restore-from-trash" label="Quarantine" style={{ flex: 1 }} onPress={onOpenQuarantine} />
            </View>
          }
          renderItem={({ item: cat }) => {
            const sum = categorySummary(cat);
            return (
              <Card onPress={() => setActiveCat(cat.key)} style={{ padding: G.lg }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
                  <View style={styles.catIcon}>
                    <Icon n={cat.icon} s={22} c={C.secondary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <T v="title-md">{cat.title}</T>
                    <T v="label-sm" c={C.textVar}>{cat.desc}</T>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <T v="label-lg">{sum.count} {sum.unit || (sum.count === 1 ? 'item' : 'items')}</T>
                    {sum.size > 0 ? <T v="label-sm" c={C.secondary}>{fmtBytes(sum.size)}</T> : null}
                  </View>
                  <Icon n="chevron-right" c={C.textVar} />
                </View>
              </Card>
            );
          }}
        />
      ) : activeCat === 'duplicates' ? (
        <FlatList
          data={result.duplicates || []}
          keyExtractor={(g, i) => g.hash || String(i)}
          contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 120, gap: G.md }}
          renderItem={({ item: group }) => (
            <Card style={{ gap: G.sm, padding: G.lg }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <T v="title-md">{group.files.length} identical files</T>
                <Badge label={`${fmtBytes(group.wastedBytes)} extra`} tone="warning" />
              </View>
              {group.files.map((f) => renderFileRow(f))}
            </Card>
          )}
          ListEmptyComponent={<Empty text="No exact duplicate files found." />}
        />
      ) : activeCat === 'topFolders' ? (
        explorerStack.length === 0 ? (
          <FlatList
            data={result.topFolders || []}
            keyExtractor={(f) => f.path}
            contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 120, gap: G.sm }}
            renderItem={({ item: folder }) => {
              const isSel = selected.has(folder.path);
              return (
                <Card
                  onPress={() => openFolder(folder)}
                  onLongPress={() => toggleSelect({ ...folder, isDirectory: true })}
                  style={{ padding: G.lg }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
                    <Icon n="folder" s={24} c={folder.looksLikeApp ? C.warning : C.secondary} />
                    <View style={{ flex: 1 }}>
                      <T v="label-lg">{folder.name}</T>
                      <T v="label-sm" c={C.textVar}>
                        {Math.round(folder.fileCount || 0)} files · {fmtBytes(folder.size)}
                        {folder.looksLikeApp ? ' · App folder' : ''}
                      </T>
                    </View>
                    {isSel ? <Badge label="Selected" tone="error" /> : null}
                    <Icon n="chevron-right" c={C.textVar} />
                  </View>
                </Card>
              );
            }}
            ListEmptyComponent={<Empty text="No top-level folders found." />}
          />
        ) : explorerLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={C.primary} />
          </View>
        ) : (
          <FlatList
            data={explorerItems}
            keyExtractor={(item) => item.path}
            contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 120, gap: G.sm }}
            renderItem={({ item }) =>
              item.isDirectory ? (
                <Card
                  onPress={() => openFolder(item)}
                  onLongPress={() => toggleSelect(item)}
                  style={{ padding: G.md }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.md }}>
                    <Check on={selected.has(item.path)} onPress={() => toggleSelect(item)} />
                    <Icon n="folder" s={22} c={item.looksLikeApp ? C.warning : C.secondary} />
                    <View style={{ flex: 1 }}>
                      <T v="label-lg" numberOfLines={1}>{item.name}</T>
                      <T v="label-sm" c={C.textVar}>
                        Folder{item.looksLikeApp ? ' · App folder' : ''}
                      </T>
                    </View>
                    <Icon n="chevron-right" c={C.textVar} />
                  </View>
                </Card>
              ) : (
                renderFileRow(item)
              )
            }
            ListEmptyComponent={<Empty text="This folder is empty." />}
          />
        )
      ) : (
        <FlatList
          data={result[activeCat] || []}
          keyExtractor={(item) => item.path}
          contentContainerStyle={{ paddingHorizontal: G.xl, paddingBottom: 120, gap: G.sm }}
          renderItem={({ item }) =>
            renderFileRow({
              ...item,
              isDirectory: activeDef?.kind === 'folders',
            })
          }
          ListEmptyComponent={<Empty text="Nothing found in this category." />}
        />
      )}

      {selectedArray.length > 0 ? (
        <View style={styles.footer}>
          <Btn
            kind="primary"
            icon="move-to-inbox"
            disabled={moving}
            label={
              moving
                ? 'Moving to quarantine...'
                : `Move ${selectedArray.length} item${selectedArray.length === 1 ? '' : 's'} to quarantine (${fmtBytes(selectedSize)})`
            }
            onPress={() => setConfirmMove(true)}
          />
        </View>
      ) : null}

      <Sheet
        visible={confirmMove}
        title="Move to quarantine?"
        onClose={() => setConfirmMove(false)}
        footer={[
          <Btn key="c" kind="outline" label="Cancel" style={{ flex: 1 }} onPress={() => setConfirmMove(false)} />,
          <Btn key="m" kind="primary" label="Move to quarantine" style={{ flex: 1 }} onPress={executeQuarantine} />,
        ]}
      >
        <T v="body-lg">
          Move <T v="label-lg">{selectedArray.length} item{selectedArray.length === 1 ? '' : 's'}</T> ({fmtBytes(selectedSize)}) into Sidekick quarantine?
        </T>
        <T v="body-md" c={C.textVar}>
          Files stay in quarantine for 30 days so you can restore them anytime before they auto-purge.
        </T>
        {hasAppSelected ? (
          <View style={styles.appWarn}>
            <Icon n="warning" s={16} c={C.onWarningC} />
            <T v="label-md" c={C.onWarningC} style={{ flex: 1 }}>
              One or more selected items look like they belong to an installed app. Removing them could affect that app.
            </T>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!detailItem}
        title="Item details"
        onClose={() => setDetailItem(null)}
        footer={[
          detailItem && !detailItem.isDirectory ? (
            <Btn key="o" kind="soft" icon="open-in-new" label="Open" style={{ flex: 1 }} onPress={() => handleOpen(detailItem.path)} />
          ) : null,
          <Btn key="x" kind="outline" label="Close" style={{ flex: 1 }} onPress={() => setDetailItem(null)} />,
        ]}
      >
        {detailItem ? (
          <View style={{ gap: G.sm }}>
            <T v="label-md" c={C.textVar}>Name</T>
            <T v="body-lg">{detailItem.name || detailItem.path.split('/').pop()}</T>
            <T v="label-md" c={C.textVar}>Path</T>
            <T v="label-sm">{detailItem.path}</T>
            <T v="label-md" c={C.textVar}>Size</T>
            <T v="body-md">{detailItem.size >= 0 ? fmtBytes(detailItem.size) : 'Folder'}</T>
            {detailItem.modifiedAt ? (
              <>
                <T v="label-md" c={C.textVar}>Last modified</T>
                <T v="body-md">{fmtDate(detailItem.modifiedAt)}</T>
              </>
            ) : null}
          </View>
        ) : null}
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: G.md,
    padding: G.xl,
  },
  permIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catIcon: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    backgroundColor: C.low,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: R.sm,
    backgroundColor: C.high,
  },
  thumbIcon: {
    width: 44,
    height: 44,
    borderRadius: R.sm,
    backgroundColor: C.low,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: G.xs,
    backgroundColor: C.warningC,
    padding: G.sm,
    borderRadius: R.sm,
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
