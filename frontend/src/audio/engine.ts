import type { StemChannel, Track } from '../types';
import { resolveMediaUrl } from '../api/client';

export const DEFAULT_STEMS: StemChannel[] = [
  { id: 'vocals', name: 'Main Vocals', color: '#00E5FF', volume: 0.86, pan: 0, mute: false, solo: false, eqLow: 0, eqMid: 1.5, eqHigh: 2, compThreshold: -18, reverbSend: 0.24, delaySend: 0.14, distortion: 0, gateThreshold: -48, deEsser: 0.35 },
  { id: 'drums', name: 'Drums & Perc', color: '#F5B700', volume: 0.88, pan: 0, mute: false, solo: false, eqLow: 2.5, eqMid: -1, eqHigh: 1.5, compThreshold: -14, reverbSend: 0.12, delaySend: 0.04, distortion: 0.08, gateThreshold: -42, deEsser: 0 },
  { id: 'bass', name: 'Sub & Bass', color: '#9B5CFF', volume: 0.84, pan: 0, mute: false, solo: false, eqLow: 3.5, eqMid: -1.5, eqHigh: -2, compThreshold: -16, reverbSend: 0.04, delaySend: 0, distortion: 0.12, gateThreshold: -50, deEsser: 0 },
  { id: 'harmony', name: 'Keys / Guitars / Synth', color: '#10B981', volume: 0.78, pan: 0.08, mute: false, solo: false, eqLow: -1, eqMid: 1, eqHigh: 2, compThreshold: -20, reverbSend: 0.3, delaySend: 0.2, distortion: 0.05, gateThreshold: -55, deEsser: 0 },
];

export type MasteringPresetId = 'streaming_warm' | 'cinema_wide' | 'club_punch' | 'acoustic_raw';

const KEY_BASE_FREQ: Record<string, number> = {
  'C Minor': 130.81,
  'D Minor': 146.83,
  'E Minor': 164.81,
  'F Minor': 174.61,
  'G Minor': 196.0,
  'A Minor': 220.0,
  'B Minor': 246.94,
  'C Major': 130.81,
  'D Major': 146.83,
  'G Major': 196.0,
};

class Mx13AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private stemNodes: Record<string, { gain: GainNode; panner: StereoPannerNode; low: BiquadFilterNode; high: BiquadFilterNode }> = {};

  private playing = false;
  private media: HTMLAudioElement | null = null;
  private mediaNode: MediaElementAudioSourceNode | null = null;
  private playbackError = '';

  private currentTrack: Track | null = null;
  private stepTimer: number | null = null;
  private stepIndex = 0;
  private startTimeSec = 0;
  private elapsedSec = 0;
  private masterVolume = 0.82;
  private stems: StemChannel[] = DEFAULT_STEMS.map((s) => ({ ...s }));
  private masteringPreset: MasteringPresetId = 'streaming_warm';
  private listeners = new Set<() => void>();

  // Microphone recording state
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private micStream: MediaStream | null = null;
  private micAnalyser: AnalyserNode | null = null;

  private ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'highshelf';
      this.masterFilter.frequency.value = 3800;
      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;

      this.masterFilter.connect(this.masterComp);
      this.masterComp.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      for (const s of this.stems) {
        const low = this.ctx.createBiquadFilter();
        low.type = 'lowshelf';
        low.frequency.value = 180;
        const high = this.ctx.createBiquadFilter();
        high.type = 'highshelf';
        high.frequency.value = 4200;
        const panner = this.ctx.createStereoPanner();
        const gain = this.ctx.createGain();
        low.connect(high);
        high.connect(panner);
        panner.connect(gain);
        gain.connect(this.masterFilter);
        this.stemNodes[s.id] = { gain, panner, low, high };
      }
      this.applyStemSettings();
      this.applyMasteringPreset(this.masteringPreset);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getState() {
    const duration = this.media && Number.isFinite(this.media.duration) ? this.media.duration : this.currentTrack?.duration_sec || 180;
    const current = this.media ? this.media.currentTime : this.playing
      ? Math.min(duration, this.elapsedSec + ((performance.now() / 1000) - this.startTimeSec))
      : this.elapsedSec;
    return {
      playing: this.playing,
      playbackError: this.playbackError,
      track: this.currentTrack,
      currentTime: current,
      duration,
      masterVolume: this.masterVolume,
      stems: this.stems,
      masteringPreset: this.masteringPreset,
    };
  }

  loadTrack(track: Track, autoPlay = false) {
    const same = this.currentTrack?.id === track.id;
    if (!same) {
      this.pause();
      this.media?.pause();
      this.mediaNode?.disconnect();
      this.media = null;
      this.mediaNode = null;
      this.playbackError = '';
      this.elapsedSec = 0;
      this.stepIndex = 0;
    }
    this.currentTrack = track;
    if (!this.media && track.audio_url) {
      const media = new Audio(resolveMediaUrl(track.audio_url));
      media.preload = 'metadata';
      media.addEventListener('timeupdate', () => { if (this.media === media) this.emit(); });
      media.addEventListener('loadedmetadata', () => { if (this.media === media) this.emit(); });
      media.addEventListener('ended', () => { if (this.media === media) { this.playing = false; this.emit(); } });
      media.addEventListener('error', () => {
        if (this.media === media) { this.playing = false; this.playbackError = 'Saved audio could not be played.'; this.emit(); }
      });
      this.media = media;
    }
    if (autoPlay) this.play(); else this.emit();
  }

  play() {
    if (!this.currentTrack || this.playing) return;
    if (!this.media) {
      this.playbackError = 'This track has no saved audio.';
      this.emit();
      return;
    }
    this.ensureContext();
    const media = this.media;
    if (!this.mediaNode && this.ctx && this.masterFilter) {
      try {
        this.mediaNode = this.ctx.createMediaElementSource(media);
        this.mediaNode.connect(this.masterFilter);
      } catch { media.volume = this.masterVolume; }
    }
    this.playbackError = '';
    if (media.ended) media.currentTime = 0;
    this.playing = true;
    this.emit();
    void media.play().catch(() => {
      if (this.media !== media) return;
      this.playing = false;
      this.playbackError = 'Could not play saved audio. Try Play again.';
      this.emit();
    });
  }

  pause() {
    this.media?.pause();
    this.playing = false;
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    this.emit();
  }

  togglePlay(track?: Track) {
    if (track && track.id !== this.currentTrack?.id) {
      this.pause();
      this.loadTrack(track, true);
      return;
    }
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number) {
    const dur = this.getState().duration;
    if (this.media) { this.media.currentTime = Math.max(0, Math.min(dur, seconds)); this.emit(); return; }
    this.elapsedSec = Math.max(0, Math.min(dur, seconds));
    this.startTimeSec = performance.now() / 1000;
    this.stepIndex = Math.floor(this.elapsedSec * 4);
    this.emit();
  }

  setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.media && !this.mediaNode) this.media.volume = this.masterVolume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
    this.emit();
  }

  updateStem(id: string, patch: Partial<StemChannel>) {
    this.stems = this.stems.map((s) => (s.id === id ? { ...s, ...patch } : s));
    this.applyStemSettings();
    this.emit();
  }

  applyMasteringPreset(preset: MasteringPresetId) {
    this.masteringPreset = preset;
    if (this.masterFilter && this.masterComp && this.ctx) {
      const t = this.ctx.currentTime;
      if (preset === 'streaming_warm') {
        this.masterFilter.gain.setTargetAtTime(1.5, t, 0.05);
        this.masterComp.threshold.setTargetAtTime(-18, t, 0.05);
        this.masterComp.ratio.setTargetAtTime(3.5, t, 0.05);
      } else if (preset === 'cinema_wide') {
        this.masterFilter.gain.setTargetAtTime(3.0, t, 0.05);
        this.masterComp.threshold.setTargetAtTime(-22, t, 0.05);
        this.masterComp.ratio.setTargetAtTime(2.5, t, 0.05);
      } else if (preset === 'club_punch') {
        this.masterFilter.gain.setTargetAtTime(2.5, t, 0.05);
        this.masterComp.threshold.setTargetAtTime(-12, t, 0.05);
        this.masterComp.ratio.setTargetAtTime(6.0, t, 0.05);
      } else {
        this.masterFilter.gain.setTargetAtTime(0, t, 0.05);
        this.masterComp.threshold.setTargetAtTime(-24, t, 0.05);
        this.masterComp.ratio.setTargetAtTime(1.8, t, 0.05);
      }
    }
    this.emit();
  }

  private applyStemSettings() {
    if (!this.ctx) return;
    const anySolo = this.stems.some((s) => s.solo);
    const t = this.ctx.currentTime;
    for (const s of this.stems) {
      const node = this.stemNodes[s.id];
      if (!node) continue;
      const audible = !s.mute && (!anySolo || s.solo);
      node.gain.gain.setTargetAtTime(audible ? s.volume : 0, t, 0.03);
      node.panner.pan.setTargetAtTime(s.pan, t, 0.03);
      node.low.gain.setTargetAtTime(s.eqLow, t, 0.04);
      node.high.gain.setTargetAtTime(s.eqHigh, t, 0.04);
    }
  }

  private startScheduler() {
    if (this.stepTimer !== null) window.clearInterval(this.stepTimer);
    const bpm = this.currentTrack?.bpm || 110;
    const stepMs = Math.max(85, Math.round((60 / bpm / 4) * 1000));
    this.stepTimer = window.setInterval(() => {
      if (!this.playing || !this.ctx || !this.currentTrack) return;
      const elapsed = this.elapsedSec + (performance.now() / 1000 - this.startTimeSec);
      if (elapsed >= (this.currentTrack.duration_sec || 180)) {
        this.seek(0);
        this.pause();
        return;
      }
      this.triggerStep(this.stepIndex % 16, this.currentTrack);
      this.stepIndex++;
      if (this.stepIndex % 2 === 0) this.emit();
    }, stepMs);
  }

  private triggerStep(step: number, track: Track) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = KEY_BASE_FREQ[track.musical_key] || 146.83;
    const scale = [1, 1.122, 1.189, 1.335, 1.498, 1.587, 1.782, 2.0];
    const bar = Math.floor(this.stepIndex / 16) % 4;
    const progRoots = [0, 5, 3, 4];
    const rootMult = scale[progRoots[bar]];

    // Drums stem
    const drumTarget = this.stemNodes.drums?.low;
    if (drumTarget) {
      if (step === 0 || step === 8 || step === 10) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(125, t);
        osc.frequency.exponentialRampToValueAtTime(38, t + 0.14);
        g.gain.setValueAtTime(0.65, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(g);
        g.connect(drumTarget);
        osc.start(t);
        osc.stop(t + 0.19);
      }
      if (step === 4 || step === 12) {
        this.triggerNoiseBurst(drumTarget, t, 0.11, 1600, 0.34);
      }
      if (step % 2 === 0) {
        this.triggerNoiseBurst(drumTarget, t, 0.035, 7200, 0.12);
      }
    }

    // Bass stem
    const bassTarget = this.stemNodes.bass?.low;
    if (bassTarget && (step === 0 || step === 3 || step === 6 || step === 8 || step === 12)) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime((base * rootMult) / 2, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(lp);
      lp.connect(g);
      g.connect(bassTarget);
      osc.start(t);
      osc.stop(t + 0.25);
    }

    // Harmony stem
    const harmTarget = this.stemNodes.harmony?.low;
    if (harmTarget && (step === 0 || step === 8)) {
      [1, 1.189, 1.498].forEach((interval) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(base * rootMult * interval, t);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        osc.connect(g);
        g.connect(harmTarget);
        osc.start(t);
        osc.stop(t + 0.56);
      });
    }

    // Lead/Vocal synth stem
    const voxTarget = this.stemNodes.vocals?.low;
    if (voxTarget && (step === 2 || step === 6 || step === 11 || step === 14)) {
      const noteIdx = (step + bar * 2) % scale.length;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * 2 * scale[noteIdx], t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(voxTarget);
      osc.start(t);
      osc.stop(t + 0.29);
    }
  }

  private triggerNoiseBurst(target: AudioNode, t: number, duration: number, freq: number, gainPeak: number) {
    if (!this.ctx) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainPeak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(target);
    src.start(t);
  }

  getFrequencyData(): Uint8Array {
    if (!this.analyser) return new Uint8Array(64);
    const arr = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(arr);
    return arr;
  }

  playMidiNote(midi: number, durationSec = 0.35, wave: OscillatorType = 'triangle') {
    this.ensureContext();
    if (!this.ctx || !this.masterFilter) return;
    const t = this.ctx.currentTime;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + durationSec);
    osc.connect(g);
    g.connect(this.masterFilter);
    osc.start(t);
    osc.stop(t + durationSec + 0.02);
  }

  playSfxPreset(preset: 'riser' | 'impact' | 'laser' | 'thunder' | 'vinyl' | 'glitch') {
    this.ensureContext();
    if (!this.ctx || !this.masterFilter) return;
    const t = this.ctx.currentTime;
    const target = this.masterFilter;
    if (preset === 'riser') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(1400, t + 1.2);
      g.gain.setValueAtTime(0.02, t);
      g.gain.linearRampToValueAtTime(0.28, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
      osc.connect(g);
      g.connect(target);
      osc.start(t);
      osc.stop(t + 1.26);
    } else if (preset === 'impact') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.7);
      g.gain.setValueAtTime(0.75, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
      osc.connect(g);
      g.connect(target);
      osc.start(t);
      osc.stop(t + 0.82);
      this.triggerNoiseBurst(target, t, 0.35, 450, 0.35);
    } else if (preset === 'laser') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1200, t);
      osc.frequency.exponentialRampToValueAtTime(120, t + 0.28);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g);
      g.connect(target);
      osc.start(t);
      osc.stop(t + 0.31);
    } else if (preset === 'thunder') {
      this.triggerNoiseBurst(target, t, 1.3, 180, 0.45);
    } else if (preset === 'vinyl') {
      this.triggerNoiseBurst(target, t, 0.4, 3400, 0.14);
    } else {
      for (let i = 0; i < 5; i++) {
        this.playMidiNote(54 + i * 5, 0.08, 'square');
      }
    }
  }

  async startMicRecording(deviceId?: string): Promise<void> {
    this.ensureContext();
    const constraints: MediaStreamConstraints = {
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    };
    this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (this.ctx) {
      const src = this.ctx.createMediaStreamSource(this.micStream);
      this.micAnalyser = this.ctx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      src.connect(this.micAnalyser);
    }
    this.recordedChunks = [];
    this.mediaRecorder = new MediaRecorder(this.micStream);
    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.recordedChunks.push(ev.data);
    };
    this.mediaRecorder.start();
  }

  stopMicRecording(): Promise<{ url: string; blob: Blob }> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        reject(new Error('No active recording'));
        return;
      }
      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.recordedChunks, { type: this.mediaRecorder?.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        this.micStream?.getTracks().forEach((t) => t.stop());
        this.micStream = null;
        this.micAnalyser = null;
        this.mediaRecorder = null;
        resolve({ url, blob });
      };
      this.mediaRecorder.stop();
    });
  }

  getMicLevel(): number {
    if (!this.micAnalyser) return 0;
    const arr = new Uint8Array(this.micAnalyser.frequencyBinCount);
    this.micAnalyser.getByteTimeDomainData(arr);
    let max = 0;
    for (let i = 0; i < arr.length; i++) {
      const v = Math.abs(arr[i] - 128) / 128;
      if (v > max) max = v;
    }
    return max;
  }
}

export const audioEngine = new Mx13AudioEngine();
