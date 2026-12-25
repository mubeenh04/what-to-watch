package com.mubeenh04.driveplayer

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StrictMode
import android.os.storage.StorageManager
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.text.Normalizer

private const val VLC = "org.videolan.vlc"
private val NETFLIX_APPS = listOf("com.netflix.ninja", "com.netflix.mediaclient")
private const val PLAY_REQUEST = 8731
private const val PERMISSION_REQUEST = 8732

/**
 * What the TV layout needs from Android: reading a USB drive plugged into the TV box, opening its
 * files in VLC, opening Netflix, and noticing when OK is held. It only lists folders and hands file
 * addresses to VLC: it never changes, moves or deletes a file.
 */
class DrivePlayerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Resolved when VLC closes. */
  private var playing: Promise? = null

  /** True while the focused button does something when OK is held. */
  @Volatile private var holdOn = false

  override fun definition() = ModuleDefinition {
    Name("DrivePlayer")

    Events("onHoldOk")

    /** While on, holding OK sends onHoldOk instead of pressing the button on release. */
    Function("setHoldOk") { on: Boolean ->
      holdOn = on
      if (on) appContext.currentActivity?.let { a -> a.runOnUiThread { watchKeys(a) } }
    }

    OnActivityEntersForeground {
      if (holdOn) appContext.currentActivity?.let { watchKeys(it) }
    }

    /** Opens a netflix.com address in the Netflix app (TV or phone). False if it isn't installed. */
    Function("openNetflix") { url: String -> openNetflix(url) }

    Function("isVlcInstalled") {
      try {
        context.packageManager.getPackageInfo(VLC, 0)
        true
      } catch (e: PackageManager.NameNotFoundException) {
        false
      }
    }

    Function("hasAccess") { hasAccess() }

    Function("requestAccess") { requestAccess() }

    AsyncFunction("drives") {
      drives().map { mapOf("path" to it.first.path, "label" to it.second) }
    }

    /** The file's full path on the drive, or null. Paths are relative to the drive's root. */
    AsyncFunction("find") { root: String, paths: List<String> ->
      paths.map { resolve(File(root), it)?.path }
    }

    AsyncFunction("list") { root: String, folders: List<String>, extensions: List<String>, skipFolders: List<String>, minSize: Double ->
      list(File(root), folders, extensions.toSet(), skipFolders.toSet(), minSize.toLong())
    }

    /** position in ms: 0 plays from the start, above 0 from there, below 0 lets VLC decide. */
    AsyncFunction("play") { path: String, title: String, position: Double, promise: Promise ->
      play(path, title, position.toLong(), promise)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == PLAY_REQUEST) {
        val extras = payload.data?.extras
        playing?.resolve(
          mapOf(
            "position" to number(extras?.get("extra_position")),
            "duration" to number(extras?.get("extra_duration"))
          )
        )
        playing = null
      }
    }
  }

  private fun watchKeys(activity: Activity) {
    val current = activity.window.callback
    if (current is HoldOkCallback) return
    activity.window.callback = HoldOkCallback(current, { holdOn }) { sendEvent("onHoldOk") }
  }

  private fun openNetflix(url: String): Boolean {
    val activity = appContext.throwingActivity
    for (app in NETFLIX_APPS) {
      val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(app)
      val launch = activity.packageManager.getLeanbackLaunchIntentForPackage(app)
        ?: activity.packageManager.getLaunchIntentForPackage(app)
      // The address on its own first, then aimed at Netflix's start screen, which reads it as well.
      val direct = launch?.let { Intent(it).setAction(Intent.ACTION_VIEW).setData(Uri.parse(url)) }
      for (intent in listOfNotNull(view, direct, launch)) {
        intent.putExtra("source", "30") // what Netflix's TV app expects from a launcher
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        try {
          activity.startActivity(intent)
          return true
        } catch (e: ActivityNotFoundException) {
          continue
        } catch (e: SecurityException) {
          continue
        }
      }
    }
    return false
  }

  private fun number(v: Any?): Double? = (v as? Number)?.toDouble()

  private fun hasAccess(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }

  /** Opens the settings page for this app, or the nearest one this TV has. False if there is none. */
  private fun requestAccess(): Boolean {
    val activity = appContext.throwingActivity
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      activity.requestPermissions(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), PERMISSION_REQUEST)
      return true
    }
    val app = Uri.parse("package:${context.packageName}")
    val pages = listOf(
      Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, app),
      Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
    )
    return pages.any {
      try {
        activity.startActivity(it)
        true
      } catch (e: ActivityNotFoundException) {
        false
      } catch (e: SecurityException) {
        false
      }
    }
  }

  /** Plugged-in removable drives: folder and label, e.g. /storage/1234-ABCD and "Expansion". */
  private fun drives(): List<Pair<File, String>> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val manager = context.getSystemService(Context.STORAGE_SERVICE) as StorageManager
      return manager.storageVolumes
        .filter { it.isRemovable && it.state in setOf(Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY) }
        .mapNotNull { v -> v.directory?.let { it to v.getDescription(context) } }
    }
    return File("/storage").listFiles().orEmpty()
      .filter { it.isDirectory && it.name != "emulated" && it.name != "self" }
      .map { it to it.name }
  }

  /**
   * Finds a file by the path in the database. Those paths are in composed Unicode (NFC), and a Mac
   * can write names decomposed, so a folder's names are compared after normalising when needed.
   */
  private fun resolve(root: File, path: String): File? {
    val direct = File(root, path)
    if (direct.isFile) return direct
    var at = root
    for (part in path.split("/")) {
      if (part.isEmpty() || part == "." || part == "..") return null
      val exact = File(at, part)
      at = if (exact.exists()) {
        exact
      } else {
        val name = at.list()?.firstOrNull { nfc(it) == nfc(part) } ?: return null
        File(at, name)
      }
    }
    return at.takeIf { it.isFile }
  }

  private fun nfc(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC)

  private fun list(root: File, folders: List<String>, extensions: Set<String>, skipFolders: Set<String>, minSize: Long): Map<String, Any> {
    val files = mutableListOf<Map<String, Any>>()
    val unreadable = mutableListOf<String>()
    val prefix = root.path.trimEnd('/') + "/"
    val todo = ArrayDeque(folders.map { if (it.isEmpty()) root else File(root, it) })
    while (todo.isNotEmpty()) {
      val folder = todo.removeFirst()
      val entries = folder.listFiles()
      if (entries == null) { // unplugged, or not allowed
        unreadable.add(folder.path)
        continue
      }
      for (entry in entries) {
        if (entry.name.startsWith(".")) continue // includes the ._ files macOS leaves
        if (entry.isDirectory) {
          if (entry.name.lowercase() !in skipFolders) todo.addLast(entry)
          continue
        }
        if (entry.extension.lowercase() !in extensions) continue
        val size = entry.length()
        if (size < minSize) continue
        files.add(
          mapOf(
            "path" to nfc(entry.path.removePrefix(prefix)),
            "size" to size.toDouble(),
            "modified" to entry.lastModified().toDouble()
          )
        )
      }
    }
    return mapOf("files" to files, "unreadable" to unreadable)
  }

  private fun play(path: String, title: String, position: Long, promise: Promise) {
    if (playing != null) {
      // VLC closed without telling us (Android can drop the result); forget that one.
      playing?.resolve(mapOf("position" to null, "duration" to null))
      playing = null
    }
    val activity: Activity = appContext.throwingActivity
    val intent = Intent(Intent.ACTION_VIEW)
      .setPackage(VLC)
      .setDataAndType(Uri.fromFile(File(path)), "video/*")
      .putExtra("title", title)
    if (position == 0L) intent.putExtra("from_start", true)
    if (position > 0L) intent.putExtra("from_start", false).putExtra("position", position)

    // VLC gets the real path rather than a content:// address, so it finds subtitle files next to
    // the video and remembers its own place. Android blocks file:// between apps by default; VLC
    // can already read the drive, so nothing is shared that it couldn't open itself.
    val policy = StrictMode.getVmPolicy()
    StrictMode.setVmPolicy(StrictMode.VmPolicy.Builder().build())
    try {
      playing = promise
      activity.startActivityForResult(intent, PLAY_REQUEST)
    } catch (e: ActivityNotFoundException) {
      playing = null
      promise.reject(CodedException("ERR_NO_VLC", "VLC isn't installed or can't open this file.", e))
    } finally {
      StrictMode.setVmPolicy(policy)
    }
  }
}
