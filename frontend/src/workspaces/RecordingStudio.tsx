import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Headphones,
  Layers,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';

interface RecordedTake {
  id: string;
  name: string;
  url: string;
  sizeKb: number;
  durationSec: number;
  deviceLabel: string;
  createdAt: string;
}

function fmtTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${tenths}`;
}

export const RecordingStudio: React.FC = () => {
  const { setActiveWorkspace, notify } = useStudio();

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [peakHold, setPeakHold] = useState(0);
  const [inputMonitoring, setInputMonitoring] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [metronomeBpm, setMetronomeBpm] = useState(120);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [takes, setTakes] = useState<RecordedTake[]>([]);
  const [playingTakeId, setPlayingTakeId] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const startTimeRef = useRef<number>(0);
  const monitorCtxRef = useRef<AudioContext | null>(null);
  const monitorStreamRef = useRef<MediaStream | null>(null);

  const enumerateMics = useCallback(async () => {
    setPermissionError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      setPermissionError(
        'Browser MediaDevices API is unavailable in this environment (requires HTTPS or localhost).'
      );
      return;
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list.filter((d) => d.kind === 'audioinput');
      setDevices(inputs);
      if (inputs.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(inputs[0].deviceId);
      }
    } catch (err: unknown) {
      setPermissionError(
        err instanceof Error ? err.message : 'Unable to enumerate audio input devices.'
      );
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    void enumerateMics();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onChange = () => void enumerateMics();
    mediaDevices.addEventListener('devicechange', onChange);
    return () => {
      mediaDevices.removeEventListener('devicechange', onChange);
    };
  }, [enumerateMics]);

  // Live input peak meter + timer while recording
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (recording) {
        const lvl = audioEngine.getMicLevel();
        setMicLevel(lvl);
        setPeakHold((prev) => Math.max(lvl, prev * 0.985));
        setElapsedSec((performance.now() - startTimeRef.current) / 1000);
        raf = requestAnimationFrame(tick);
      } else {
        setMicLevel(0);
      }
    };
    if (recording) {
      raf = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(raf);
  }, [recording]);

  // Optional metronome click during recording
  useEffect(() => {
    if (!recording || !metronomeOn) return;
    let beat = 0;
    const ms = Math.max(250, Math.round((60 / metronomeBpm) * 1000));
    const iv = window.setInterval(() => {
      audioEngine.playMidiNote(beat % 4 === 0 ? 84 : 76, 0.05, 'triangle');
      beat++;
    }, ms);
    return () => window.clearInterval(iv);
  }, [recording, metronomeOn, metronomeBpm]);

  // Cleanup live monitor on unmount
  useEffect(() => {
    return () => {
      monitorStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (monitorCtxRef.current) void monitorCtxRef.current.close();
      takes.forEach((t) => URL.revokeObjectURL(t.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMonitoring = async () => {
    if (inputMonitoring) {
      monitorStreamRef.current?.getTracks().forEach((t) => t.stop());
      monitorStreamRef.current = null;
      if (monitorCtxRef.current) {
        await monitorCtxRef.current.close();
        monitorCtxRef.current = null;
      }
      setInputMonitoring(false);
      notify('Input monitoring disabled', 'info');
      return;
    }
    try {
      setPermissionError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
      });
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      gain.gain.value = 0.7;
      src.connect(gain);
      gain.connect(ctx.destination);
      monitorStreamRef.current = stream;
      monitorCtxRef.current = ctx;
      setInputMonitoring(true);
      await enumerateMics();
      notify('Live input monitoring active — use headphones to prevent feedback', 'warning');
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone permission denied. Enable mic access in your browser/OS settings.';
      setPermissionError(msg);
      notify(msg, 'error');
    }
  };

  const handleStartRecording = async () => {
    setPermissionError(null);
    try {
      await audioEngine.startMicRecording(selectedDeviceId || undefined);
      await enumerateMics();
      startTimeRef.current = performance.now();
      setElapsedSec(0);
      setPeakHold(0);
      setRecording(true);
      notify('Recording started via browser MediaRecorder', 'info');
    } catch (err: unknown) {
      let msg = 'Could not access microphone.';
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError') {
          msg = 'Microphone permission denied. Allow microphone access in browser settings and retry.';
        } else if (err.name === 'NotFoundError') {
          msg = 'No microphone hardware found. Connect an audio interface or mic and click Refresh Devices.';
        } else {
          msg = `${err.name}: ${err.message}`;
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setPermissionError(msg);
      notify(msg, 'error');
    }
  };

  const handleStopRecording = async () => {
    try {
      const { url, blob } = await audioEngine.stopMicRecording();
      const dur = Math.max(0.2, (performance.now() - startTimeRef.current) / 1000);
      setRecording(false);
      const devLabel =
        devices.find((d) => d.deviceId === selectedDeviceId)?.label || 'Default System Microphone';
      const take: RecordedTake = {
        id: `take_${Date.now()}`,
        name: `Vocal Take #${takes.length + 1}`,
        url,
        sizeKb: Math.max(1, Math.round(blob.size / 1024)),
        durationSec: Number(dur.toFixed(1)),
        deviceLabel: devLabel,
        createdAt: new Date().toLocaleTimeString(),
      };
      setTakes((prev) => [take, ...prev]);
      notify(`Captured "${take.name}" (${take.durationSec}s · ${take.sizeKb} KB)`, 'success');
    } catch (err: unknown) {
      setRecording(false);
      notify(err instanceof Error ? err.message : 'Recording stop error', 'error');
    }
  };

  const handlePlayTake = (take: RecordedTake) => {
    if (playingTakeId === take.id && audioElRef.current) {
      audioElRef.current.pause();
      setPlayingTakeId(null);
      return;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    const audio = new Audio(take.url);
    audioElRef.current = audio;
    audio.onended = () => setPlayingTakeId(null);
    void audio.play();
    setPlayingTakeId(take.id);
  };

  const handleDeleteTake = (id: string) => {
    setTakes((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((t) => t.id !== id);
    });
    if (playingTakeId === id && audioElRef.current) {
      audioElRef.current.pause();
      setPlayingTakeId(null);
    }
  };

  const handleSendToDaw = (take: RecordedTake) => {
    const existingRaw = localStorage.getItem('mx13_daw_inbox');
    const inbox: { id: string; track: string; name: string; duration: number; color: string }[] = existingRaw
      ? JSON.parse(existingRaw)
      : [];
    inbox.push({
      id: take.id,
      track: 'vocals',
      name: take.name,
      duration: Math.max(2, Math.min(8, Math.round(take.durationSec))),
      color: '#00E5FF',
    });
    localStorage.setItem('mx13_daw_inbox', JSON.stringify(inbox));
    notify(`Sent "${take.name}" to DAW Vocals lane`, 'success');
    setActiveWorkspace('daw');
  };

  const dbApprox = micLevel > 0.001 ? Math.max(-60, Math.round(20 * Math.log10(micLevel))) : -60;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">05 · Recording Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Live browser microphone capture, input device routing, real-time peak metering &amp; DAW take handoff.
          </p>
        </div>
        <button
          onClick={() => void enumerateMics()}
          className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5 text-cyan-400" />
          Refresh Audio Devices
        </button>
      </div>

      {permissionError && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-rose-300">Audio Input Access Notice</div>
            <p className="mt-0.5">{permissionError}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Recording Deck */}
        <section className="mx-panel rounded-2xl p-6 space-y-5 xl:col-span-7">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Microphone / Audio Interface Input
              </label>
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                disabled={recording}
                className="mx-input w-full text-xs"
              >
                {devices.length === 0 ? (
                  <option value="">Default System Microphone (Grant permission to list labels)</option>
                ) : (
                  devices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Audio Input #${idx + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => void toggleMonitoring()}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer transition ${
                  inputMonitoring
                    ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                    : 'mx-btn-ghost'
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                {inputMonitoring ? 'Monitoring ON' : 'Input Monitor OFF'}
              </button>
              <button
                type="button"
                onClick={() => setMetronomeOn((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer ${
                  metronomeOn
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                    : 'mx-btn-ghost'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                Click {metronomeOn ? `${metronomeBpm}` : 'OFF'}
              </button>
            </div>
          </div>

          {metronomeOn && (
            <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-midnight)] px-4 py-2.5 border border-[var(--border-subtle)] text-xs">
              <span className="text-[var(--text-secondary)]">Click Tempo:</span>
              <input
                type="range"
                min={60}
                max={180}
                value={metronomeBpm}
                onChange={(e) => setMetronomeBpm(Number(e.target.value))}
                className="flex-1 accent-cyan-400"
              />
              <span className="font-mono-tech text-cyan-400">{metronomeBpm} BPM</span>
            </div>
          )}

          {/* Live Peak Meter */}
          <div className="mx-elevated rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-display font-bold uppercase tracking-wider text-cyan-400">
                Live Input Peak Meter
              </span>
              <span className="font-mono-tech text-amber-400">
                {recording ? `${dbApprox} dBFS` : 'STANDBY'} · {fmtTimer(elapsedSec)}
              </span>
            </div>

            <div className="relative h-7 w-full overflow-hidden rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-1">
              <div
                className="h-full rounded transition-all duration-75"
                style={{
                  width: `${Math.min(100, Math.round(micLevel * 140))}%`,
                  background:
                    micLevel > 0.78
                      ? 'linear-gradient(90deg, #10B981, #F5B700, #F43F5E)'
                      : 'linear-gradient(90deg, #00E5FF, #9B5CFF, #10B981)',
                }}
              />
              {peakHold > 0.02 && (
                <div
                  className="absolute top-1 bottom-1 w-1 bg-amber-300"
                  style={{ left: `${Math.min(98, Math.round(peakHold * 140))}%` }}
                />
              )}
            </div>

            <div className="flex justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
              <span>-60 dB</span>
              <span>-24 dB</span>
              <span>-12 dB</span>
              <span className="text-amber-400">-6 dB</span>
              <span className="text-rose-400">0 dB CLIP</span>
            </div>
          </div>

          {/* Record / Stop Controls */}
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            {!recording ? (
              <button
                type="button"
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-rose-500 to-amber-500 px-8 py-3.5 font-display text-sm font-bold text-white shadow-xl hover:brightness-110 cursor-pointer"
              >
                <Mic className="h-5 w-5" />
                Start Recording Take
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStopRecording()}
                className="inline-flex items-center gap-2.5 rounded-full bg-rose-600 px-8 py-3.5 font-display text-sm font-bold text-white shadow-xl animate-pulse cursor-pointer"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop &amp; Save Take ({fmtTimer(elapsedSec)})
              </button>
            )}
          </div>
        </section>

        {/* Captured Takes List */}
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Recorded Takes ({takes.length})</h2>
            <span className="font-mono-tech text-[10px] text-cyan-400">WEBM / OPUS</span>
          </div>

          {takes.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-xs text-[var(--text-muted)]">
              <MicOff className="mb-2 h-8 w-8 opacity-40" />
              No vocal or instrument takes recorded yet. Press Start Recording Take to capture real microphone audio.
            </div>
          ) : (
            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {takes.map((take) => {
                const isPlaying = playingTakeId === take.id;
                return (
                  <div key={take.id} className="mx-elevated rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        value={take.name}
                        onChange={(e) =>
                          setTakes((prev) =>
                            prev.map((t) => (t.id === take.id ? { ...t, name: e.target.value } : t))
                          )
                        }
                        className="bg-transparent font-display text-sm font-bold outline-none focus:text-cyan-400"
                      />
                      <span className="font-mono-tech text-[10px] text-amber-400">
                        {take.durationSec}s · {take.sizeKb} KB
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                      {take.deviceLabel} · {take.createdAt}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handlePlayTake(take)}
                        className="mx-btn-primary inline-flex items-center gap-1.5 py-1.5 px-3 text-xs"
                      >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {isPlaying ? 'Stop' : 'Play Take'}
                      </button>
                      <a
                        href={take.url}
                        download={`${take.name.replace(/\s+/g, '_')}.webm`}
                        className="mx-btn-ghost inline-flex items-center gap-1.5 py-1.5 px-3 text-xs"
                      >
                        <Download className="h-3.5 w-3.5 text-cyan-400" />
                        .webm
                      </a>
                      <button
                        type="button"
                        onClick={() => handleSendToDaw(take)}
                        className="mx-btn-gold inline-flex items-center gap-1.5 py-1.5 px-3 text-xs"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Send to DAW
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTake(take.id)}
                        className="ml-auto text-rose-400 hover:text-rose-300 p-1.5 cursor-pointer"
                        aria-label="Delete take"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
