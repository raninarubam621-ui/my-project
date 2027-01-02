package com.achapot.app

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class RestaurantAlertModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val handler = Handler(Looper.getMainLooper())
  private var audioManager: AudioManager? = null
  private var toneGenerator: ToneGenerator? = null
  private var previousVolume = 0
  private var tonesRemaining = 0

  private val alarmRunnable = object : Runnable {
    override fun run() {
      val generator = toneGenerator ?: return
      if (tonesRemaining <= 0) {
        finishAlarm()
        return
      }
      generator.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 900)
      tonesRemaining -= 1
      handler.postDelayed(this, 1200)
    }
  }

  override fun getName(): String = "RestaurantAlert"

  @ReactMethod
  fun playAlarm() {
    finishAlarm()
    try {
      val manager = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      previousVolume = manager.getStreamVolume(AudioManager.STREAM_ALARM)
      audioManager = manager
      manager.setStreamVolume(
        AudioManager.STREAM_ALARM,
        manager.getStreamMaxVolume(AudioManager.STREAM_ALARM),
        0,
      )
      toneGenerator = ToneGenerator(AudioManager.STREAM_ALARM, 100)
      tonesRemaining = 3
      handler.post(alarmRunnable)
    } catch (_: Exception) {
      finishAlarm()
    }
  }

  @ReactMethod
  fun stopAlarm() {
    finishAlarm()
  }

  private fun finishAlarm() {
    handler.removeCallbacks(alarmRunnable)
    try {
      toneGenerator?.release()
    } catch (_: Exception) {
    }
    toneGenerator = null
    try {
      audioManager?.setStreamVolume(AudioManager.STREAM_ALARM, previousVolume, 0)
    } catch (_: Exception) {
    }
    audioManager = null
    tonesRemaining = 0
  }
}
