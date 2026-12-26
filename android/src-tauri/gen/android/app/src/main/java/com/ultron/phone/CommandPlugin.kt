package com.ultron.phone

import android.app.Activity
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.roundToInt

@InvokeArg
class CommandArgs {
    var action: String = ""
    var text: String = ""
    var number: Int = -1
    var hour: Int = -1
    var minute: Int = -1
    var lang: String = "en" // the language Ultron answers in: "id-ID" means Indonesian
}

@InvokeArg
class LookupArgs {
    var kind: String = ""
    var query: String = ""
    var lang: String = "" // "id-ID": Indonesian news, whatever the phone's own language
}

/**
 * The instant commands (frontend/src/lib/commands.ts), with what every app may do: no permission is
 * asked for. Media keys and volume are adapted from Vikas Kashyap's Ultron phone app (Player.kt).
 */
@TauriPlugin
class CommandPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()
    private val audio get() = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    @Command
    fun run(invoke: Invoke) {
        val a = invoke.parseArgs(CommandArgs::class.java)
        val w = Words(a.lang.startsWith("id", ignoreCase = true))
        val said = try { act(a, w) } catch (_: ActivityNotFoundException) { if (a.action in CLOCK) w.t("Your clock app doesn't let me set that. Please set it there yourself.", "Aplikasi jam di ponsel ini tidak mengizinkan saya memasangnya. Tolong pasang sendiri di sana.") else null }
            catch (_: SecurityException) { w.t("Your phone didn't allow that.", "Ponsel tidak mengizinkan itu.") }
        val answer = { text: String? -> invoke.resolve(JSObject().apply { if (text != null) put("said", text) }) }
        val sound = when (a.action) { "play", "next", "previous" -> true; "pause" -> false; else -> null }
        if (said == null || sound == null || w.silent(said)) return answer(said)
        // A music app may ignore the key, or none may be open: say what really happened.
        Handler(Looper.getMainLooper()).postDelayed({
            answer(if (audio.isMusicActive == sound) said else if (sound) w.t("Nothing started playing. Open your music app first.", "Tidak ada yang mulai diputar. Buka aplikasi musik dulu.") else w.t("It's still playing. Please pause it in its app.", "Musiknya masih diputar. Tolong jeda di aplikasinya."))
        }, 1500)
    }

    /** A search page or news feed for frontend/src/lib/skills.ts. Only these two addresses, and no redirects: a web page can't send Ultron anywhere. */
    @Command
    fun lookup(invoke: Invoke) {
        val a = invoke.parseArgs(LookupArgs::class.java)
        val base = LOOKUPS[a.kind] ?: return invoke.reject("Unknown lookup")
        val india = Locale.getDefault().country == "IN"
        val indonesia = a.lang.startsWith("id", ignoreCase = true) || Locale.getDefault().country == "ID"
        val where = if (a.kind == "news") {
            when {
                indonesia -> "&hl=id&gl=ID&ceid=ID:id"
                india -> "&hl=en-IN&gl=IN&ceid=IN:en"
                else -> "&hl=en-US&gl=US&ceid=US:en"
            }
        } else ""
        val url = if (a.kind == "news" && a.query.isBlank()) "https://news.google.com/rss?${where.drop(1)}" else base + Uri.encode(a.query.take(200)) + where
        work.execute {
            var c: HttpURLConnection? = null
            try {
                c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = false
                c.connectTimeout = 6_000
                c.readTimeout = 8_000
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")
                if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
                val page = c.inputStream.reader().use { r ->
                    val out = StringBuilder()
                    val part = CharArray(8192)
                    while (out.length < 400_000) { val n = r.read(part); if (n < 0) break; out.append(part, 0, n) }
                    out.toString()
                }
                invoke.resolve(JSObject().apply { put("page", page) })
            } catch (e: Exception) {
                invoke.reject("lookup failed: ${e.message}")
            } finally {
                c?.disconnect()
            }
        }
    }

    /** What Ultron says, or null when this phone can't: the sentence then goes to the AI. */
    private fun act(a: CommandArgs, w: Words): String? = when (a.action) {
        "open" -> open(a.text, w)
        "settings" -> PAGES[a.text]?.let { go(Intent(it)); w.t("Opening settings.", "Membuka pengaturan.") }
        "alarm" -> if (a.hour !in 0..23 || a.minute !in 0..59) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(60)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            w.t("Alarm set for ${clock(a.hour, a.minute)}.", "Alarm sudah dipasang untuk ${w.clock(a.hour, a.minute)}.")
        }
        "timer" -> if (a.number !in 1..86400) null else {
            countdown(a.number, "", w)?.let { w.t("Your clock app doesn't take timers from me, so I set an alarm for $it instead.", "Aplikasi jam tidak menerima timer dari saya, jadi saya pasang alarm untuk $it.") }
                ?: w.t("Timer started: ${span(a.number)}.", "Timer dimulai: ${w.span(a.number)}.")
        }
        "remindat" -> if (a.hour !in 0..23 || a.minute !in 0..59 || a.text.isBlank()) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(100)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            w.t("I'll remind you at ${clock(a.hour, a.minute)}: ${a.text}. It's in your clock app.", "Saya ingatkan ${w.clock(a.hour, a.minute)}: ${a.text}. Ada di aplikasi jam.")
        }
        "remindin" -> if (a.number !in 1..86400 || a.text.isBlank()) null else {
            val at = countdown(a.number, a.text.take(100), w)
            if (at == null) w.t("I'll remind you in ${span(a.number)}: ${a.text}. It's in your clock app.", "Saya ingatkan dalam ${w.span(a.number)}: ${a.text}. Ada di aplikasi jam.")
            else w.t("I'll remind you at $at: ${a.text}. It's in your clock app.", "Saya ingatkan $at: ${a.text}. Ada di aplikasi jam.")
        }
        "pause" -> if (!audio.isMusicActive) w.t(SILENT, SILENT_ID) else { key(KeyEvent.KEYCODE_MEDIA_PAUSE); w.t("Paused.", "Dijeda.") }
        "play" -> { key(KeyEvent.KEYCODE_MEDIA_PLAY); w.t("Playing.", "Diputar.") }
        "next" -> { key(KeyEvent.KEYCODE_MEDIA_NEXT); w.t("Next one.", "Lagu berikutnya.") }
        "previous" -> { key(KeyEvent.KEYCODE_MEDIA_PREVIOUS); w.t("The one before.", "Lagu sebelumnya.") }
        "louder" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); w.t("Louder.", "Volume dinaikkan.") }
        "quieter" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); w.t("Quieter.", "Volume diturunkan.") }
        "volume" -> if (a.number !in 0..100) null else volume(a.number, w)
        "torch" -> torch(a.number == 1, w)
        "battery" -> battery(w)
        // The dialer opens with the number: you press call.
        "call" -> if (!Regex("""\+?\d{3,15}""").matches(a.text)) null else { go(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", a.text, null))); w.t("Press call when you're ready.", "Tekan tombol panggil kalau sudah siap.") }
        "playthis" -> play(a.text.take(100), w)
        else -> null
    }

    /** Starts a timer. Samsung's clock takes none from other apps: then it sets an alarm, and gives its time. */
    private fun countdown(seconds: Int, label: String, w: Words): String? {
        try {
            go(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds).putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return null
        } catch (e: ActivityNotFoundException) {
            val (hour, minute) = alarmFor(Calendar.getInstance(), seconds) ?: throw e
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return w.clock(hour, minute)
        }
    }

    private fun go(intent: Intent) = activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    /** Only an app whose name is that, or starts with it: "open the door" is not for us. */
    private fun open(name: String, w: Words): String? {
        val pm = activity.packageManager
        val want = name.trim().lowercase()
        if (want.length < 2) return null
        val apps = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.loadLabel(pm).toString() to it.activityInfo.packageName }
        val (label, id) = apps.firstOrNull { it.first.lowercase() == want } ?: apps.filter { it.first.lowercase().startsWith("$want ") }.minByOrNull { it.first.length } ?: return null
        go(pm.getLaunchIntentForPackage(id) ?: return null)
        return w.t("Opening $label.", "Membuka $label.")
    }

    private fun key(code: Int) {
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    private fun volume(percent: Int, w: Words): String {
        val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (percent * most / 100.0).roundToInt().coerceAtLeast(if (percent > 0) 1 else 0), AudioManager.FLAG_SHOW_UI)
        return if (percent == 0) w.t("Muted.", "Bisu.") else w.t("Volume $percent percent.", "Volume $percent persen.")
    }

    private fun torch(on: Boolean, w: Words): String {
        val cameras = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val none = w.t("This phone has no flashlight.", "Ponsel ini tidak punya lampu senter.")
        return try {
            val id = cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: return none
            cameras.setTorchMode(id, on)
            if (on) w.t("Flashlight on.", "Lampu senter dinyalakan.") else w.t("Flashlight off.", "Lampu senter dimatikan.")
        } catch (_: Exception) {
            w.t("The camera is busy, so I can't switch the flashlight.", "Kamera sedang dipakai, jadi lampu senter tidak bisa saya ubah.")
        }
    }

    private fun battery(w: Words): String {
        val b = activity.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val percent = b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return if (b.isCharging) w.t("Your battery is at $percent percent, and charging.", "Baterai $percent persen, sedang diisi.")
        else w.t("Your battery is at $percent percent.", "Baterai $percent persen.")
    }

    /** Your music app plays it; without one that takes a search, YouTube shows it. */
    private fun play(what: String, w: Words): String? {
        if (what.isBlank()) return null
        val ask = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(SearchManager.QUERY, what).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
        return try {
            // With several music apps and no favourite, Android asks which one.
            val asks = activity.packageManager.resolveActivity(ask, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == "android"
            go(ask)
            if (asks) w.t("Pick the app that should play $what.", "Pilih aplikasi yang memutar $what.") else w.t("Playing $what.", "Memutar $what.")
        } catch (_: ActivityNotFoundException) {
            go(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(what)}")))
            w.t("Here is $what on YouTube.", "Ini $what di YouTube.")
        }
    }

    /** Every sentence an instant command says, in English or in Indonesian ("Ya, Pak"). */
    private class Words(private val id: Boolean) {
        fun t(en: String, ind: String): String = if (id) ind else en
        fun silent(said: String): Boolean = said == SILENT || said == SILENT_ID
        /** Read out well by the phone's own voice: "pukul 7" and "pukul 7 lewat 30 menit", not "07.30". */
        fun clock(h: Int, m: Int): String =
            if (!id) CommandPlugin.clock(h, m)
            else if (m == 0) "pukul $h" else "pukul $h lewat $m menit"
        fun span(s: Int): String =
            if (!id) CommandPlugin.span(s)
            else listOf(s / 3600 to "jam", s / 60 % 60 to "menit", s % 60 to "detik")
                .filter { it.first > 0 }.joinToString(" ") { "${it.first} ${it.second}" }
    }

    companion object {
        private val LOOKUPS = mapOf("web" to "https://html.duckduckgo.com/html/?q=", "news" to "https://news.google.com/rss/search?q=")
        private const val SILENT = "Nothing is playing."
        private const val SILENT_ID = "Tidak ada yang diputar."
        private val PAGES = mapOf(
            "main" to Settings.ACTION_SETTINGS, "wifi" to Settings.ACTION_WIFI_SETTINGS, "bluetooth" to Settings.ACTION_BLUETOOTH_SETTINGS,
            "display" to Settings.ACTION_DISPLAY_SETTINGS, "sound" to Settings.ACTION_SOUND_SETTINGS, "battery" to Intent.ACTION_POWER_USAGE_SUMMARY,
            "storage" to Settings.ACTION_INTERNAL_STORAGE_SETTINGS, "apps" to Settings.ACTION_APPLICATION_SETTINGS,
            "location" to Settings.ACTION_LOCATION_SOURCE_SETTINGS, "notifications" to "android.settings.ALL_APPS_NOTIFICATION_SETTINGS",
        )

        fun clock(h: Int, m: Int) = "${if (h % 12 == 0) 12 else h % 12}:${"%02d".format(m)} ${if (h < 12) "AM" else "PM"}"

        fun span(s: Int): String = listOf(s / 3600 to "hour", s / 60 % 60 to "minute", s % 60 to "second")
            .filter { it.first > 0 }.joinToString(" ") { "${it.first} ${it.second}${if (it.first == 1) "" else "s"}" }
    }
}

private val CLOCK = setOf("alarm", "timer", "remindat", "remindin")

/** The alarm that stands in for a timer: whole minutes, never early. Null when an alarm can't: under a minute, or a day away. */
internal fun alarmFor(now: Calendar, seconds: Int): Pair<Int, Int>? {
    if (seconds !in 60..86_000) return null
    val at = (now.clone() as Calendar).apply { add(Calendar.SECOND, seconds + 59) }
    return at.get(Calendar.HOUR_OF_DAY) to at.get(Calendar.MINUTE)
}
