package expo.modules.sidekickstorage

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.Settings
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.nio.file.Files
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class SidekickStorageModule : Module() {
  private val executor = Executors.newSingleThreadExecutor()
  private val cancelFlag = AtomicBoolean(false)

  companion object {
    private const val QUARANTINE_DIR_NAME = ".sidekick_quarantine"
    private const val PARTIAL_HASH_BYTES = 64 * 1024
    private const val PROGRESS_INTERVAL_MS = 180L
    private const val MAX_LARGEST_FILES = 100
    private const val MAX_CATEGORY_ITEMS = 500
    private const val MAX_EMPTY_FOLDERS = 300
    private const val MAX_CACHE_FOLDERS = 200
    private const val MAX_DUPLICATE_GROUPS = 100

    private val ARCHIVE_EXTS = setOf("apk", "xapk", "apkm", "apks", "zip", "rar", "7z", "tar", "gz", "tgz")
    private val DOC_IMAGE_EXTS = setOf("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "bmp")
    private val STANDARD_MEDIA_ROOTS = setOf("dcim", "pictures", "documents", "download", "downloads", "movies", "music", "podcasts", "audiobooks", "ringtones", "alarms", "notifications")
    private val CACHE_FOLDER_NAMES = setOf(".thumbnails", ".cache", "cache", "temp", "tmp", ".trash", "thumbnails", ".trashed")
    private val PROTECTED_ROOT_NAMES = setOf("android", "lost+found", ".system", "system volume information", QUARANTINE_DIR_NAME.lowercase(Locale.US))
  }

  override fun definition() = ModuleDefinition {
    Name("SidekickStorage")

    Events("onScanProgress")

    Function("hasAllFilesAccess") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        true
      }
    }

    Function("cancelScan") {
      cancelFlag.set(true)
    }

    AsyncFunction("openAllFilesAccessSettings") { promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
            data = Uri.parse("package:${ctx.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          try {
            ctx.startActivity(intent)
          } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(fallback)
          }
        } else {
          val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${ctx.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          ctx.startActivity(intent)
        }
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("SETTINGS_ERROR", e.message ?: "Could not open settings", e)
      }
    }

    AsyncFunction("openAppDetailsSettings") { promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      try {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:${ctx.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(intent)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("SETTINGS_ERROR", e.message ?: "Could not open app settings", e)
      }
    }

    AsyncFunction("getStorageStats") { promise: Promise ->
      executor.execute {
        try {
          val root = Environment.getExternalStorageDirectory()
          val stat = StatFs(root.path)
          val total = stat.totalBytes.toDouble()
          val free = stat.availableBytes.toDouble()
          val used = (total - free).coerceAtLeast(0.0)
          promise.resolve(
            mapOf(
              "totalBytes" to total,
              "freeBytes" to free,
              "usedBytes" to used,
              "rootPath" to root.absolutePath
            )
          )
        } catch (e: Exception) {
          promise.reject("STATS_ERROR", e.message ?: "Could not read storage stats", e)
        }
      }
    }

    AsyncFunction("scanDirectory") { options: Map<String, Any?>, promise: Promise ->
      cancelFlag.set(false)
      executor.execute {
        val startMs = System.currentTimeMillis()
        try {
          val rootPath = (options["rootPath"] as? String)?.takeIf { it.isNotBlank() }
            ?: Environment.getExternalStorageDirectory().absolutePath
          val root = File(rootPath)
          if (!root.exists() || !root.isDirectory) {
            promise.reject("INVALID_ROOT", "Storage root is not accessible: $rootPath", null)
            return@execute
          }

          val largeThresholdBytes = ((options["largeThresholdBytes"] as? Number)?.toLong() ?: (50L * 1024L * 1024L)).coerceAtLeast(1024L)
          val oldDownloadDays = ((options["oldDownloadDays"] as? Number)?.toInt() ?: 90).coerceAtLeast(1)
          val includeDuplicates = (options["includeDuplicates"] as? Boolean) ?: true

          @Suppress("UNCHECKED_CAST")
          val excludedRaw = (options["excludedFolders"] as? List<Any?>)?.mapNotNull { it?.toString()?.trim()?.trimEnd('/') } ?: emptyList()
          val excludedNorm = excludedRaw.map { it.lowercase(Locale.US) }.filter { it.isNotEmpty() }.toSet()

          @Suppress("UNCHECKED_CAST")
          val includedRaw = (options["includedFolders"] as? List<Any?>)?.mapNotNull { it?.toString()?.trim()?.trimEnd('/') } ?: emptyList()
          val includedNorm = includedRaw.map { it.lowercase(Locale.US) }.filter { it.isNotEmpty() }.toSet()

          val ctx = appContext.reactContext
          val ownPaths = buildSet {
            ctx?.filesDir?.absolutePath?.let { add(it.lowercase(Locale.US)) }
            ctx?.cacheDir?.absolutePath?.let { add(it.lowercase(Locale.US)) }
            ctx?.getExternalFilesDir(null)?.absolutePath?.let { add(it.lowercase(Locale.US)) }
            ctx?.externalCacheDir?.absolutePath?.let { add(it.lowercase(Locale.US)) }
            add(File(root, QUARANTINE_DIR_NAME).absolutePath.lowercase(Locale.US))
          }

          val oldCutoffMs = System.currentTimeMillis() - oldDownloadDays.toLong() * 86_400_000L
          val rootPrefix = root.absolutePath.trimEnd('/') + "/"

          var scannedFiles = 0L
          var scannedFolders = 0L
          var totalBytes = 0L
          var lastEmitMs = 0L

          val largestFiles = ArrayList<FileEntry>(MAX_LARGEST_FILES + 16)
          val oldDownloads = ArrayList<FileEntry>()
          val installersAndArchives = ArrayList<FileEntry>()
          val unexpectedMedia = ArrayList<FileEntry>()
          val emptyFolders = ArrayList<FolderEntry>()
          val cacheFolders = ArrayList<FolderEntry>()
          val sizeBuckets = HashMap<Long, ArrayList<FileEntry>>()
          val topFolderMap = HashMap<String, FolderStats>()

          fun isProtected(dir: File): Boolean {
            val abs = dir.absolutePath
            val absLower = abs.lowercase(Locale.US)
            if (ownPaths.any { absLower == it || absLower.startsWith("$it/") }) return true
            val rel = if (abs.startsWith(rootPrefix)) abs.substring(rootPrefix.length) else ""
            if (rel.isEmpty()) return false
            val parts = rel.split('/')
            val first = parts[0].lowercase(Locale.US)
            if (first in PROTECTED_ROOT_NAMES) return true
            if (first == "android" && parts.size >= 2) {
              val second = parts[1].lowercase(Locale.US)
              if (second == "data" || second == "obb") return true
            }
            if (rel.lowercase(Locale.US) in excludedNorm || absLower in excludedNorm || first in excludedNorm) return true
            return false
          }

          fun looksLikeAppFolder(name: String, relPath: String): Boolean {
            val lower = name.lowercase(Locale.US)
            if (lower.startsWith("com.") || lower.startsWith("org.") || lower.startsWith("net.") || lower.startsWith("io.")) return true
            if (lower == "android" || lower == "whatsapp" || lower == "telegram" || lower == "tencent" || lower == "miui" || lower == "coloros") return true
            if (relPath.lowercase(Locale.US).contains("/com.") || relPath.lowercase(Locale.US).contains("/org.")) return true
            return false
          }

          fun isSymlink(file: File): Boolean {
            return try {
              if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Files.isSymbolicLink(file.toPath())
              } else {
                val canon = file.canonicalFile
                canon.absolutePath != file.absolutePath
              }
            } catch (_: Exception) {
              true
            }
          }

          fun emitProgress(currentPath: String, force: Boolean = false) {
            val now = System.currentTimeMillis()
            if (force || now - lastEmitMs >= PROGRESS_INTERVAL_MS) {
              lastEmitMs = now
              try {
                sendEvent(
                  "onScanProgress",
                  mapOf(
                    "phase" to "scanning",
                    "scannedFiles" to scannedFiles.toDouble(),
                    "scannedFolders" to scannedFolders.toDouble(),
                    "totalBytes" to totalBytes.toDouble(),
                    "currentPath" to currentPath
                  )
                )
              } catch (_: Exception) {
                // Ignore event errors if listener detached
              }
            }
          }

          fun walkDir(dir: File, topFolderName: String?, depth: Int): Pair<Long, Long> {
            if (cancelFlag.get()) return Pair(0L, 0L)
            if (isSymlink(dir)) return Pair(0L, 0L)
            if (dir != root && isProtected(dir)) return Pair(0L, 0L)

            val children = try {
              dir.listFiles()
            } catch (_: Exception) {
              null
            } ?: return Pair(0L, 0L)

            scannedFolders++
            var dirBytes = 0L
            var dirFiles = 0L
            var hasVisibleChild = false

            val absDir = dir.absolutePath
            val relDir = if (absDir.startsWith(rootPrefix)) absDir.substring(rootPrefix.length) else ""
            val relDirLower = relDir.lowercase(Locale.US)
            val isInDownload = relDirLower == "download" || relDirLower.startsWith("download/") ||
              relDirLower == "downloads" || relDirLower.startsWith("downloads/")
            val topLower = (topFolderName ?: "").lowercase(Locale.US)
            val isOutsideStandard = topFolderName != null && topLower !in STANDARD_MEDIA_ROOTS

            for (child in children) {
              if (cancelFlag.get()) break
              val childName = child.name
              if (childName == "." || childName == "..") continue

              if (depth == 0 && includedNorm.isNotEmpty()) {
                val lowerName = childName.lowercase(Locale.US)
                if (lowerName !in includedNorm && child.absolutePath.lowercase(Locale.US) !in includedNorm) {
                  continue
                }
              }

              if (child.isDirectory) {
                if (isProtected(child) || isSymlink(child)) continue
                val childTop = topFolderName ?: childName
                val (subBytes, subFiles) = walkDir(child, childTop, depth + 1)
                dirBytes += subBytes
                dirFiles += subFiles
                hasVisibleChild = true

                if (depth == 0) {
                  val stats = topFolderMap.getOrPut(child.absolutePath) {
                    FolderStats(child.absolutePath, childName, 0L, 0L, 0L, looksLikeAppFolder(childName, childName))
                  }
                  stats.size += subBytes
                  stats.fileCount += subFiles
                  stats.folderCount += 1
                } else if (topFolderName != null) {
                  val topFile = File(root, topFolderName)
                  val stats = topFolderMap.getOrPut(topFile.absolutePath) {
                    FolderStats(topFile.absolutePath, topFolderName, 0L, 0L, 0L, looksLikeAppFolder(topFolderName, topFolderName))
                  }
                  stats.folderCount += 1
                }
              } else if (child.isFile) {
                hasVisibleChild = true
                val size = try { child.length() } catch (_: Exception) { 0L }
                val mod = try { child.lastModified() } catch (_: Exception) { 0L }
                val ext = childName.substringAfterLast('.', "").lowercase(Locale.US)
                val absPath = child.absolutePath
                val relPath = if (absPath.startsWith(rootPrefix)) absPath.substring(rootPrefix.length) else childName
                val isAppLike = looksLikeAppFolder(child.parentFile?.name ?: "", relPath)

                scannedFiles++
                totalBytes += size
                dirBytes += size
                dirFiles++

                val entry = FileEntry(absPath, relPath, childName, size, mod, ext, isAppLike)

                if (size >= largeThresholdBytes) {
                  largestFiles.add(entry)
                  if (largestFiles.size > MAX_LARGEST_FILES + 40) {
                    largestFiles.sortByDescending { it.size }
                    while (largestFiles.size > MAX_LARGEST_FILES) {
                      largestFiles.removeAt(largestFiles.lastIndex)
                    }
                  }
                }

                if (isInDownload && size > 0L && mod in 1 until oldCutoffMs && oldDownloads.size < MAX_CATEGORY_ITEMS) {
                  oldDownloads.add(entry)
                }

                if (ext in ARCHIVE_EXTS && size > 0L && installersAndArchives.size < MAX_CATEGORY_ITEMS) {
                  installersAndArchives.add(entry)
                }

                if (ext in DOC_IMAGE_EXTS && size > 0L && unexpectedMedia.size < MAX_CATEGORY_ITEMS) {
                  val parentName = child.parentFile?.name ?: ""
                  val isUnexpected = isOutsideStandard && (depth >= 2 || isAppLike || parentName.startsWith(".") || relDirLower.contains("/."))
                  if (isUnexpected) {
                    unexpectedMedia.add(entry)
                  }
                }

                if (includeDuplicates && size > 0L) {
                  sizeBuckets.getOrPut(size) { ArrayList(2) }.add(entry)
                }

                emitProgress(relPath)
              }
            }

            if (dir != root) {
              val dirNameLower = dir.name.lowercase(Locale.US)
              if (dirNameLower in CACHE_FOLDER_NAMES && dirBytes > 0L && cacheFolders.size < MAX_CACHE_FOLDERS) {
                cacheFolders.add(
                  FolderEntry(
                    path = absDir,
                    relPath = relDir,
                    name = dir.name,
                    size = dirBytes,
                    fileCount = dirFiles,
                    modifiedAt = try { dir.lastModified() } catch (_: Exception) { 0L },
                    looksLikeApp = looksLikeAppFolder(dir.name, relDir)
                  )
                )
              } else if (!hasVisibleChild && children.isEmpty() && emptyFolders.size < MAX_EMPTY_FOLDERS) {
                emptyFolders.add(
                  FolderEntry(
                    path = absDir,
                    relPath = relDir,
                    name = dir.name,
                    size = 0L,
                    fileCount = 0L,
                    modifiedAt = try { dir.lastModified() } catch (_: Exception) { 0L },
                    looksLikeApp = looksLikeAppFolder(dir.name, relDir)
                  )
                )
              }
            }

            return Pair(dirBytes, dirFiles)
          }

          walkDir(root, null, 0)
          emitProgress("Finalizing...", force = true)

          // Sort largest files
          largestFiles.sortByDescending { it.size }
          if (largestFiles.size > MAX_LARGEST_FILES) {
            largestFiles.subList(MAX_LARGEST_FILES, largestFiles.size).clear()
          }
          oldDownloads.sortByDescending { it.size }
          installersAndArchives.sortByDescending { it.size }
          unexpectedMedia.sortByDescending { it.size }
          cacheFolders.sortByDescending { it.size }

          val topFolders = topFolderMap.values.sortedByDescending { it.size }

          // Duplicates: size -> partial 64KB start+end SHA-256 -> full SHA-256
          val duplicateGroups = ArrayList<Map<String, Any>>()
          if (includeDuplicates && !cancelFlag.get()) {
            try {
              sendEvent(
                "onScanProgress",
                mapOf(
                  "phase" to "hashing",
                  "scannedFiles" to scannedFiles.toDouble(),
                  "scannedFolders" to scannedFolders.toDouble(),
                  "totalBytes" to totalBytes.toDouble(),
                  "currentPath" to "Checking duplicates..."
                )
              )
            } catch (_: Exception) {
            }

            val candidates = sizeBuckets.entries
              .filter { it.value.size >= 2 && it.key > 0L }
              .sortedByDescending { it.key * (it.value.size - 1) }

            for ((size, group) in candidates) {
              if (cancelFlag.get() || duplicateGroups.size >= MAX_DUPLICATE_GROUPS) break
              val byPartial = HashMap<String, ArrayList<FileEntry>>()
              for (entry in group) {
                if (cancelFlag.get()) break
                val ph = hashPartial(File(entry.path), size) ?: continue
                byPartial.getOrPut(ph) { ArrayList(2) }.add(entry)
              }

              for ((_, partialGroup) in byPartial) {
                if (partialGroup.size < 2 || cancelFlag.get() || duplicateGroups.size >= MAX_DUPLICATE_GROUPS) continue
                val byFull = HashMap<String, ArrayList<FileEntry>>()
                for (entry in partialGroup) {
                  if (cancelFlag.get()) break
                  val fh = hashFull(File(entry.path)) ?: continue
                  byFull.getOrPut(fh) { ArrayList(2) }.add(entry)
                }

                for ((fullHash, exactGroup) in byFull) {
                  if (exactGroup.size < 2) continue
                  duplicateGroups.add(
                    mapOf(
                      "hash" to fullHash.take(16),
                      "size" to size.toDouble(),
                      "wastedBytes" to (size * (exactGroup.size - 1)).toDouble(),
                      "files" to exactGroup.map { it.toMap() }
                    )
                  )
                }
              }
            }
          }

          val elapsedMs = System.currentTimeMillis() - startMs
          promise.resolve(
            mapOf(
              "cancelled" to cancelFlag.get(),
              "scannedFiles" to scannedFiles.toDouble(),
              "scannedFolders" to scannedFolders.toDouble(),
              "totalBytes" to totalBytes.toDouble(),
              "elapsedMs" to elapsedMs.toDouble(),
              "largestFiles" to largestFiles.map { it.toMap() },
              "oldDownloads" to oldDownloads.map { it.toMap() },
              "installersAndArchives" to installersAndArchives.map { it.toMap() },
              "unexpectedMedia" to unexpectedMedia.map { it.toMap() },
              "duplicates" to duplicateGroups,
              "emptyFolders" to emptyFolders.map { it.toMap() },
              "cacheFolders" to cacheFolders.map { it.toMap() },
              "topFolders" to topFolders.map { it.toMap() }
            )
          )
        } catch (e: Exception) {
          promise.reject("SCAN_ERROR", e.message ?: "Scan failed", e)
        }
      }
    }

    AsyncFunction("listFolder") { path: String, promise: Promise ->
      executor.execute {
        try {
          val dir = File(path)
          if (!dir.exists() || !dir.isDirectory) {
            promise.resolve(emptyList<Map<String, Any>>())
            return@execute
          }
          val children = dir.listFiles() ?: emptyArray()
          val items = children.mapNotNull { f ->
            try {
              val isDir = f.isDirectory
              val name = f.name
              if (name == QUARANTINE_DIR_NAME) return@mapNotNull null
              val lower = name.lowercase(Locale.US)
              val isApp = lower.startsWith("com.") || lower.startsWith("org.") || lower.startsWith("net.")
              val size = if (isDir) -1L else f.length()
              mapOf(
                "path" to f.absolutePath,
                "name" to name,
                "isDirectory" to isDir,
                "size" to size.toDouble(),
                "modifiedAt" to f.lastModified().toDouble(),
                "extension" to (if (isDir) "" else name.substringAfterLast('.', "").lowercase(Locale.US)),
                "looksLikeApp" to isApp
              )
            } catch (_: Exception) {
              null
            }
          }.sortedWith(compareByDescending<Map<String, Any>> { it["isDirectory"] as Boolean }.thenByDescending { it["size"] as Double }.thenBy { (it["name"] as String).lowercase(Locale.US) })
          promise.resolve(items)
        } catch (e: Exception) {
          promise.reject("LIST_ERROR", e.message ?: "Could not list folder", e)
        }
      }
    }

    AsyncFunction("moveToQuarantine") { paths: List<String>, promise: Promise ->
      executor.execute {
        try {
          val root = Environment.getExternalStorageDirectory()
          val qDir = File(root, QUARANTINE_DIR_NAME)
          if (!qDir.exists()) {
            qDir.mkdirs()
          }
          val nomedia = File(qDir, ".nomedia")
          if (!nomedia.exists()) {
            try { nomedia.createNewFile() } catch (_: Exception) {}
          }

          val results = ArrayList<Map<String, Any?>>()
          val rootCanon = try { root.canonicalPath } catch (_: Exception) { root.absolutePath }

          for (rawPath in paths) {
            val src = File(rawPath)
            if (!src.exists()) {
              results.add(
                mapOf(
                  "originalPath" to rawPath,
                  "quarantinePath" to null,
                  "size" to 0.0,
                  "moved" to false,
                  "crossVolume" to false,
                  "error" to "File not found"
                )
              )
              continue
            }

            val size = computeSize(src)
            val srcCanon = try { src.canonicalPath } catch (_: Exception) { src.absolutePath }
            val sameVolume = srcCanon.startsWith(rootCanon)
            if (!sameVolume) {
              results.add(
                mapOf(
                  "originalPath" to rawPath,
                  "quarantinePath" to null,
                  "size" to size.toDouble(),
                  "moved" to false,
                  "crossVolume" to true,
                  "error" to "File is on a different storage volume"
                )
              )
              continue
            }

            val safeName = "${UUID.randomUUID().toString().take(8)}_${src.name}"
            val dest = File(qDir, safeName)
            val ok = try {
              src.renameTo(dest)
            } catch (_: Exception) {
              false
            }
            if (ok) {
              results.add(
                mapOf(
                  "originalPath" to rawPath,
                  "quarantinePath" to dest.absolutePath,
                  "size" to size.toDouble(),
                  "moved" to true,
                  "crossVolume" to false,
                  "error" to null
                )
              )
            } else {
              results.add(
                mapOf(
                  "originalPath" to rawPath,
                  "quarantinePath" to null,
                  "size" to size.toDouble(),
                  "moved" to false,
                  "crossVolume" to true,
                  "error" to "Could not rename into quarantine"
                )
              )
            }
          }
          promise.resolve(results)
        } catch (e: Exception) {
          promise.reject("QUARANTINE_ERROR", e.message ?: "Move to quarantine failed", e)
        }
      }
    }

    AsyncFunction("restoreFromQuarantine") { quarantinePath: String, originalPath: String, promise: Promise ->
      executor.execute {
        try {
          val src = File(quarantinePath)
          if (!src.exists()) {
            promise.resolve(mapOf("restored" to false, "restoredPath" to null, "error" to "Quarantined file no longer exists"))
            return@execute
          }
          var dest = File(originalPath)
          val parent = dest.parentFile
          if (parent != null && !parent.exists()) {
            parent.mkdirs()
          }
          if (dest.exists()) {
            val base = dest.nameWithoutExtension
            val ext = dest.extension
            var idx = 1
            while (dest.exists() && idx < 100) {
              val candidateName = if (ext.isNotEmpty()) "${base}_restored_$idx.$ext" else "${base}_restored_$idx"
              dest = File(parent, candidateName)
              idx++
            }
          }
          val ok = try { src.renameTo(dest) } catch (_: Exception) { false }
          if (ok) {
            promise.resolve(mapOf("restored" to true, "restoredPath" to dest.absolutePath, "error" to null))
          } else {
            promise.resolve(mapOf("restored" to false, "restoredPath" to null, "error" to "Could not restore file to original path"))
          }
        } catch (e: Exception) {
          promise.resolve(mapOf("restored" to false, "restoredPath" to null, "error" to (e.message ?: "Restore failed")))
        }
      }
    }

    AsyncFunction("deletePathsPermanently") { paths: List<String>, promise: Promise ->
      executor.execute {
        var deletedCount = 0
        var freedBytes = 0L
        val errors = ArrayList<String>()
        for (rawPath in paths) {
          try {
            val f = File(rawPath)
            if (!f.exists()) continue
            val size = computeSize(f)
            val ok = if (f.isDirectory) f.deleteRecursively() else f.delete()
            if (ok) {
              deletedCount++
              freedBytes += size
            } else {
              errors.add("Could not delete: ${f.name}")
            }
          } catch (e: Exception) {
            errors.add(e.message ?: "Failed to delete $rawPath")
          }
        }
        promise.resolve(
          mapOf(
            "deletedCount" to deletedCount,
            "freedBytes" to freedBytes.toDouble(),
            "errors" to errors
          )
        )
      }
    }

    AsyncFunction("openFile") { path: String, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      try {
        val file = File(path)
        if (!file.exists()) {
          promise.reject("NOT_FOUND", "File does not exist", null)
          return@AsyncFunction
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.sidekick.fileprovider", file)
        val ext = file.extension.lowercase(Locale.US)
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "*/*"
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, mime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(Intent.createChooser(intent, "Open with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("OPEN_ERROR", e.message ?: "No app can open this file", e)
      }
    }
  }

  private fun computeSize(file: File): Long {
    if (!file.exists()) return 0L
    if (file.isFile) return try { file.length() } catch (_: Exception) { 0L }
    var sum = 0L
    val stack = ArrayDeque<File>()
    stack.add(file)
    while (stack.isNotEmpty()) {
      val cur = stack.removeLast()
      val kids = try { cur.listFiles() } catch (_: Exception) { null } ?: continue
      for (k in kids) {
        if (k.isDirectory) stack.add(k)
        else sum += try { k.length() } catch (_: Exception) { 0L }
      }
    }
    return sum
  }

  private fun hashPartial(file: File, size: Long): String? {
    return try {
      val md = MessageDigest.getInstance("SHA-256")
      val buf = ByteArray(PARTIAL_HASH_BYTES)
      RandomAccessFile(file, "r").use { raf ->
        val firstRead = raf.read(buf, 0, minOf(PARTIAL_HASH_BYTES.toLong(), size).toInt())
        if (firstRead > 0) md.update(buf, 0, firstRead)
        if (size > PARTIAL_HASH_BYTES) {
          val seekPos = (size - PARTIAL_HASH_BYTES).coerceAtLeast(PARTIAL_HASH_BYTES.toLong())
          raf.seek(seekPos)
          val lastRead = raf.read(buf, 0, PARTIAL_HASH_BYTES)
          if (lastRead > 0) md.update(buf, 0, lastRead)
        }
      }
      md.digest().joinToString("") { "%02x".format(it) }
    } catch (_: Exception) {
      null
    }
  }

  private fun hashFull(file: File): String? {
    return try {
      val md = MessageDigest.getInstance("SHA-256")
      val buf = ByteArray(64 * 1024)
      FileInputStream(file).use { fis ->
        while (true) {
          if (cancelFlag.get()) return null
          val read = fis.read(buf)
          if (read <= 0) break
          md.update(buf, 0, read)
        }
      }
      md.digest().joinToString("") { "%02x".format(it) }
    } catch (_: Exception) {
      null
    }
  }

  private data class FileEntry(
    val path: String,
    val relPath: String,
    val name: String,
    val size: Long,
    val modifiedAt: Long,
    val extension: String,
    val looksLikeApp: Boolean
  ) {
    fun toMap(): Map<String, Any> = mapOf(
      "path" to path,
      "relPath" to relPath,
      "name" to name,
      "size" to size.toDouble(),
      "modifiedAt" to modifiedAt.toDouble(),
      "extension" to extension,
      "looksLikeApp" to looksLikeApp
    )
  }

  private data class FolderEntry(
    val path: String,
    val relPath: String,
    val name: String,
    val size: Long,
    val fileCount: Long,
    val modifiedAt: Long,
    val looksLikeApp: Boolean
  ) {
    fun toMap(): Map<String, Any> = mapOf(
      "path" to path,
      "relPath" to relPath,
      "name" to name,
      "size" to size.toDouble(),
      "fileCount" to fileCount.toDouble(),
      "modifiedAt" to modifiedAt.toDouble(),
      "looksLikeApp" to looksLikeApp
    )
  }

  private data class FolderStats(
    val path: String,
    val name: String,
    var size: Long,
    var fileCount: Long,
    var folderCount: Long,
    val looksLikeApp: Boolean
  ) {
    fun toMap(): Map<String, Any> = mapOf(
      "path" to path,
      "name" to name,
      "size" to size.toDouble(),
      "fileCount" to fileCount.toDouble(),
      "folderCount" to folderCount.toDouble(),
      "looksLikeApp" to looksLikeApp
    )
  }
}
