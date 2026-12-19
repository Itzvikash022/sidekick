import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import * as FS from 'expo-file-system';
import * as DB from './db';
import * as Storage from '../modules/sidekick-storage';

export const PAGE_SIZE = 60;
export const DELETE_BATCH_SIZE = 50;

export function fmtBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fmtDate(value) {
  if (!value) return '';
  const d = typeof value === 'number' ? new Date(value > 1e12 ? value : value * 1000) : new Date(value);
  if (isNaN(d.getTime())) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${mon[d.getMonth()]} ${d.getFullYear()}`;
}

export function daysUntil(isoDate) {
  if (!isoDate) return 0;
  const diff = new Date(isoDate).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86400000));
}

export function getCleanConfig() {
  const largeThresholdMb = Math.max(10, parseInt(DB.getSet('clean_large_mb', '50'), 10) || 50);
  const oldDownloadDays = Math.max(7, parseInt(DB.getSet('clean_old_days', '90'), 10) || 90);
  const excludedRaw = DB.getSet('clean_excluded_folders', '');
  const includedRaw = DB.getSet('clean_included_folders', '');
  const hideTab = DB.getSet('clean_hide_tab', '0') === '1';
  const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  return {
    largeThresholdMb,
    largeThresholdBytes: largeThresholdMb * 1024 * 1024,
    oldDownloadDays,
    excludedFolders: split(excludedRaw),
    includedFolders: split(includedRaw),
    hideTab,
  };
}

export const MEDIA_CATEGORIES = [
  { key: 'photos', label: 'Photos', icon: 'photo-library', mediaType: ['photo'] },
  { key: 'videos', label: 'Videos', icon: 'videocam', mediaType: ['video'] },
  { key: 'screenshots', label: 'Screenshots', icon: 'screenshot', mediaType: ['photo'], albumMatch: ['screenshots', 'screenshot'] },
  { key: 'screen_recordings', label: 'Screen recordings', icon: 'screen-record', mediaType: ['video'], albumMatch: ['screen recordings', 'screenrecorder', 'screen_record', 'screen record', 'movies'] },
  { key: 'downloads', label: 'Downloads', icon: 'download', mediaType: ['photo', 'video', 'audio'], albumMatch: ['download', 'downloads'] },
  { key: 'messaging', label: 'Messaging media', icon: 'chat', mediaType: ['photo', 'video', 'audio'], albumMatch: ['whatsapp', 'telegram', 'instagram'] },
  { key: 'audio', label: 'Audio', icon: 'audiotrack', mediaType: ['audio'] },
];

export async function getStorageOverview() {
  if (Storage.isAvailable()) {
    try {
      const s = await Storage.getStorageStats();
      if (s && s.totalBytes > 0) {
        return {
          totalBytes: s.totalBytes,
          freeBytes: s.freeBytes,
          usedBytes: s.usedBytes,
        };
      }
    } catch {}
  }
  try {
    const [totalBytes, freeBytes] = await Promise.all([
      FS.getTotalDiskCapacityAsync(),
      FS.getFreeDiskStorageAsync(),
    ]);
    return {
      totalBytes: totalBytes || 0,
      freeBytes: freeBytes || 0,
      usedBytes: Math.max(0, (totalBytes || 0) - (freeBytes || 0)),
    };
  } catch {
    return { totalBytes: 0, freeBytes: 0, usedBytes: 0 };
  }
}

export async function checkMediaPermission() {
  if (Platform.OS !== 'android') {
    return { granted: false, status: 'denied', partial: false, canAskAgain: false };
  }
  try {
    const p = await MediaLibrary.getPermissionsAsync(false, ['photo', 'video', 'audio']);
    const partial = p.accessPrivileges === 'limited';
    return {
      granted: !!p.granted || partial,
      status: p.status,
      partial,
      canAskAgain: p.canAskAgain !== false,
    };
  } catch {
    return { granted: false, status: 'undetermined', partial: false, canAskAgain: true };
  }
}

export async function requestMediaPermission() {
  if (Platform.OS !== 'android') {
    return { granted: false, status: 'denied', partial: false, canAskAgain: false };
  }
  try {
    const p = await MediaLibrary.requestPermissionsAsync(false, ['photo', 'video', 'audio']);
    const partial = p.accessPrivileges === 'limited';
    return {
      granted: !!p.granted || partial,
      status: p.status,
      partial,
      canAskAgain: p.canAskAgain !== false,
    };
  } catch {
    return { granted: false, status: 'denied', partial: false, canAskAgain: false };
  }
}

export async function loadAlbumsForCategory(cat) {
  if (!cat.albumMatch) return [];
  try {
    const albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
    return albums.filter((a) => {
      const t = (a.title || '').toLowerCase();
      return cat.albumMatch.some((m) => t.includes(m));
    });
  } catch {
    return [];
  }
}

export async function loadCategorySummaries() {
  let albums = [];
  try {
    albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
  } catch {}

  const results = [];
  for (const cat of MEDIA_CATEGORIES) {
    let count = 0;
    let present = true;
    try {
      if (cat.albumMatch) {
        const matched = albums.filter((a) => {
          const t = (a.title || '').toLowerCase();
          return cat.albumMatch.some((m) => t.includes(m));
        });
        present = matched.length > 0 || cat.key !== 'messaging';
        if (matched.length > 0) {
          for (const alb of matched) {
            const page = await MediaLibrary.getAssetsAsync({
              album: alb.id,
              mediaType: cat.mediaType,
              first: 1,
            });
            count += page.totalCount || 0;
          }
        }
      } else {
        const page = await MediaLibrary.getAssetsAsync({
          mediaType: cat.mediaType,
          first: 1,
        });
        count = page.totalCount || 0;
      }
    } catch {
      count = 0;
    }
    results.push({ ...cat, count, present });
  }
  return results;
}

export function getMediaTypeConst(type) {
  if (type === 'video') return MediaLibrary.MediaType.video;
  if (type === 'audio') return MediaLibrary.MediaType.audio;
  return MediaLibrary.MediaType.photo;
}

export async function fetchMediaPage({
  category,
  sort = 'newest',
  dateFrom = '',
  dateTo = '',
  onlyUnreviewed = true,
  cursor = null,
  albumIds = [],
  albumIndex = 0,
  reviewedMap = {},
  pageSize = PAGE_SIZE,
}) {
  const sortBy =
    sort === 'oldest' ? [[MediaLibrary.SortBy.creationTime, true]]
    : sort === 'newest' ? [[MediaLibrary.SortBy.creationTime, false]]
    : [[MediaLibrary.SortBy.creationTime, false]];

  const mediaType = category.mediaType.map(getMediaTypeConst);
  const createdAfter = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : undefined;
  const createdBefore = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : undefined;

  const opts = {
    first: pageSize,
    mediaType,
    sortBy,
  };
  if (cursor) opts.after = cursor;
  if (createdAfter && !isNaN(createdAfter)) opts.createdAfter = createdAfter;
  if (createdBefore && !isNaN(createdBefore)) opts.createdBefore = createdBefore;

  if (category.albumMatch) {
    if (!albumIds.length || albumIndex >= albumIds.length) {
      return { assets: [], cursor: null, hasNextPage: false, albumIndex, totalCount: 0 };
    }
    opts.album = albumIds[albumIndex];
  }

  let page;
  try {
    page = await MediaLibrary.getAssetsAsync(opts);
  } catch {
    return { assets: [], cursor: null, hasNextPage: false, albumIndex, totalCount: 0 };
  }

  let list = (page.assets || []).filter((a) => a && a.id && a.uri);
  if (onlyUnreviewed) {
    list = list.filter((a) => !reviewedMap[String(a.id)]);
  }

  let nextCursor = page.endCursor || null;
  let hasNext = !!page.hasNextPage;
  let nextAlbumIndex = albumIndex;

  if (category.albumMatch && !hasNext && albumIndex + 1 < albumIds.length) {
    hasNext = true;
    nextCursor = null;
    nextAlbumIndex = albumIndex + 1;
  }

  return {
    assets: list,
    cursor: nextCursor,
    hasNextPage: hasNext,
    albumIndex: nextAlbumIndex,
    totalCount: page.totalCount || 0,
  };
}

export function extractFolderName(uri, filename) {
  if (!uri) return 'Media';
  const clean = decodeURIComponent(uri).replace(/^file:\/\//, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  if (filename && filename.includes('/')) {
    const fparts = filename.split('/').filter(Boolean);
    return fparts[fparts.length - 2] || 'Media';
  }
  return 'Media';
}

export async function getAssetDetailsSafe(asset) {
  if (!asset) return { size: 0, localUri: '', folder: 'Media' };
  let size = Number(asset.size) || 0;
  let localUri = asset.uri || '';
  try {
    const info = await MediaLibrary.getAssetInfoAsync(asset.id, { shouldDownloadFromNetwork: false });
    if (info?.localUri) localUri = info.localUri;
    if (!size && info?.localUri) {
      const f = await FS.getInfoAsync(info.localUri, { size: true });
      if (f?.exists && f.size) size = f.size;
    }
  } catch {
    if (!size && asset.uri) {
      try {
        const f = await FS.getInfoAsync(asset.uri, { size: true });
        if (f?.exists && f.size) size = f.size;
      } catch {}
    }
  }
  return {
    size: Math.max(0, size),
    localUri,
    folder: extractFolderName(localUri || asset.uri, asset.filename),
  };
}

export async function purgeExpiredQuarantine() {
  if (!Storage.isAvailable()) return { purged: 0, freedBytes: 0 };
  try {
    const expired = DB.cleanQuarantineExpired();
    if (!expired.length) return { purged: 0, freedBytes: 0 };
    const paths = expired.map((r) => r.quarantine_path).filter(Boolean);
    const res = await Storage.deletePathsPermanently(paths);
    DB.cleanQuarantineRemove(expired.map((r) => r.id));
    if (res?.freedBytes > 0) {
      DB.cleanAddFreedBytes(res.freedBytes);
    }
    return { purged: res?.deletedCount || 0, freedBytes: res?.freedBytes || 0 };
  } catch {
    return { purged: 0, freedBytes: 0 };
  }
}

export function looksLikeAppName(pathOrName) {
  if (!pathOrName) return false;
  const lower = String(pathOrName).toLowerCase();
  return (
    /(^|\/)(com|org|net|io)\.[a-z0-9_]+/i.test(lower) ||
    /\/(whatsapp|telegram|tencent|miui|coloros)(\/|$)/i.test(lower)
  );
}
