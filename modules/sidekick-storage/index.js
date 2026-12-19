import { Platform } from 'react-native';
import { requireOptionalNativeModule, EventEmitter } from 'expo-modules-core';

const Native = Platform.OS === 'android' ? requireOptionalNativeModule('SidekickStorage') : null;
const emitter = Native ? new EventEmitter(Native) : null;

export const isAvailable = () => !!Native;

export function hasAllFilesAccess() {
  if (!Native) return false;
  try {
    return !!Native.hasAllFilesAccess();
  } catch {
    return false;
  }
}

export async function openAllFilesAccessSettings() {
  if (!Native) return false;
  return Native.openAllFilesAccessSettings();
}

export async function openAppDetailsSettings() {
  if (!Native) return false;
  return Native.openAppDetailsSettings();
}

export async function getStorageStats() {
  if (!Native) return null;
  return Native.getStorageStats();
}

export async function scanDirectory(options = {}) {
  if (!Native) throw new Error('Native storage module is not available in this build.');
  return Native.scanDirectory(options);
}

export function cancelScan() {
  if (!Native) return;
  try {
    Native.cancelScan();
  } catch {}
}

export function addScanProgressListener(callback) {
  if (!emitter) return { remove: () => {} };
  return emitter.addListener('onScanProgress', callback);
}

export async function listFolder(path) {
  if (!Native) return [];
  return Native.listFolder(path);
}

export async function moveToQuarantine(paths) {
  if (!Native) throw new Error('Native storage module is not available in this build.');
  return Native.moveToQuarantine(paths);
}

export async function restoreFromQuarantine(quarantinePath, originalPath) {
  if (!Native) throw new Error('Native storage module is not available in this build.');
  return Native.restoreFromQuarantine(quarantinePath, originalPath);
}

export async function deletePathsPermanently(paths) {
  if (!Native) throw new Error('Native storage module is not available in this build.');
  return Native.deletePathsPermanently(paths);
}

export async function openFile(path) {
  if (!Native) throw new Error('Native storage module is not available in this build.');
  return Native.openFile(path);
}
