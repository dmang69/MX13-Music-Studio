import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/engine';

interface WaveformCanvasProps {
  height?: number;
  barCount?: number;
  accent?: string;
  playing?: boolean;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  height = 56,
  barCount = 48,
  accent = '#00E5FF',
  playing = false,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = ref.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const freq = audioEngine.getFrequencyData();
      const gap = 3;
      const barW = Math.max(2, (w - gap * barCount) / barCount);
      const t = performance.now() / 600;

      for (let i = 0; i < barCount; i++) {
        const bin = Math.floor((i / barCount) * Math.min(48, freq.length));
        const liveAmp = (freq[bin] || 0) / 255;
        const idleAmp = 0.14 + 0.12 * Math.sin(i * 0.45 + t) * Math.cos(i * 0.21);
        const amp = playing ? Math.max(0.12, liveAmp * 0.92 + idleAmp * 0.25) : Math.max(0.1, idleAmp);
        const bh = Math.max(4, amp * (h - 6));
        const x = i * (barW + gap);
        const y = (h - bh) / 2;

        const grad = ctx.createLinearGradient(0, y, 0, y + bh);
        grad.addColorStop(0, accent);
        grad.addColorStop(0.55, '#9B5CFF');
        grad.addColorStop(1, '#F5B700');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, bh, 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [barCount, accent, playing]);

  return (
    <canvas
      ref={ref}
      width={480}
      height={height}
      className="w-full rounded-lg"
      style={{ height }}
      aria-label="Live audio spectrum waveform"
    />
  );
};
