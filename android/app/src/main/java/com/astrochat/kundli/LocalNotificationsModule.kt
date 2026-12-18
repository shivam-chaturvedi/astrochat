package com.astrochat.kundli

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class LocalNotificationsModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "AstroLocalNotifications"
    const val CHANNEL_ID = "astrochat_periods"
  }

  override fun getName(): String = NAME

  @ReactMethod
  fun canPostNotifications(promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      promise.resolve(granted)
    } else {
      promise.resolve(NotificationManagerCompat.from(reactContext).areNotificationsEnabled())
    }
  }

  @ReactMethod
  fun postNotification(title: String, body: String, tag: String, promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val granted = ContextCompat.checkSelfPermission(
          reactContext,
          Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
          promise.resolve(false)
          return
        }
      }

      if (!NotificationManagerCompat.from(reactContext).areNotificationsEnabled()) {
        promise.resolve(false)
        return
      }

      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "Chart Periods & Transits",
          NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
          description = "Dynamic Dasha shifts, slow planet transits, and daily reflections"
        }
        nm.createNotificationChannel(channel)
      }

      val builder = NotificationCompat.Builder(reactContext, CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setAutoCancel(true)

      val notifId = tag.hashCode() and 0x7FFFFFFF
      NotificationManagerCompat.from(reactContext).notify(notifId, builder.build())
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
