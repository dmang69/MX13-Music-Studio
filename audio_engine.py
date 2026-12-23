"""Pure-Python stereo 44.1kHz PCM WAV synthesizer for instant playable demo previews.

Every audio artifact produced here is explicitly tagged `DEMO_SYNTH_PREVIEW` so it is
never misrepresented as output from a cloud generative music model.
"""

from __future__ import annotations

import array
import hashlib
import math
import struct
import wave
from pathlib import Path

from app.config import AUDIO_DIR, SFX_DIR, ensure_directories

SAMPLE_RATE = 44100
CHANNELS = 2
SAMPLE_WIDTH = 2  # 16-bit PCM

# Base note frequencies (octave 4)
NOTE_FREQS: dict[str, float] = {
    "C": 261.63,
    "C#": 277.18,
    "DB": 277.18,
    "D": 293.66,
    "D#": 311.13,
    "EB": 311.13,
    "E": 329.63,
    "F": 349.23,
    "F#": 369.99,
    "GB": 369.99,
    "G": 392.00,
    "G#": 415.30,
    "AB": 415.30,
    "A": 440.00,
    "A#": 466.16,
    "BB": 466.16,
    "B": 493.88,
}

# Precomputed 4096-entry sine lookup table for fast pure-Python synthesis
_LUT_SIZE = 4096
_LUT_MASK = _LUT_SIZE - 1
_SIN_LUT = [math.sin(2.0 * math.pi * i / _LUT_SIZE) for i in range(_LUT_SIZE)]


def _parse_key(musical_key: str) -> tuple[float, bool]:
    text = (musical_key or "A minor").strip()
    parts = text.split()
    note = parts[0].upper() if parts else "A"
    is_minor = "minor" in text.lower() or text.endswith("m")
    if note.endswith("M") and len(note) > 1 and note not in NOTE_FREQS:
        note = note[:-1]
        is_minor = True
    root = NOTE_FREQS.get(note, 220.0)
    return root, is_minor


def _genre_profile(genre: str) -> dict[str, float]:
    g = (genre or "").lower()
    if any(k in g for k in ("metal", "rock", "industrial", "punk", "cyber")):
        return {"drive": 1.65, "sub": 0.42, "pad": 0.28, "arp": 0.24, "kick": 0.55}
    if any(k in g for k in ("hip", "trap", "rap", "drill")):
        return {"drive": 1.25, "sub": 0.58, "pad": 0.22, "arp": 0.20, "kick": 0.65}
    if any(k in g for k in ("ambient", "cinematic", "orchestral", "score")):
        return {"drive": 1.0, "sub": 0.26, "pad": 0.55, "arp": 0.18, "kick": 0.18}
    return {"drive": 1.18, "sub": 0.38, "pad": 0.34, "arp": 0.26, "kick": 0.45}


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def synthesize_track_wav(
    filename_stem: str,
    *,
    bpm: int = 120,
    musical_key: str = "D minor",
    genre: str = "Cyber-Metal",
    duration_sec: int = 8,
    energy: int = 75,
) -> tuple[Path, str]:
    """Generate a real playable 44.1kHz stereo PCM WAV file tuned to BPM, key, and genre.

    Synthesizes a 4-beat musical phrase and tiles smoothly to `preview_sec` (clamped 4..12s
    for instant response) with fade-in and fade-out.
    """
    ensure_directories()
    safe_stem = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in filename_stem)[:80]
    out_path = AUDIO_DIR / f"{safe_stem}.wav"

    bpm_clamped = max(60, min(190, int(bpm or 120)))
    preview_sec = max(4.0, min(12.0, float(duration_sec or 8)))
    root_freq, is_minor = _parse_key(musical_key)
    profile = _genre_profile(genre)
    energy_scale = 0.65 + 0.35 * (max(10, min(100, int(energy or 75))) / 100.0)

    # Semitone intervals for 4-chord progression
    chord_roots = [0, -4, -2, -5] if is_minor else [0, 7, 9, 5]
    third = 3 if is_minor else 4
    beat_sec = 60.0 / bpm_clamped
    bar_sec = beat_sec * 4.0
    total_samples = int(SAMPLE_RATE * preview_sec)
    bar_samples = max(1, int(SAMPLE_RATE * bar_sec))
    beat_samples = max(1, int(SAMPLE_RATE * beat_sec))
    sixteenth_samples = max(1, beat_samples // 4)

    # Synthesize 4 bars (or total_samples if shorter) cleanly, then loop if needed
    cycle_samples = min(total_samples, bar_samples * 4)
    left_buf = [0.0] * cycle_samples
    right_buf = [0.0] * cycle_samples

    sin_lut = _SIN_LUT
    lut_scale = _LUT_SIZE / SAMPLE_RATE
    lut_mask = _LUT_MASK
    drive = profile["drive"]
    sub_gain = profile["sub"] * energy_scale
    pad_gain = profile["pad"] * energy_scale
    arp_gain = profile["arp"] * energy_scale
    kick_gain = profile["kick"] * energy_scale

    # Deterministic noise seed for snare/hat transients
    rng = 0x1337BEEF

    for i in range(cycle_samples):
        bar_idx = (i // bar_samples) % 4
        beat_pos = i % beat_samples
        step_idx = (i // sixteenth_samples) % 16
        step_pos = i % sixteenth_samples

        semi = chord_roots[bar_idx]
        chord_root = root_freq * (2.0 ** (semi / 12.0))
        bass_freq = chord_root * 0.25
        mid_freq = chord_root * 0.5
        third_freq = mid_freq * (2.0 ** (third / 12.0))
        fifth_freq = mid_freq * (2.0 ** (7 / 12.0))

        # Arpeggio note cycling through chord tones
        arp_mult = (1.0, 2.0 ** (third / 12.0), 2.0 ** (7 / 12.0), 2.0)[step_idx % 4]
        arp_freq = chord_root * arp_mult
        arp_env = math.exp(-5.5 * (step_pos / sixteenth_samples))

        # Fast sine table lookups
        ph_bass = int(i * bass_freq * lut_scale) & lut_mask
        ph_mid = int(i * mid_freq * lut_scale) & lut_mask
        ph_third = int(i * third_freq * lut_scale) & lut_mask
        ph_fifth = int(i * fifth_freq * lut_scale) & lut_mask
        ph_arp = int(i * arp_freq * lut_scale) & lut_mask
        ph_detune = int(i * (third_freq * 1.006) * lut_scale) & lut_mask

        bass = sin_lut[ph_bass] + 0.35 * sin_lut[(ph_bass * 2) & lut_mask]
        pad_l = (sin_lut[ph_mid] + 0.7 * sin_lut[ph_third] + 0.6 * sin_lut[ph_fifth]) * 0.42
        pad_r = (sin_lut[ph_mid] + 0.7 * sin_lut[ph_detune] + 0.6 * sin_lut[ph_fifth]) * 0.42
        arp = sin_lut[ph_arp] * arp_env

        # Kick on every beat
        kick = 0.0
        if beat_pos < 6500:
            bt = beat_pos / SAMPLE_RATE
            k_freq = 128.0 * math.exp(-bt * 24.0) + 42.0
            k_env = math.exp(-bt * 16.0)
            kick = sin_lut[int(bt * k_freq * _LUT_SIZE) & lut_mask] * k_env

        # Hi-hat / snare noise on off-beats
        rng = (1103515245 * rng + 12345) & 0x7FFFFFFF
        noise = ((rng / 0x7FFFFFFF) * 2.0 - 1.0)
        perc = 0.0
        if step_idx in (4, 12) and step_pos < 4200:
            perc = noise * 0.24 * math.exp(-step_pos / 950.0)
        elif step_idx % 2 == 1 and step_pos < 1200:
            perc = noise * 0.09 * math.exp(-step_pos / 320.0)

        pan = 0.25 if (step_idx % 2 == 0) else -0.25
        sig_l = bass * sub_gain + pad_l * pad_gain + arp * arp_gain * (1.0 - pan) + kick * kick_gain + perc
        sig_r = bass * sub_gain + pad_r * pad_gain + arp * arp_gain * (1.0 + pan) + kick * kick_gain + perc

        # Warm soft-clipping saturation
        left_buf[i] = math.tanh(sig_l * drive) * 0.82
        right_buf[i] = math.tanh(sig_r * drive) * 0.82

    # Interleave to 16-bit signed PCM with fade-in & fade-out
    pcm = array.array("h")
    fade_samples = min(int(SAMPLE_RATE * 0.15), total_samples // 4)
    for i in range(total_samples):
        idx = i % cycle_samples
        env = 1.0
        if i < fade_samples:
            env = i / fade_samples
        elif i > total_samples - fade_samples:
            env = max(0.0, (total_samples - i) / fade_samples)
        l_val = max(-32767, min(32767, int(left_buf[idx] * env * 32767)))
        r_val = max(-32767, min(32767, int(right_buf[idx] * env * 32767)))
        pcm.append(l_val)
        pcm.append(r_val)

    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(SAMPLE_WIDTH)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())

    return out_path, _file_sha256(out_path)


def synthesize_sfx_wav(filename_stem: str, *, category: str = "Cinematic Impact", duration_sec: float = 2.5) -> Path:
    """Synthesize a short stereo 44.1kHz WAV sound effect preview."""
    ensure_directories()
    safe_stem = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in filename_stem)[:80]
    out_path = SFX_DIR / f"{safe_stem}.wav"
    dur = max(0.5, min(6.0, float(duration_sec or 2.0)))
    total = int(SAMPLE_RATE * dur)
    cat = (category or "").lower()

    pcm = array.array("h")
    rng = 0x51A7F00D
    for i in range(total):
        t = i / SAMPLE_RATE
        progress = t / dur
        rng = (1103515245 * rng + 12345) & 0x7FFFFFFF
        noise = (rng / 0x7FFFFFFF) * 2.0 - 1.0
        if "riser" in cat or "sweep" in cat:
            freq = 90.0 + 950.0 * (progress**2)
            env = progress * (1.0 - max(0.0, (progress - 0.92) / 0.08))
            val = (math.sin(2.0 * math.pi * freq * t) * 0.6 + noise * 0.25) * env
        else:
            freq = 140.0 * math.exp(-t * 3.8) + 34.0
            env = math.exp(-t * 2.2)
            val = (math.sin(2.0 * math.pi * freq * t) * 0.78 + noise * 0.22 * math.exp(-t * 6.0)) * env
        sample = max(-32767, min(32767, int(math.tanh(val * 1.4) * 28000)))
        pcm.append(sample)
        pcm.append(sample)

    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(SAMPLE_WIDTH)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())

    return out_path
