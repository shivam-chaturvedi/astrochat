package com.astrochat

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.soloader.SoLoader
import java.io.File
import java.io.FileOutputStream
import java.util.zip.GZIPInputStream

class MainApplication : Application(), ReactApplication {

  private external fun nativeSetDataDir(path: String)

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Autolinked packages
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    SoLoader.loadLibrary("appmodules")
    unpackBundledAtlasIfNeeded()
    nativeSetDataDir(filesDir.absolutePath)
  }

  private fun unpackBundledAtlasIfNeeded() {
    val dbFile = File(filesDir, "astro_places.sqlite")
    val stampFile = File(filesDir, "astro_places.version")
    val targetVersion = "geonames_2026_12_v1"
    if (dbFile.exists() && dbFile.length() > 100_000_000L && stampFile.exists() && stampFile.readText().trim() == targetVersion) {
      return
    }
    try {
      val tmpFile = File(filesDir, "astro_places.sqlite.tmp")
      val inputStream = try {
        assets.open("db/astro_places.sqlite")
      } catch (_: Exception) {
        GZIPInputStream(assets.open("db/astro_places.sqlite.gz"))
      }
      inputStream.use { src ->
        FileOutputStream(tmpFile).use { fos ->
          val buf = ByteArray(65536)
          while (true) {
            val read = src.read(buf)
            if (read <= 0) break
            fos.write(buf, 0, read)
          }
        }
      }
      if (dbFile.exists()) dbFile.delete()
      tmpFile.renameTo(dbFile)
      stampFile.writeText(targetVersion)
    } catch (e: Exception) {
      android.util.Log.e("AstroChat", "Failed unpacking GeoNames SQLite atlas", e)
    }
  }
}
