package com.astrochat.kundli

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.StatFs
import com.facebook.fbreact.specs.NativePlayAiDeliverySpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.android.play.core.aipacks.AiPackManager
import com.google.android.play.core.aipacks.AiPackManagerFactory
import com.google.android.play.core.aipacks.AiPackState
import com.google.android.play.core.aipacks.AiPackStateUpdateListener
import com.google.android.play.core.aipacks.model.AiPackStatus
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

@ReactModule(name = PlayAiDeliveryModule.NAME)
class PlayAiDeliveryModule(
  private val reactContext: ReactApplicationContext,
) : NativePlayAiDeliverySpec(reactContext) {

  companion object {
    const val NAME = "PlayAiDelivery"
  }

  private val aiPackManager: AiPackManager by lazy {
    AiPackManagerFactory.getInstance(reactContext.applicationContext)
  }

  private val updateListener = AiPackStateUpdateListener { state ->
    val payload = stateToMap(state)
    if (reactContext.hasActiveReactInstance()) {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("onAiPackStateUpdate", payload)
    }
  }

  @Volatile
  private var listenerRegistered = false

  private val devDownloadCancelled = AtomicBoolean(false)
  private val devDownloadRunning = AtomicBoolean(false)

  private fun isSafeModelFilename(filename: String): Boolean {
    return filename.isNotEmpty() &&
      filename != "." &&
      filename != ".." &&
      !filename.contains("/") &&
      !filename.contains("\\")
  }

  private fun isWifiConnectedNow(): Boolean {
    return try {
      val cm = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        ?: return false
      val active = cm.activeNetwork ?: return false
      val caps = cm.getNetworkCapabilities(active) ?: return false
      caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    } catch (_: Exception) {
      false
    }
  }

  private fun emitRawPackState(
    packName: String,
    status: Int,
    bytesDownloaded: Long,
    totalBytes: Long,
    pct: Int,
    errorCode: Int,
    assetsPath: String?,
  ) {
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap()
    map.putString("packName", packName)
    map.putInt("status", status)
    map.putDouble("bytesDownloaded", bytesDownloaded.toDouble())
    map.putDouble("totalBytesToDownload", totalBytes.toDouble())
    map.putInt("transferProgressPercentage", pct)
    map.putInt("errorCode", errorCode)
    if (assetsPath != null) {
      map.putString("assetsPath", assetsPath)
    } else {
      map.putNull("assetsPath")
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("onAiPackStateUpdate", map)
  }

  private fun buildStateMap(
    packName: String,
    status: Int,
    bytesDownloaded: Long,
    totalBytes: Long,
    pct: Int,
    errorCode: Int,
    assetsPath: String?,
  ): WritableMap {
    val map = Arguments.createMap()
    map.putString("packName", packName)
    map.putInt("status", status)
    map.putDouble("bytesDownloaded", bytesDownloaded.toDouble())
    map.putDouble("totalBytesToDownload", totalBytes.toDouble())
    map.putInt("transferProgressPercentage", pct)
    map.putInt("errorCode", errorCode)
    if (assetsPath != null) {
      map.putString("assetsPath", assetsPath)
    } else {
      map.putNull("assetsPath")
    }
    return map
  }

  override fun getName(): String = NAME

  override fun checkLocalDevModel(filename: String): WritableMap {
    val map = Arguments.createMap()
    if (filename.isEmpty() ||
      filename == "." ||
      filename == ".." ||
      filename.contains("/") ||
      filename.contains("\\")
    ) {
      map.putBoolean("exists", false)
      map.putNull("path")
      map.putDouble("byteSize", 0.0)
      map.putBoolean("validHeader", false)
      return map
    }

    val modelFile = File(File(reactContext.filesDir, "models"), filename)
    if (!modelFile.exists() || !modelFile.isFile) {
      map.putBoolean("exists", false)
      map.putNull("path")
      map.putDouble("byteSize", 0.0)
      map.putBoolean("validHeader", false)
      return map
    }

    val byteSize = modelFile.length()
    var validHeader = false
    try {
      RandomAccessFile(modelFile, "r").use { raf ->
        if (raf.length() >= 8L) {
          val hdr = ByteArray(8)
          val read = raf.read(hdr)
          if (read == 8 &&
            hdr[0] == 'G'.code.toByte() &&
            hdr[1] == 'G'.code.toByte() &&
            hdr[2] == 'U'.code.toByte() &&
            hdr[3] == 'F'.code.toByte()
          ) {
            val ver = (hdr[4].toInt() and 0xFF) or
              ((hdr[5].toInt() and 0xFF) shl 8) or
              ((hdr[6].toInt() and 0xFF) shl 16) or
              ((hdr[7].toInt() and 0xFF) shl 24)
            validHeader = byteSize > 0L && ver in 2..10
          }
        }
      }
    } catch (_: Exception) {
      validHeader = false
    }

    map.putBoolean("exists", true)
    map.putString("path", modelFile.absolutePath)
    map.putDouble("byteSize", byteSize.toDouble())
    map.putBoolean("validHeader", validHeader)
    return map
  }

  override fun checkAvailableStorageBytes(promise: Promise) {
    try {
      val stat = StatFs(reactContext.filesDir.absolutePath)
      promise.resolve(stat.availableBytes.toDouble())
    } catch (ex: Exception) {
      promise.reject("STORAGE_CHECK_ERROR", ex.message, ex)
    }
  }

  override fun verifyModelFile(
    filePath: String,
    expectedByteSize: Double,
    expectedSha256: String,
    promise: Promise,
  ) {
    Thread {
      val out = Arguments.createMap()
      try {
        val target = File(filePath)
        if (!target.exists() || !target.isFile) {
          out.putBoolean("valid", false)
          out.putString("reason", "FILE_NOT_FOUND")
          out.putDouble("byteSize", 0.0)
          out.putBoolean("validHeader", false)
          promise.resolve(out)
          return@Thread
        }

        val byteSize = target.length()
        out.putDouble("byteSize", byteSize.toDouble())

        var validHeader = false
        RandomAccessFile(target, "r").use { raf ->
          if (raf.length() >= 8L) {
            val hdr = ByteArray(8)
            val read = raf.read(hdr)
            if (read == 8 &&
              hdr[0] == 'G'.code.toByte() &&
              hdr[1] == 'G'.code.toByte() &&
              hdr[2] == 'U'.code.toByte() &&
              hdr[3] == 'F'.code.toByte()
            ) {
              val ver = (hdr[4].toInt() and 0xFF) or
                ((hdr[5].toInt() and 0xFF) shl 8) or
                ((hdr[6].toInt() and 0xFF) shl 16) or
                ((hdr[7].toInt() and 0xFF) shl 24)
              validHeader = byteSize > 0L && ver in 2..10
            }
          }
        }
        out.putBoolean("validHeader", validHeader)

        if (!validHeader) {
          out.putBoolean("valid", false)
          out.putString("reason", "INVALID_GGUF_HEADER")
          promise.resolve(out)
          return@Thread
        }

        val expectedSizeLong = expectedByteSize.toLong()
        if (expectedSizeLong > 0L && byteSize != expectedSizeLong) {
          out.putBoolean("valid", false)
          out.putString("reason", "MODEL_BYTE_SIZE_MISMATCH")
          promise.resolve(out)
          return@Thread
        }

        val wantSha = expectedSha256.trim().lowercase()
        if (wantSha.isNotEmpty()) {
          val digest = MessageDigest.getInstance("SHA-256")
          val buf = ByteArray(65536)
          FileInputStream(target).use { fis ->
            while (true) {
              val n = fis.read(buf)
              if (n <= 0) break
              digest.update(buf, 0, n)
            }
          }
          val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
          if (actualSha != wantSha) {
            out.putBoolean("valid", false)
            out.putString("reason", "MODEL_SHA256_MISMATCH")
            promise.resolve(out)
            return@Thread
          }
        }

        out.putBoolean("valid", true)
        out.putString("reason", "OK")
        promise.resolve(out)
      } catch (ex: Exception) {
        out.putBoolean("valid", false)
        out.putString("reason", ex.message ?: "VERIFY_ERROR")
        out.putDouble("byteSize", 0.0)
        out.putBoolean("validHeader", false)
        promise.resolve(out)
      }
    }.start()
  }

  override fun getPackState(packName: String, promise: Promise) {
    try {
      aiPackManager
        .getPackStates(listOf(packName))
        .addOnSuccessListener { states ->
          val st = states.packStates()[packName]
          if (st != null) {
            promise.resolve(stateToMap(st))
          } else {
            val map = Arguments.createMap()
            map.putString("packName", packName)
            map.putInt("status", AiPackStatus.NOT_INSTALLED)
            map.putDouble("bytesDownloaded", 0.0)
            map.putDouble("totalBytesToDownload", states.totalBytes().toDouble())
            map.putInt("transferProgressPercentage", 0)
            map.putInt("errorCode", 0)
            val loc = aiPackManager.getPackLocation(packName)
            if (loc?.assetsPath() != null) {
              map.putString("assetsPath", loc.assetsPath())
            } else {
              map.putNull("assetsPath")
            }
            promise.resolve(map)
          }
        }
        .addOnFailureListener { err ->
          val map = Arguments.createMap()
          map.putString("packName", packName)
          map.putInt("status", AiPackStatus.UNKNOWN)
          map.putDouble("bytesDownloaded", 0.0)
          map.putDouble("totalBytesToDownload", 0.0)
          map.putInt("transferProgressPercentage", 0)
          map.putInt("errorCode", -1)
          map.putNull("assetsPath")
          promise.resolve(map)
        }
    } catch (ex: Exception) {
      promise.reject("PLAY_AI_STATE_ERROR", ex.message, ex)
    }
  }

  override fun fetchPack(packName: String, promise: Promise) {
    try {
      if (!listenerRegistered) {
        aiPackManager.registerListener(updateListener)
        listenerRegistered = true
      }
      aiPackManager
        .fetch(listOf(packName))
        .addOnSuccessListener { states ->
          val st = states.packStates()[packName]
          if (st != null) {
            promise.resolve(stateToMap(st))
          } else {
            val map = Arguments.createMap()
            map.putString("packName", packName)
            map.putInt("status", AiPackStatus.PENDING)
            map.putDouble("bytesDownloaded", 0.0)
            map.putDouble("totalBytesToDownload", states.totalBytes().toDouble())
            map.putInt("transferProgressPercentage", 0)
            map.putInt("errorCode", 0)
            map.putNull("assetsPath")
            promise.resolve(map)
          }
        }
        .addOnFailureListener { err ->
          promise.reject("PLAY_AI_FETCH_ERROR", err.message, err)
        }
    } catch (ex: Exception) {
      promise.reject("PLAY_AI_FETCH_ERROR", ex.message, ex)
    }
  }

  override fun requestConfirmation(packName: String, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity !is MainActivity) {
      promise.resolve(false)
      return
    }
    activity.launchAiPackConfirmation(aiPackManager) { accepted ->
      promise.resolve(accepted)
    }
  }

  override fun cancelFetch(packName: String) {
    try {
      aiPackManager.cancel(listOf(packName))
    } catch (_: Exception) {
      // Ignore cancel errors
    }
  }

  override fun isWifiConnected(promise: Promise) {
    promise.resolve(isWifiConnectedNow())
  }

  override fun cancelDevInternetDownload() {
    devDownloadCancelled.set(true)
  }

  override fun startDevInternetDownload(
    url: String,
    filename: String,
    expectedByteSize: Double,
    expectedSha256: String,
    wifiOnly: Boolean,
    promise: Promise,
  ) {
    if (!isSafeModelFilename(filename) || !url.startsWith("https://")) {
      promise.resolve(
        buildStateMap("ai-pack-llm", AiPackStatus.FAILED, 0L, expectedByteSize.toLong(), 0, -1, null),
      )
      return
    }

    val expectedLong = expectedByteSize.toLong().coerceAtLeast(1L)
    if (wifiOnly && !isWifiConnectedNow()) {
      emitRawPackState("ai-pack-llm", AiPackStatus.WAITING_FOR_WIFI, 0L, expectedLong, 0, 0, null)
      promise.resolve(
        buildStateMap("ai-pack-llm", AiPackStatus.WAITING_FOR_WIFI, 0L, expectedLong, 0, 0, null),
      )
      return
    }

    if (!devDownloadRunning.compareAndSet(false, true)) {
      promise.resolve(
        buildStateMap("ai-pack-llm", AiPackStatus.DOWNLOADING, 0L, expectedLong, 0, 0, null),
      )
      return
    }

    devDownloadCancelled.set(false)
    emitRawPackState("ai-pack-llm", AiPackStatus.PENDING, 0L, expectedLong, 0, 0, null)
    promise.resolve(
      buildStateMap("ai-pack-llm", AiPackStatus.DOWNLOADING, 0L, expectedLong, 0, 0, null),
    )

    Thread {
      val modelsDir = File(reactContext.filesDir, "models")
      val finalFile = File(modelsDir, filename)
      val tmpFile = File(modelsDir, "$filename.download_tmp")
      var conn: HttpURLConnection? = null
      try {
        if (!modelsDir.exists()) {
          modelsDir.mkdirs()
        }
        if (tmpFile.exists()) {
          tmpFile.delete()
        }

        var currentUrl = url
        var redirects = 0
        while (redirects < 6) {
          if (devDownloadCancelled.get()) break
          val nextConn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 15000
            readTimeout = 30000
            setRequestProperty("User-Agent", "AstroChat-DevSim/1.0")
          }
          val code = nextConn.responseCode
          if (code in 301..303 || code == 307 || code == 308) {
            val loc = nextConn.getHeaderField("Location")
            nextConn.disconnect()
            if (loc.isNullOrBlank()) {
              throw IllegalStateException("Redirect missing Location header")
            }
            currentUrl = URL(URL(currentUrl), loc).toString()
            redirects++
            continue
          }
          conn = nextConn
          break
        }

        val activeConn = conn ?: throw IllegalStateException("Too many redirects")
        if (devDownloadCancelled.get()) {
          tmpFile.delete()
          emitRawPackState("ai-pack-llm", AiPackStatus.CANCELED, 0L, expectedLong, 0, 0, null)
          return@Thread
        }

        val statusCode = activeConn.responseCode
        if (statusCode !in 200..299) {
          throw IllegalStateException("HTTP $statusCode")
        }

        val contentLen = activeConn.contentLengthLong
        val totalBytes = if (contentLen > 0L) contentLen else expectedLong
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(65536)
        var downloaded = 0L
        var lastEmitMs = 0L
        var lastPct = -1

        activeConn.inputStream.use { input ->
          FileOutputStream(tmpFile).use { output ->
            while (true) {
              if (devDownloadCancelled.get()) {
                tmpFile.delete()
                emitRawPackState("ai-pack-llm", AiPackStatus.CANCELED, downloaded, totalBytes, lastPct.coerceAtLeast(0), 0, null)
                return@Thread
              }
              if (wifiOnly && !isWifiConnectedNow()) {
                tmpFile.delete()
                emitRawPackState("ai-pack-llm", AiPackStatus.WAITING_FOR_WIFI, downloaded, totalBytes, lastPct.coerceAtLeast(0), 0, null)
                return@Thread
              }
              val read = input.read(buf)
              if (read <= 0) break
              output.write(buf, 0, read)
              digest.update(buf, 0, read)
              downloaded += read
              val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
              val now = System.currentTimeMillis()
              if (pct != lastPct || now - lastEmitMs >= 250L) {
                lastPct = pct
                lastEmitMs = now
                emitRawPackState("ai-pack-llm", AiPackStatus.DOWNLOADING, downloaded, totalBytes, pct, 0, null)
              }
            }
          }
        }

        // Verification stage
        emitRawPackState("ai-pack-llm", AiPackStatus.TRANSFERRING, downloaded, totalBytes, 100, 0, null)

        val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
        val wantSha = expectedSha256.trim().lowercase()
        val sizeOk = downloaded > 0L && (expectedLong <= 1L || downloaded == expectedLong)
        val shaOk = wantSha.isEmpty() || actualSha == wantSha
        if (!sizeOk || !shaOk) {
          tmpFile.delete()
          emitRawPackState("ai-pack-llm", AiPackStatus.FAILED, downloaded, totalBytes, 0, -2, null)
          return@Thread
        }

        if (finalFile.exists()) {
          finalFile.delete()
        }
        if (!tmpFile.renameTo(finalFile)) {
          tmpFile.copyTo(finalFile, overwrite = true)
          tmpFile.delete()
        }

        emitRawPackState(
          "ai-pack-llm",
          AiPackStatus.COMPLETED,
          downloaded,
          totalBytes,
          100,
          0,
          modelsDir.absolutePath,
        )
      } catch (_: Exception) {
        tmpFile.delete()
        if (devDownloadCancelled.get()) {
          emitRawPackState("ai-pack-llm", AiPackStatus.CANCELED, 0L, expectedLong, 0, 0, null)
        } else {
          emitRawPackState("ai-pack-llm", AiPackStatus.FAILED, 0L, expectedLong, 0, -1, null)
        }
      } finally {
        conn?.disconnect()
        devDownloadRunning.set(false)
      }
    }.start()
  }

  override fun addListener(eventName: String) {
    if (!listenerRegistered) {
      try {
        aiPackManager.registerListener(updateListener)
        listenerRegistered = true
      } catch (_: Exception) {
      }
    }
  }

  override fun removeListeners(count: Double) {
    // Listener retained for active lifetime; torn down in invalidate
  }

  override fun invalidate() {
    if (listenerRegistered) {
      try {
        aiPackManager.unregisterListener(updateListener)
      } catch (_: Exception) {
      }
      listenerRegistered = false
    }
    super.invalidate()
  }

  private fun stateToMap(state: AiPackState): WritableMap {
    val map = Arguments.createMap()
    map.putString("packName", state.name())
    map.putInt("status", state.status())
    map.putDouble("bytesDownloaded", state.bytesDownloaded().toDouble())
    map.putDouble("totalBytesToDownload", state.totalBytesToDownload().toDouble())
    map.putInt("transferProgressPercentage", state.transferProgressPercentage())
    map.putInt("errorCode", state.errorCode())
    val assetsPath = aiPackManager.getPackLocation(state.name())?.assetsPath()
    if (assetsPath != null) {
      map.putString("assetsPath", assetsPath)
    } else {
      map.putNull("assetsPath")
    }
    return map
  }
}
