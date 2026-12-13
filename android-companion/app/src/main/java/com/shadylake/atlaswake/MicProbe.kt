package com.shadylake.atlaswake

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * User-initiated, three-second local microphone signal check.
 *
 * Does not retain, log, upload, or encode audio. Only counts samples, calculates
 * RMS levels, and reports capture errors; it MUST NOT run beside the wake service.
 */
object MicProbe {
    private const val SAMPLE_RATE = 16_000
    private const val PROBE_DURATION_MS = 3_000L

    fun run(onReport: (String) -> Unit, onDone: () -> Unit) {
        Thread({
            var recorder: AudioRecord? = null
            try {
                val minimum = AudioRecord.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                )
                check(minimum > 0) { "Audio input buffer unavailable ($minimum)" }
                recorder = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    maxOf(minimum, 4_096)
                )
                check(recorder.state == AudioRecord.STATE_INITIALIZED) {
                    "AudioRecord failed to initialize"
                }
                recorder.startRecording()
                check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    "Microphone refused to start"
                }

                val buffer = ShortArray(1_600)
                val start = SystemClock.elapsedRealtime()
                var totalSamples = 0L
                var readFrames = 0
                var peak = -100.0
                var voiceFrames = 0
                while (SystemClock.elapsedRealtime() - start < PROBE_DURATION_MS) {
                    val n = recorder.read(buffer, 0, buffer.size, AudioRecord.READ_BLOCKING)
                    check(n > 0) { "Microphone read failed ($n)" }
                    var power = 0.0
                    for (i in 0 until n) {
                        val v = buffer[i].toDouble()
                        power += v * v
                    }
                    val rms = sqrt(power / n)
                    val dBFS = (20.0 * log10((rms + 0.001) / 32768.0)).coerceAtLeast(-100.0)
                    peak = maxOf(peak, dBFS)
                    if (dBFS > -48.0) voiceFrames++
                    totalSamples += n
                    readFrames++
                    if (readFrames % 5 == 0) {
                        onReport("MIC PROBE: $totalSamples PCM samples received. Peak " +
                            "%.1f dBFS".format(peak) + ". Speak near the tablet.")
                    }
                }
                check(totalSamples >= 16_000L) { "Too few samples ($totalSamples)" }
                onReport("MIC PROBE RESULT: $totalSamples samples / $readFrames reads / " +
                    "peak %.1f dBFS".format(peak) + " / sound frames $voiceFrames. " +
                    if (voiceFrames > 0) "Audio input detected; model recognition still unverified."
                    else "Input very quiet. Repeat while speaking close to tablet.")
            } catch (ex: SecurityException) {
                onReport("MIC PROBE BLOCKED: Android microphone permission denied.")
            } catch (ex: Exception) {
                onReport("MIC PROBE ERROR: " + (ex.message ?: ex.javaClass.simpleName))
            } finally {
                try { recorder?.stop() } catch (_: Exception) {}
                try { recorder?.release() } catch (_: Exception) {}
                onDone()
            }
        }, "ShadyLakeMicProbe").start()
    }
}
