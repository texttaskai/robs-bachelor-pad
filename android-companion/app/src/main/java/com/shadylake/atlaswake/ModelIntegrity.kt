package com.shadylake.atlaswake

import android.content.res.AssetManager
import java.security.MessageDigest

/**
 * Locked research-only voice model. Absence or byte mismatch must prevent
 * foreground microphone activation. Source: briankelley/atlas-voice-training
 * release hey_atlas-v1. Published metrics are NOT acceptable for production.
 */
object ModelIntegrity {
    const val FILE = "hey_atlas.onnx"
    const val RELEASE = "briankelley/atlas-voice-training/hey_atlas-v1"
    const val SHA256 = "ea196d0e182fad1b09fb6c58376c2a079675798688aac3766c312475cf4113e6"

    fun isVerified(assets: AssetManager): Boolean = try {
        val bytes = assets.open(FILE).use { it.readBytes() }
        if (bytes.size !in 50_000..500_000) false
        else {
            val hash = MessageDigest.getInstance("SHA-256").digest(bytes)
                .joinToString("") { "%02x".format(it) }
            hash == SHA256
        }
    } catch (_: Exception) {
        false
    }
}
