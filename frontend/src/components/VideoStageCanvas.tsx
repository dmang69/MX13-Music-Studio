import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/engine';
import { resolveMediaUrl } from '../api/client';
import type { VideoProject, Track } from '../types';

interface VideoStageCanvasProps {
  video?: VideoProject | null;
  track?: Track | null;
  artistAvatar?: string;
  artistName?: string;
  aspect?: '9:16' | '16:9' | '1:1';
  filter?: string;
  showSubtitles?: boolean;
  playing?: boolean;
  currentTime?: number;
}

export const VideoStageCanvas: React.FC<VideoStageCanvasProps> = ({
  video,
  track,
  artistAvatar,
  artistName = 'MX13 Artist',
  aspect = '9:16',
  filter = 'cinematic',
  showSubtitles = true,
  playing = false,
  currentTime = 0,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const dims =
    aspect === '9:16'
      ? { w: 360, h: 640 }
      : aspect === '16:9'
        ? { w: 640, h: 360 }
        : { w: 460, h: 460 };

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = resolveMediaUrl(artistAvatar || track?.cover_url || '/assets/album-rabbit-holes.png');
    img.onload = () => {
      imgRef.current = img;
    };
  }, [artistAvatar, track?.cover_url]);

  useEffect(() => {
    let raf = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { w, h } = dims;
      const now = performance.now() / 1000;
      const freq = audioEngine.getFrequencyData();
      let bass = 0;
      for (let i = 0; i < 8; i++) bass += (freq[i] || 0) / 255;
      bass /= 8;
      const pulse = playing ? bass : 0.18 + 0.08 * Math.sin(now * 2.2);

      // Midnight backdrop
      ctx.fillStyle = '#07090E';
      ctx.fillRect(0, 0, w, h);

      // Artwork with Ken Burns camera motion
      const img = imgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        const zoom = 1.06 + 0.05 * Math.sin(now * 0.45) + pulse * 0.04;
        const panX = Math.sin(now * 0.32) * 14;
        const panY = Math.cos(now * 0.28) * 10;
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.filter =
          filter === 'neon'
            ? 'contrast(1.18) saturate(1.35)'
            : filter === 'noir'
              ? 'grayscale(0.7) contrast(1.25)'
              : filter === 'gold'
                ? 'sepia(0.25) saturate(1.2) contrast(1.1)'
                : 'contrast(1.08) saturate(1.12)';
        ctx.drawImage(img, (w - dw) / 2 + panX, (h - dh) / 2 + panY, dw, dh);
        ctx.restore();
      }

      // Atmospheric energy vignette
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(7,9,14,0.45)');
      grad.addColorStop(0.5, 'rgba(155,92,255,0.12)');
      grad.addColorStop(1, 'rgba(7,9,14,0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Reactive cyan/gold energy ring
      ctx.save();
      ctx.strokeStyle = `rgba(0, 229, 255, ${0.22 + pulse * 0.55})`;
      ctx.lineWidth = 2 + pulse * 4;
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.42, Math.min(w, h) * (0.26 + pulse * 0.05), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Audio reactive bars along bottom
      const bars = 32;
      const bw = (w - 40) / bars;
      for (let i = 0; i < bars; i++) {
        const val = playing ? (freq[i] || 20) / 255 : 0.15 + 0.12 * Math.sin(now * 3 + i * 0.5);
        const bh = Math.max(4, val * 44);
        ctx.fillStyle = i % 3 === 0 ? '#00E5FF' : i % 3 === 1 ? '#F5B700' : '#9B5CFF';
        ctx.fillRect(20 + i * bw, h - 18 - bh, Math.max(2, bw - 3), bh);
      }

      // Top HUD pill
      ctx.fillStyle = 'rgba(7,9,14,0.72)';
      ctx.beginPath();
      ctx.roundRect(14, 14, Math.min(w - 28, 250), 28, 8);
      ctx.fill();
      ctx.fillStyle = '#00E5FF';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(`MX13 VIDEO STAGE · ${aspect} · ${video?.resolution || '1080p'}`, 24, 32);

      // Synced lyric caption
      if (showSubtitles) {
        const scenes = video?.scenes || [];
        const lyricsLines = (track?.lyrics || '')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('['));
        let activeLine = track?.title || 'MX13 Music Studios';
        if (scenes.length > 0) {
          const idx = Math.floor((currentTime / Math.max(1, (track?.duration_sec || 120) / scenes.length))) % scenes.length;
          activeLine = scenes[idx]?.lyric_line || activeLine;
        } else if (lyricsLines.length > 0) {
          const idx = Math.floor(currentTime / 4) % lyricsLines.length;
          activeLine = lyricsLines[idx];
        }

        ctx.fillStyle = 'rgba(7,9,14,0.78)';
        ctx.beginPath();
        ctx.roundRect(18, h - 122, w - 36, 56, 12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(245,183,0,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#F5B700';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(artistName.toUpperCase(), w / 2, h - 103);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 14px "Space Grotesk", sans-serif';
        const clipped = activeLine.length > 42 ? activeLine.slice(0, 40) + '…' : activeLine;
        ctx.fillText(clipped, w / 2, h - 81);
        ctx.textAlign = 'start';
      }

      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [dims.w, dims.h, aspect, filter, showSubtitles, playing, currentTime, video, track, artistName]);

  return (
    <div className="flex items-center justify-center rounded-xl bg-[#05070B] p-3 border border-[var(--border-subtle)] overflow-hidden">
      <canvas
        ref={canvasRef}
        width={dims.w}
        height={dims.h}
        className="rounded-lg shadow-2xl max-h-[420px] w-auto h-auto object-contain"
        aria-label="Live lyric-synced music video stage"
      />
    </div>
  );
};
