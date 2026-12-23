import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Coins,
  Dices,
  Disc3,
  FileText,
  Film,
  GitBranch,
  Layers,
  Maximize2,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';
import { OriginBadge } from '../components/StudioPrimitives';
import type { CreationMode, Track, TrackVersion } from '../types';

const GENRES = [
  'Alternative Rock',
  'Outlaw Country',
  'Country Rock',
  'Classic Rock',
  'Pop',
  'Electro-Pop',
  'Hip-Hop',
  'Dark Trap',
  'R&B',
  'Indie Soul',
  'Folk / Acoustic',
  'Blues Rock',
  'Jazz',
  'Funk',
  'Punk Rock',
  'Cyber-Metal',
  'Heavy Metal',
  'Dark Synth-Rock',
  'Synthwave',
  'Industrial Bass',
  'EDM / House',
  'Lo-Fi Beats',
  'Reggae / Dub',
  'Afrobeats',
  'Gospel / Choir',
  'Cinematic Electronic',
  'Ambient Score',
];

const KEYS = [
  'C Major', 'C Minor',
  'C# Major', 'C# Minor',
  'D Major', 'D Minor',
  'Eb Major', 'Eb Minor',
  'E Major', 'E Minor',
  'F Major', 'F Minor',
  'F# Major', 'F# Minor',
  'G Major', 'G Minor',
  'Ab Major', 'Ab Minor',
  'A Major', 'A Minor',
  'Bb Major', 'Bb Minor',
  'B Major', 'B Minor',
];

const TIME_SIGNATURES = ['4/4', '3/4', '6/8', '5/4', '7/8'];

const MOODS = [
  'Gritty Honest Drive',
  'Dark Cinematic',
  'Emotional Melancholic',
  'Heroic High-Voltage',
  'Warm Intimate',
  'Uplifting Anthemic',
  'Melancholic Atmospheric',
  'Gritty Noir Suspense',
  'Euphoric Neon Drive',
  'Aggressive Arena',
  'Late-Night Chill',
  'Soulful Nostalgic',
  'Romantic Acoustic',
  'Rebellious Raw',
  'Menacing Acid Tension',
  'Triumphant Orchestral',
  'Hypnotic Groove',
];

const PRODUCTION_ERAS = [
  'Modern Studio',
  'Nashville Live Room',
  '70s Warm Analog',
  '80s Gated Synth',
  '90s Tape Crunch',
  'Lo-Fi Vinyl',
  'Acoustic Unplugged',
  'Cinematic Wide',
  'Club Loud Master',
];

const GROOVE_FEELS = [
  'Straight',
  'Swing / Shuffle',
  'Half-Time',
  'Double-Time',
  'Syncopated',
  'Four-on-the-Floor',
];

const VOCAL_STYLES = [
  { id: 'gritty_baritone', label: 'Gritty Baritone' },
  { id: 'raspy_rock', label: 'Raspy Rock Lead' },
  { id: 'smooth_tenor', label: 'Smooth Modern Tenor' },
  { id: 'warm_alto', label: 'Warm Expressive Alto' },
  { id: 'soaring_soprano', label: 'Soaring Pop Soprano' },
  { id: 'soulful_belt', label: 'Soulful R&B Belt' },
  { id: 'rap_cadence', label: 'Crisp Rap Cadence' },
  { id: 'melodic_autotune', label: 'Melodic Tuned Hook' },
  { id: 'intimate_whisper', label: 'Intimate Whisper / Folk' },
  { id: 'spoken_word', label: 'Spoken Word / Narrator' },
  { id: 'heavy_screamed', label: 'Heavy Screamed / Metal' },
];

const VOCAL_EFFECTS = [
  { id: 'studio_clean', label: 'Dry Studio Clean' },
  { id: 'lush_reverb', label: 'Lush Hall Reverb' },
  { id: 'double_tracked', label: 'Double-Tracked Wide' },
  { id: 'harmony_stack', label: 'Layered Harmony Stack' },
  { id: 'radio_lofi', label: 'Vintage Radio Lo-Fi' },
  { id: 'megaphone_grit', label: 'Tube Drive / Grit' },
];

const STYLE_TAG_CHIPS = [
  'desolate',
  'emotional',
  'deep 808',
  'dark folk',
  'analog tape warmth',
  'anthemic chorus',
  'live room drums',
  'overdrive tube guitar',
  'acoustic fingerpicking',
  'soulful harmonies',
  'wide stereo pads',
  'raw live vocal',
];

const DURATION_PRESETS = [
  { sec: 8, label: '8s Preview' },
  { sec: 12, label: '12s Preview' },
  { sec: 30, label: '30s Hook' },
  { sec: 60, label: '1:00 Verse+Chorus' },
  { sec: 120, label: '2:00 Short' },
  { sec: 180, label: '3:00 Full' },
  { sec: 240, label: '4:00 Extended' },
];

const INSTRUMENT_POOL = [
  'Acoustic Guitar',
  'Electric Overdrive Guitar',
  'Analog Bass',
  'Live Room Drums',
  '808 Sub',
  'Lead Synth',
  'Rhodes Electric Piano',
  'Grand Piano',
  'Hammond Organ',
  'Pedal Steel',
  'Harmonica',
  'Cello Strings',
  'Brass Hits',
  'Saxophone',
  'Atmospheric Pad',
  'Arpeggiator',
  'Distorted Guitars',
  'Punchy Drums',
  'Percussion Shaker',
  'Choir Pads',
];

const SECTION_PRESETS = [
  'Intro',
  'Verse 1',
  'Pre-Chorus',
  'Chorus',
  'Verse 2',
  'Bridge',
  'Drop',
  'Guitar Solo',
  'Spoken Word',
  'Fade Out',
  'Outro',
];

interface StylePreset {
  name: string;
  genre: string;
  subgenre: string;
  bpm: number;
  key: string;
  timeSignature: string;
  mood: string;
  era: string;
  groove: string;
  vocalStyle: string;
  stylePrompt: string;
  instruments: string[];
}

const STYLE_PRESETS: StylePreset[] = [
  {
    name: 'Outlaw Country Rock',
    genre: 'Outlaw Country',
    subgenre: 'Southern Rock',
    bpm: 118,
    key: 'D Minor',
    timeSignature: '4/4',
    mood: 'Gritty Honest Drive',
    era: 'Nashville Live Room',
    groove: 'Straight',
    vocalStyle: 'raspy_rock',
    stylePrompt: 'outlaw country rock, warm tube amp overdrive, live room snare, pedal steel shimmer, raw storytelling grit',
    instruments: ['Electric Overdrive Guitar', 'Acoustic Guitar', 'Analog Bass', 'Live Room Drums', 'Pedal Steel'],
  },
  {
    name: 'Dark Folk / Deep 808 Ballad',
    genre: 'Folk / Acoustic',
    subgenre: 'Dark Atmospheric Ballad',
    bpm: 86,
    key: 'E Minor',
    timeSignature: '6/8',
    mood: 'Emotional Melancholic',
    era: 'Lo-Fi Vinyl',
    groove: 'Half-Time',
    vocalStyle: 'intimate_whisper',
    stylePrompt: 'desolate, emotional, deep 808, dark folk, intimate acoustic fingerpicking, haunted room reverb',
    instruments: ['Acoustic Guitar', '808 Sub', 'Cello Strings', 'Atmospheric Pad'],
  },
  {
    name: 'Dark Synthwave',
    genre: 'Synthwave',
    subgenre: 'Analog Neon Electronic',
    bpm: 120,
    key: 'A Minor',
    timeSignature: '4/4',
    mood: 'Euphoric Neon Drive',
    era: '80s Gated Synth',
    groove: 'Four-on-the-Floor',
    vocalStyle: 'smooth_tenor',
    stylePrompt: 'retro-futuristic analog synthwave, Juno arpeggios, gated reverb snare, wide stereo chorus hook',
    instruments: ['Lead Synth', 'Analog Bass', 'Arpeggiator', 'Atmospheric Pad', 'Punchy Drums'],
  },
  {
    name: 'Modern Radio Pop',
    genre: 'Pop',
    subgenre: 'Anthemic Modern Pop',
    bpm: 124,
    key: 'G Major',
    timeSignature: '4/4',
    mood: 'Uplifting Anthemic',
    era: 'Modern Studio',
    groove: 'Four-on-the-Floor',
    vocalStyle: 'soaring_soprano',
    stylePrompt: 'polished radio pop, crisp vocal layering, bright sidechained chords, huge stadium hook',
    instruments: ['Lead Synth', 'Grand Piano', 'Punchy Drums', 'Analog Bass', 'Atmospheric Pad'],
  },
  {
    name: '90s Boom-Bap / Hip-Hop',
    genre: 'Hip-Hop',
    subgenre: 'Golden Era Street Rap',
    bpm: 94,
    key: 'F# Minor',
    timeSignature: '4/4',
    mood: 'Rebellious Raw',
    era: '90s Tape Crunch',
    groove: 'Swing / Shuffle',
    vocalStyle: 'rap_cadence',
    stylePrompt: 'gritty 90s boom-bap hip-hop, dusty vinyl drums, sparse minor piano chops, deep warm bassline',
    instruments: ['808 Sub', 'Grand Piano', 'Punchy Drums', 'Saxophone'],
  },
  {
    name: 'Indie Soul Acoustic',
    genre: 'Indie Soul',
    subgenre: 'Warm Acoustic R&B',
    bpm: 88,
    key: 'E Major',
    timeSignature: '6/8',
    mood: 'Warm Intimate',
    era: '70s Warm Analog',
    groove: 'Swing / Shuffle',
    vocalStyle: 'warm_alto',
    stylePrompt: 'intimate ribbon-mic indie soul, warm Rhodes electric piano, fingerpicked acoustic guitar, brushed snare',
    instruments: ['Acoustic Guitar', 'Rhodes Electric Piano', 'Analog Bass', 'Live Room Drums'],
  },
  {
    name: 'Cyber-Metal Arena',
    genre: 'Cyber-Metal',
    subgenre: 'Industrial Arena Metal',
    bpm: 132,
    key: 'D Minor',
    timeSignature: '4/4',
    mood: 'Aggressive Arena',
    era: 'Modern Studio',
    groove: 'Double-Time',
    vocalStyle: 'gritty_baritone',
    stylePrompt: 'heavy cyber-metal, drop-D distorted guitars, industrial synth bass, double-kick drums, soaring anthem hook',
    instruments: ['Distorted Guitars', 'Analog Bass', 'Lead Synth', 'Punchy Drums', 'Atmospheric Pad'],
  },
  {
    name: 'Blues Rock Live',
    genre: 'Blues Rock',
    subgenre: 'Electric Roadhouse Blues',
    bpm: 104,
    key: 'E Minor',
    timeSignature: '6/8',
    mood: 'Soulful Nostalgic',
    era: '70s Warm Analog',
    groove: 'Swing / Shuffle',
    vocalStyle: 'raspy_rock',
    stylePrompt: 'raw roadhouse blues rock, singing tube guitar bends, Hammond B3 organ, live room feel',
    instruments: ['Electric Overdrive Guitar', 'Hammond Organ', 'Analog Bass', 'Live Room Drums', 'Harmonica'],
  },
];

interface CostEstimate {
  estimated_credits: number;
  estimated_cad: number;
  breakdown: Record<string, unknown> | string[];
}

interface VoiceProfileItem {
  id: string;
  name: string;
  timbre?: string;
  voice_type?: string;
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const AiMusicGenerator: React.FC = () => {
  const {
    artists,
    tracks,
    jobs,
    providers,
    activeMode,
    activeTrack,
    setActiveMode,
    setActiveTrack,
    setActiveWorkspace,
    refreshAll,
    notify,
  } = useStudio();

  const lyricsRef = useRef<HTMLTextAreaElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  // Structural UI controls (Suno-inspired collapsible progressive disclosure)
  const [complexity, setComplexity] = useState<'simple' | 'advanced'>('advanced');
  const [lyricsOpen, setLyricsOpen] = useState<boolean>(true);
  const [stylesOpen, setStylesOpen] = useState<boolean>(true);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState<boolean>(false);
  const [showStylePresets, setShowStylePresets] = useState<boolean>(false);
  const [showVoicePicker, setShowVoicePicker] = useState<boolean>(false);
  const [expandedEditor, setExpandedEditor] = useState<'lyrics' | 'styles' | null>(null);
  const [rightTab, setRightTab] = useState<'songs' | 'queue' | 'versions'>('songs');
  const [feedSearch, setFeedSearch] = useState<string>('');
  const [uploadingAudio, setUploadingAudio] = useState<boolean>(false);

  // Song creation fields
  const [title, setTitle] = useState('Neon Overdrive');
  const [prompt, setPrompt] = useState(
    'Dark futuristic synth-rock anthem with punchy analog bass, soaring chorus hooks, and midnight rain atmosphere.'
  );
  const [stylePrompt, setStylePrompt] = useState(
    'anthem synth-rock, analog tape warmth, driving bassline, wide stereo chorus, live room drums'
  );
  const [negativePrompt, setNegativePrompt] = useState('');
  const [lyrics, setLyrics] = useState(
    '[Intro]\nStatic rises over Sector 13\n[Verse 1]\nMidnight engines humming in the neon rain\nEvery signal burning through the steel domain\n[Chorus]\nLeave the outdated behind, ignite the chrome\nWe own the frequency, we build the throne'
  );
  const [artistId, setArtistId] = useState<string>('');
  const [genre, setGenre] = useState('Dark Synth-Rock');
  const [subgenre, setSubgenre] = useState('Anthemic Synth-Rock');
  const [bpm, setBpm] = useState(124);
  const [musicalKey, setMusicalKey] = useState('D Minor');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [mood, setMood] = useState('Dark Cinematic');
  const [productionEra, setProductionEra] = useState('Modern Studio');
  const [grooveFeel, setGrooveFeel] = useState('Straight');
  const [energy, setEnergy] = useState(84);
  const [durationSec, setDurationSec] = useState(12);
  const [styleWeight, setStyleWeight] = useState(75);
  const [weirdness, setWeirdness] = useState(35);
  const [referenceInfluence, setReferenceInfluence] = useState(60);
  const [seedInput, setSeedInput] = useState('');
  const [explicitLyrics, setExplicitLyrics] = useState(false);

  const [instruments, setInstruments] = useState<string[]>(['Analog Bass', 'Lead Synth', 'Punchy Drums']);
  const [customInstrument, setCustomInstrument] = useState('');

  // Vocal setup
  const [vocalMode, setVocalMode] = useState<'instrumental' | 'solo' | 'duet' | 'group'>('solo');
  const [vocalGender, setVocalGender] = useState<'auto' | 'male' | 'female' | 'mixed'>('auto');
  const [vocalStyle, setVocalStyle] = useState('gritty_baritone');
  const [vocalEffect, setVocalEffect] = useState('studio_clean');
  const [voiceProfileId, setVoiceProfileId] = useState('');
  const [voiceProfiles, setVoiceProfiles] = useState<VoiceProfileItem[]>([]);
  const [language, setLanguage] = useState('en');

  const [structure, setStructure] = useState<string[]>(['Intro', 'Verse 1', 'Pre-Chorus', 'Chorus', 'Bridge', 'Outro']);
  const [batchCount, setBatchCount] = useState<number>(1);
  const [providerId, setProviderId] = useState<string>('');
  const [draftingLyrics, setDraftingLyrics] = useState(false);

  // Audio-to-music reference & section edit
  const [sourceTrackId, setSourceTrackId] = useState<string>('');
  const [referenceFileName, setReferenceFileName] = useState<string>('');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState<boolean>(false);
  const [sectionEditInstruction, setSectionEditInstruction] = useState<string>('');

  // State & results
  const [costEstimate, setCostEstimate] = useState<CostEstimate | null>(null);
  const [generating, setGenerating] = useState(false);
  const [lastResult, setLastResult] = useState<{
    tracks: Track[];
    disclosure: string;
    generation_source: string;
  } | null>(null);

  // Version comparison & section regen
  const [compareTrackId, setCompareTrackId] = useState<string>('');
  const [versions, setVersions] = useState<TrackVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [newVerLabel, setNewVerLabel] = useState('Chorus Lift +6 BPM');
  const [newVerNotes, setNewVerNotes] = useState('Tighten chorus energy and raise tempo slightly.');
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [audioState, setAudioState] = useState(audioEngine.getState());

  useEffect(() => {
    return audioEngine.subscribe(() => setAudioState(audioEngine.getState()));
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ voices: VoiceProfileItem[] }>('/api/v1/studio/voices')
      .then((res) => {
        if (!cancelled) setVoiceProfiles(res.voices || []);
      })
      .catch(() => {
        if (!cancelled) setVoiceProfiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const quickPrompt = sessionStorage.getItem('mx13_quick_prompt');
    if (quickPrompt) {
      setPrompt(quickPrompt);
      const words = quickPrompt.split(/\s+/).slice(0, 4).join(' ').replace(/[^a-zA-Z0-9\s-]/g, '').trim();
      if (words) setTitle(words.charAt(0).toUpperCase() + words.slice(1));
      sessionStorage.removeItem('mx13_quick_prompt');
    }
    const remixId = sessionStorage.getItem('mx13_remix_track_id');
    if (remixId && tracks.length > 0) {
      const found = tracks.find((t) => t.id === remixId);
      if (found) {
        setSourceTrackId(found.id);
        setTitle(`${found.title} (MX13 Remix)`);
        setGenre(found.genre || 'Alternative Rock');
        setBpm(found.bpm || 124);
        setMusicalKey(found.musical_key || 'D Minor');
        setPrompt(found.prompt || prompt);
        setLyrics(found.lyrics || lyrics);
        setCompareTrackId(found.id);
        setAuthorizationConfirmed(true);
        setMoreOptionsOpen(true);
      }
      sessionStorage.removeItem('mx13_remix_track_id');
    } else if (!compareTrackId && (activeTrack?.id || tracks[0]?.id)) {
      setCompareTrackId(activeTrack?.id || tracks[0]?.id || '');
    }
  }, [tracks, activeTrack]);

  useEffect(() => {
    if (!artistId && artists.length > 0) {
      setArtistId(artists[0].id);
    }
  }, [artists, artistId]);

  useEffect(() => {
    let cancelled = false;
    const fetchEstimate = async () => {
      try {
        const res = await apiRequest<CostEstimate>('/api/v1/ai/estimate-cost', {
          method: 'POST',
          body: JSON.stringify({
            mode: activeMode,
            duration_sec: durationSec,
            batch_count: batchCount,
            provider_id: providerId || null,
          }),
        });
        if (!cancelled && res) setCostEstimate(res);
      } catch {
        if (!cancelled) {
          const base = activeMode === 'song_video' ? 8 : activeMode === 'song_only' ? 5 : 4;
          const totalCr = base * batchCount;
          setCostEstimate({
            estimated_credits: totalCr,
            estimated_cad: Number((totalCr * 0.08).toFixed(2)),
            breakdown: { mode: activeMode, base_credits: base, batch_count: batchCount },
          });
        }
      }
    };
    void fetchEstimate();
    return () => {
      cancelled = true;
    };
  }, [activeMode, durationSec, batchCount, providerId]);

  useEffect(() => {
    if (!compareTrackId) {
      setVersions([]);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoadingVersions(true);
      try {
        const res = await apiRequest<{ track: Track; versions: TrackVersion[] }>(
          `/api/v1/studio/tracks/${compareTrackId}`
        );
        if (!cancelled) setVersions(res.versions || []);
      } catch {
        if (!cancelled) setVersions([]);
      } finally {
        if (!cancelled) setLoadingVersions(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [compareTrackId, tracks]);

  const hasLiveProvider = useMemo(
    () =>
      providers.some(
        (p) =>
          p.configured &&
          p.enabled &&
          (p.category === 'music' || p.category === 'video' || p.category === 'audio' || p.id === 'huggingface')
      ),
    [providers]
  );

  const lyricStats = useMemo(() => {
    const trimmed = lyrics.trim();
    if (!trimmed) return { lines: 0, words: 0, sections: 0 };
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const sections = lines.filter((l) => /^\[.+\]$/.test(l.trim())).length;
    const words = trimmed.replace(/\[[^\]]+\]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    return { lines: lines.length, words, sections };
  }, [lyrics]);

  const filteredFeedTracks = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.genre || '').toLowerCase().includes(q) ||
        (t.prompt || '').toLowerCase().includes(q) ||
        (t.musical_key || '').toLowerCase().includes(q)
    );
  }, [tracks, feedSearch]);

  const applyStylePreset = (preset: StylePreset) => {
    setGenre(preset.genre);
    setSubgenre(preset.subgenre);
    setBpm(preset.bpm);
    setMusicalKey(preset.key);
    setTimeSignature(preset.timeSignature);
    setMood(preset.mood);
    setProductionEra(preset.era);
    setGrooveFeel(preset.groove);
    setVocalStyle(preset.vocalStyle);
    setStylePrompt(preset.stylePrompt);
    setInstruments(preset.instruments);
    notify(`Applied style preset: ${preset.name}`, 'info');
  };

  const randomizeStylePreset = () => {
    const pick = STYLE_PRESETS[Math.floor(Math.random() * STYLE_PRESETS.length)];
    applyStylePreset(pick);
  };

  const enhanceStylePrompt = () => {
    const extras = [genre.toLowerCase(), mood.toLowerCase(), `${bpm} bpm`, productionEra.toLowerCase(), ...instruments.slice(0, 3).map((i) => i.toLowerCase())];
    const current = stylePrompt.split(',').map((s) => s.trim()).filter(Boolean);
    const lowerSet = new Set(current.map((s) => s.toLowerCase()));
    for (const ex of extras) {
      if (ex && !lowerSet.has(ex)) {
        current.push(ex);
        lowerSet.add(ex);
      }
    }
    setStylePrompt(current.join(', '));
    notify('Enhanced style tags with active genre, era, tempo & instrumentation.', 'success');
  };

  const toggleStyleTag = (tag: string) => {
    const existing = stylePrompt.split(',').map((t) => t.trim()).filter(Boolean);
    const idx = existing.findIndex((t) => t.toLowerCase() === tag.toLowerCase());
    if (idx >= 0) existing.splice(idx, 1);
    else existing.push(tag.toLowerCase());
    setStylePrompt(existing.join(', '));
  };

  const insertLyricTag = (tagName: string) => {
    const marker = `[${tagName}]`;
    const el = lyricsRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const prefix = start > 0 && lyrics[start - 1] !== '\n' ? '\n' : '';
      const inserted = `${prefix}${marker}\n`;
      const next = lyrics.slice(0, start) + inserted + lyrics.slice(end);
      setLyrics(next);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + inserted.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      setLyrics((prev) => `${prev.trim() ? prev.trim() + '\n\n' : ''}${marker}\n`);
    }
  };

  const syncStructureFromLyrics = () => {
    const matches = Array.from(lyrics.matchAll(/^\[([^\]]+)\]/gm)).map((m) => m[1].trim()).filter(Boolean);
    if (matches.length === 0) {
      notify('No [Section] tags found in lyrics yet. Insert tags like [Verse 1] or [Chorus] first.', 'warning');
      return;
    }
    setStructure(matches.slice(0, 12));
    notify(`Synced ${matches.length} song structure sections from lyrics.`, 'success');
  };

  const handleDraftLyrics = async () => {
    setDraftingLyrics(true);
    try {
      const res = await apiRequest<{ reply?: string }>('/api/v1/ai/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          role: 'Lyric Writer & Editor',
          message: `Write original song lyrics ONLY (with [Intro], [Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Bridge], [Outro] tags) for a ${genre} (${subgenre || mood}) song titled "${title || 'Untitled'}". Concept: ${prompt}. Style: ${stylePrompt}. Structure: ${structure.join(' -> ')}.`,
        }),
      });
      const reply = (res?.reply || '').trim();
      if (reply && /\[.+\]/.test(reply)) {
        setLyrics(reply);
        notify('Drafted structured lyrics via Lyric Writer Agent.', 'success');
      } else {
        const sections = structure.length > 0 ? structure : ['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Bridge', 'Outro'];
        const topic = title.trim() || 'Midnight Road';
        const template = sections
          .map((sec) => {
            const lower = sec.toLowerCase();
            if (lower.includes('chorus')) {
              return `[${sec}]\nTurn up the lights on ${topic}\nEvery beat pulls us back into the flame\nHold the line through the static and the noise\nNothing left to lose, remember the name`;
            }
            if (lower.includes('bridge')) {
              return `[${sec}]\nSlow the pulse down, let the guitars breathe\nEvery shadow fades when we believe`;
            }
            if (lower.includes('intro') || lower.includes('outro') || lower.includes('solo') || lower.includes('drop')) {
              return `[${sec}]\n(${genre} · ${bpm} BPM · ${musicalKey})`;
            }
            return `[${sec}]\nDriving down the highway under ${mood.toLowerCase()} skies\nCounting every mile with fire in our eyes`;
          })
          .join('\n\n');
        setLyrics(template);
        notify('Built structured lyric draft from your Song Setup.', 'info');
      }
    } catch {
      notify('Could not reach AI Songwriter; edit lyrics directly or load from an existing track.', 'warning');
    } finally {
      setDraftingLyrics(false);
    }
  };

  const handleAudioReferenceUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingAudio(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await apiRequest('/api/v1/studio/uploads', { method: 'POST', body: form });
      setReferenceFileName(file.name);
      setMoreOptionsOpen(true);
      notify(`Uploaded audio reference "${file.name}" to studio library. Confirm rights checkbox in More Options to remix.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Audio upload failed', 'error');
    } finally {
      setUploadingAudio(false);
    }
  };

  const toggleInstrument = (inst: string) => {
    setInstruments((prev) => (prev.includes(inst) ? prev.filter((i) => i !== inst) : [...prev, inst]));
  };

  const addCustomInstrument = () => {
    const trimmed = customInstrument.trim();
    if (!trimmed) return;
    if (!instruments.includes(trimmed)) setInstruments((prev) => [...prev, trimmed]);
    setCustomInstrument('');
  };

  const moveSection = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= structure.length) return;
    setStructure((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeSection = (index: number) => setStructure((prev) => prev.filter((_, i) => i !== index));
  const addSection = (sec: string) => setStructure((prev) => [...prev, sec]);

  const handleGenerate = async () => {
    const usingReference = Boolean(sourceTrackId || referenceFileName);
    if (usingReference && !authorizationConfirmed) {
      setMoreOptionsOpen(true);
      notify('Confirm reference audio rights authorization in More Options before generating a remix.', 'warning');
      return;
    }
    const effectiveTitle = title.trim() || 'Untitled MX13 Session';
    setGenerating(true);
    try {
      const effectiveVocalStyle =
        vocalMode === 'instrumental'
          ? 'instrumental'
          : vocalMode === 'group'
            ? `group_choir_${vocalStyle}`
            : vocalStyle;
      const parsedSeed = seedInput.trim() ? Number.parseInt(seedInput.trim(), 10) : null;

      const res = await apiRequest<{
        job: { generation_source?: string };
        tracks: Track[];
        video_project?: { id: string } | null;
        disclosure: string;
      }>('/api/v1/studio/generate', {
        method: 'POST',
        body: JSON.stringify({
          mode: activeMode,
          title: effectiveTitle,
          prompt: prompt.trim(),
          style_prompt: stylePrompt.trim(),
          negative_prompt: negativePrompt.trim(),
          lyrics: vocalMode === 'instrumental' ? '' : lyrics,
          artist_id: artistId || null,
          genre,
          subgenre,
          bpm,
          musical_key: musicalKey,
          time_signature: timeSignature,
          mood,
          production_era: productionEra,
          groove_feel: grooveFeel,
          energy,
          duration_sec: durationSec,
          style_weight: styleWeight,
          weirdness,
          reference_influence: referenceInfluence,
          seed: Number.isFinite(parsedSeed) ? parsedSeed : null,
          explicit: explicitLyrics,
          instruments,
          vocal_style: effectiveVocalStyle,
          vocal_gender: vocalMode === 'instrumental' ? 'instrumental' : vocalGender,
          vocal_effect: vocalEffect,
          voice_profile_id: voiceProfileId || null,
          duet_mode: vocalMode === 'duet',
          language,
          structure,
          provider_id: providerId || null,
          batch_count: batchCount,
          source_track_id: sourceTrackId || null,
          section_edit_instruction: sectionEditInstruction.trim() || null,
          authorization_confirmed: authorizationConfirmed || !usingReference,
        }),
      });

      const created = res.tracks || [];
      setLastResult({
        tracks: created,
        disclosure: res.disclosure || '',
        generation_source: res.job?.generation_source || created[0]?.generation_source || 'DEMO_SYNTH_PREVIEW',
      });
      await refreshAll();
      if (created.length > 0) {
        setActiveTrack(created[0]);
        setCompareTrackId(created[0].id);
        setRightTab('songs');
        audioEngine.loadTrack(created[0], true);
      }
      notify(
        `Created ${activeMode.replace('_', ' ')} (${res.job?.generation_source || 'DEMO_SYNTH_PREVIEW'})`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateVersion = async () => {
    if (!compareTrackId) return;
    setCreatingVersion(true);
    try {
      const targetTrack = tracks.find((t) => t.id === compareTrackId);
      const res = await apiRequest<{ version: TrackVersion; track: Track }>(
        `/api/v1/studio/tracks/${compareTrackId}/versions`,
        {
          method: 'POST',
          body: JSON.stringify({
            label: newVerLabel.trim() || 'Section Revision',
            notes: newVerNotes.trim(),
            bpm: targetTrack ? Math.min(200, targetTrack.bpm + 4) : bpm,
            musical_key: targetTrack?.musical_key || musicalKey,
            re_synthesize: true,
          }),
        }
      );
      setVersions((prev) => [res.version, ...prev]);
      await refreshAll();
      if (res.track) {
        setActiveTrack(res.track);
        audioEngine.loadTrack(res.track, true);
      }
      notify(`Created version v${res.version.version_number}: ${res.version.label}`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create version', 'error');
    } finally {
      setCreatingVersion(false);
    }
  };

  const compareTrack = tracks.find((t) => t.id === compareTrackId) || activeTrack || tracks[0] || null;
  const isInstrumental = vocalMode === 'instrumental';

  return (
    <div className="space-y-4">
      {/* Hidden file input for + Audio */}
      <input
        ref={audioUploadRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          void handleAudioReferenceUpload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Top Content Mode Tabs + Complexity Toggle + Model Selector Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[var(--bg-graphite)] p-1 border border-[var(--border-subtle)]">
          {(
            [
              { id: 'song_only' as CreationMode, label: 'Songs', icon: Music },
              { id: 'song_video' as CreationMode, label: 'Song + Video', icon: Sparkles },
              { id: 'video_only' as CreationMode, label: 'Visuals', icon: Film },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveMode(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                  selected ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setActiveWorkspace('voice-studio')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-cyan-300 cursor-pointer"
          >
            <Mic className="h-3.5 w-3.5" /> Speech
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkspace('sfx-studio')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-cyan-300 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" /> Sounds
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Simple vs Advanced pill */}
          <div className="flex items-center rounded-xl bg-[var(--bg-graphite)] p-1 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setComplexity('simple')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                complexity === 'simple' ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)]'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => setComplexity('advanced')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                complexity === 'advanced' ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)]'
              }`}
            >
              Advanced
            </button>
          </div>

          {/* Model / Provider Pill Dropdown */}
          <select
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
            aria-label="Active generation model or provider"
            className="rounded-full bg-[var(--bg-graphite)] border border-cyan-400/40 px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-cyan-300 cursor-pointer"
          >
            <option value="">{hasLiveProvider ? 'MX13 · Auto Provider' : 'MX13 · Local Synth'}</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.configured ? '(Ready)' : '(Key Req.)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Compact Honest Execution Disclosure Bar */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
          hasLiveProvider
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
            : 'border-amber-400/35 bg-amber-500/10 text-amber-100'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasLiveProvider ? (
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          )}
          <span className="truncate">
            <strong className="font-mono-tech uppercase">
              {hasLiveProvider ? 'PROVIDER_AI' : 'DEMO_SYNTH_PREVIEW'}
            </strong>{' '}
            —{' '}
            {hasLiveProvider
              ? 'Full Style, Lyrics, Vocal & Exclusion brief routes to your active provider.'
              : 'All Advanced Lyrics, Style & Mix settings save on the track; local synth plays up to 12s WAV preview until a music provider is connected.'}
          </span>
        </div>
        {!hasLiveProvider && (
          <button
            type="button"
            onClick={() => setActiveWorkspace('ai-model-manager')}
            className="rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-400/30 cursor-pointer shrink-0"
          >
            AI Model Manager →
          </button>
        )}
      </div>

      {/* Desktop Two-Column Split (Center Create Column + Right My Songs Feed) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
        {/* CENTER CREATION COLUMN */}
        <div className="xl:col-span-7 space-y-3.5">
          {/* Input Source Row: + Audio and + Voice */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={uploadingAudio}
              onClick={() => audioUploadRef.current?.click()}
              className="mx-panel hover:border-cyan-400/60 rounded-xl px-3.5 py-2.5 flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer transition"
            >
              <Plus className="h-4 w-4 text-cyan-400" />
              <Upload className="h-3.5 w-3.5 text-cyan-300" />
              <span className="truncate">
                {uploadingAudio ? 'Uploading Audio...' : referenceFileName ? `Audio: ${referenceFileName}` : 'Audio'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowVoicePicker((v) => !v)}
              className={`mx-panel rounded-xl px-3.5 py-2.5 flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer transition ${
                showVoicePicker || voiceProfileId ? 'border-purple-400/60 text-purple-200' : 'hover:border-purple-400/50'
              }`}
            >
              <Plus className="h-4 w-4 text-purple-400" />
              <Mic className="h-3.5 w-3.5 text-purple-300" />
              <span className="truncate">
                {voiceProfileId
                  ? `Voice: ${voiceProfiles.find((vp) => vp.id === voiceProfileId)?.name || 'Selected'}`
                  : 'Voice'}
              </span>
            </button>
          </div>

          {/* Quick Inline Voice Selector Drawer (toggled by + Voice) */}
          {showVoicePicker && (
            <div className="mx-panel rounded-xl p-3.5 space-y-2.5 border border-purple-400/35">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-purple-300 flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5" /> Voice Input &amp; Vocal Delivery
                </span>
                <button
                  type="button"
                  onClick={() => setActiveWorkspace('voice-studio')}
                  className="text-[11px] text-cyan-400 hover:underline cursor-pointer"
                >
                  Open Voice Studio →
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={voiceProfileId}
                  onChange={(e) => setVoiceProfileId(e.target.value)}
                  className="mx-input text-xs"
                >
                  <option value="">Default Persona Vocal</option>
                  {voiceProfiles.map((vp) => (
                    <option key={vp.id} value={vp.id}>{vp.name}</option>
                  ))}
                </select>
                <select
                  value={vocalGender}
                  onChange={(e) => setVocalGender(e.target.value as 'auto' | 'male' | 'female' | 'mixed')}
                  className="mx-input text-xs"
                >
                  <option value="auto">Auto Gender</option>
                  <option value="male">Male Vocal</option>
                  <option value="female">Female Vocal</option>
                  <option value="mixed">Mixed / Duet</option>
                </select>
                <select
                  value={vocalStyle}
                  onChange={(e) => setVocalStyle(e.target.value)}
                  className="mx-input text-xs"
                >
                  {VOCAL_STYLES.map((vs) => (
                    <option key={vs.id} value={vs.id}>{vs.label}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* SIMPLE MODE: Single Focused Prompt Card */}
          {complexity === 'simple' ? (
            <div className="mx-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-cyan-300">Song Description</label>
                <label className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInstrumental}
                    onChange={(e) => setVocalMode(e.target.checked ? 'instrumental' : 'solo')}
                    className="accent-cyan-400"
                  />
                  <span>Instrumental</span>
                </label>
              </div>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="mx-input w-full text-sm resize-y"
                placeholder="Describe the song you want to create (mood, story, instruments, energy)..."
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={randomizeStylePreset}
                  className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Dices className="h-3.5 w-3.5" /> Surprise Style
                </button>
                {STYLE_TAG_CHIPS.slice(0, 6).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleStyleTag(tag)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] cursor-pointer ${
                      stylePrompt.toLowerCase().includes(tag.toLowerCase())
                        ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/50'
                        : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* COLLAPSIBLE LYRICS CARD */}
              <div className="mx-panel rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setLyricsOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/[0.02] cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {lyricsOpen ? <ChevronDown className="h-4 w-4 text-purple-400" /> : <ChevronRight className="h-4 w-4 text-purple-400" />}
                    <span className="font-display text-sm font-bold">Lyrics</span>
                    {isInstrumental ? (
                      <span className="rounded-full bg-purple-500/20 border border-purple-400/40 px-2 py-0.5 font-mono-tech text-[10px] text-purple-300">
                        INSTRUMENTAL
                      </span>
                    ) : (
                      <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                        {lyricStats.sections} sec · {lyricStats.words} words
                      </span>
                    )}
                  </div>
                  <span className="font-mono-tech text-[10px] text-purple-300">
                    {vocalMode.toUpperCase()}
                  </span>
                </button>

                {lyricsOpen && (
                  <div className="px-4 pb-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                    {!isInstrumental && (
                      <>
                        {/* Section Metatag Quick Bar */}
                        <div className="flex flex-wrap gap-1">
                          {SECTION_PRESETS.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => insertLyricTag(tag)}
                              className="rounded bg-[var(--bg-midnight)] px-2 py-0.5 font-mono-tech text-[10px] text-purple-300 border border-purple-400/25 hover:border-purple-400/70 cursor-pointer"
                            >
                              [{tag}]
                            </button>
                          ))}
                        </div>

                        <textarea
                          ref={lyricsRef}
                          rows={6}
                          value={lyrics}
                          onChange={(e) => setLyrics(e.target.value)}
                          className="mx-input w-full font-mono-tech text-xs leading-relaxed resize-y"
                          placeholder="Type in your lyrics... Click any [Section] tag above to insert at cursor."
                        />
                      </>
                    )}

                    {/* Bottom Control Bar: Library/Load, AI Magic Wand, Instrumental Toggle Pill, Fullscreen */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isInstrumental && tracks.some((t) => t.lyrics && t.lyrics.trim()) && (
                          <select
                            defaultValue=""
                            aria-label="Load lyrics from existing track"
                            onChange={(e) => {
                              const found = tracks.find((t) => t.id === e.target.value);
                              if (found?.lyrics) {
                                setLyrics(found.lyrics);
                                notify(`Loaded lyrics from "${found.title}"`, 'info');
                              }
                              e.target.value = '';
                            }}
                            className="mx-input py-1 text-[11px] max-w-[165px]"
                          >
                            <option value="">Library Lyrics…</option>
                            {tracks
                              .filter((t) => t.lyrics && t.lyrics.trim())
                              .map((t) => (
                                <option key={t.id} value={t.id}>{t.title}</option>
                              ))}
                          </select>
                        )}
                        {!isInstrumental && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDraftLyrics()}
                              disabled={draftingLyrics}
                              title="AI Draft Structured Lyrics"
                              className="rounded-lg bg-purple-500/20 border border-purple-400/40 px-2.5 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-500/30 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <Wand2 className="h-3.5 w-3.5" />
                              {draftingLyrics ? 'Drafting...' : 'Write Lyrics'}
                            </button>
                            <button
                              type="button"
                              onClick={syncStructureFromLyrics}
                              className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-cyan-300 hover:border-cyan-400/50 cursor-pointer"
                              title="Sync song structure chips from [Section] tags"
                            >
                              Sync Structure
                            </button>
                            <button
                              type="button"
                              onClick={() => setLyrics('')}
                              className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              title="Clear lyrics"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {!isInstrumental && (
                          <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={explicitLyrics}
                              onChange={(e) => setExplicitLyrics(e.target.checked)}
                              className="accent-rose-400"
                            />
                            <span>[E]</span>
                          </label>
                        )}
                        <label
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer border transition ${
                            isInstrumental
                              ? 'bg-purple-500 text-white border-purple-400'
                              : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isInstrumental}
                            onChange={(e) => setVocalMode(e.target.checked ? 'instrumental' : 'solo')}
                            className="sr-only"
                          />
                          <span>Instrumental</span>
                        </label>
                        {!isInstrumental && (
                          <button
                            type="button"
                            onClick={() => setExpandedEditor('lyrics')}
                            className="rounded-lg p-1.5 bg-[var(--bg-midnight)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-cyan-300 cursor-pointer"
                            title="Expand full-screen lyrics editor"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* COLLAPSIBLE STYLES CARD */}
              <div className="mx-panel rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setStylesOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/[0.02] cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {stylesOpen ? <ChevronDown className="h-4 w-4 text-cyan-400" /> : <ChevronRight className="h-4 w-4 text-cyan-400" />}
                    <span className="font-display text-sm font-bold">Styles</span>
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      {stylePrompt.length} chars
                    </span>
                  </div>
                  <span className="text-[11px] text-cyan-300 truncate max-w-[200px]">{genre} · {bpm} BPM</span>
                </button>

                {stylesOpen && (
                  <div className="px-4 pb-4 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                    <textarea
                      rows={3}
                      value={stylePrompt}
                      onChange={(e) => setStylePrompt(e.target.value)}
                      className="mx-input w-full text-xs leading-relaxed resize-y"
                      placeholder="Describe what you want your song to sound like (e.g. desolate, emotional, deep 808, dark folk, warm tube guitar)..."
                    />

                    {/* Bottom Action Bar: Library Presets, Magic Wand Enhancer, Randomize, Quick Chips, Fullscreen */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowStylePresets((s) => !s)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border cursor-pointer inline-flex items-center gap-1 ${
                            showStylePresets
                              ? 'bg-cyan-400/20 border-cyan-400 text-cyan-200'
                              : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                          title="Browse Style Templates"
                        >
                          <BookOpen className="h-3.5 w-3.5" /> Presets
                        </button>
                        <button
                          type="button"
                          onClick={enhanceStylePrompt}
                          className="rounded-lg bg-cyan-500/15 border border-cyan-400/40 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer inline-flex items-center gap-1"
                          title="Enhance style descriptors from musical settings"
                        >
                          <Wand2 className="h-3.5 w-3.5" /> Enhance
                        </button>
                        <button
                          type="button"
                          onClick={randomizeStylePreset}
                          className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-amber-300 cursor-pointer"
                          title="Randomize style preset"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedEditor('styles')}
                        className="rounded-lg p-1.5 bg-[var(--bg-midnight)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-cyan-300 cursor-pointer"
                        title="Expand full-screen styles editor"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Optional Preset Drawer */}
                    {showStylePresets && (
                      <div className="flex flex-wrap gap-1.5 rounded-xl bg-[var(--bg-midnight)] p-2.5 border border-[var(--border-subtle)]">
                        {STYLE_PRESETS.map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            onClick={() => applyStylePreset(preset)}
                            className="rounded-lg bg-[var(--bg-graphite)] border border-[var(--border-subtle)] hover:border-cyan-400/60 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            {preset.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Clickable Quick-Tag Chips */}
                    <div className="flex flex-wrap gap-1.5">
                      {STYLE_TAG_CHIPS.map((tag) => {
                        const active = stylePrompt.toLowerCase().includes(tag.toLowerCase());
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleStyleTag(tag)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] transition cursor-pointer ${
                              active
                                ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/50'
                                : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-cyan-400/35'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}
                            {tag}
                          </button>
                        );
                      })}
                    </div>

                    {/* Exclude Styles (Negative Prompt) */}
                    <div>
                      <label className="mb-1 block text-[11px] text-rose-300/90 font-semibold">
                        Exclude Styles (Optional)
                      </label>
                      <input
                        value={negativePrompt}
                        onChange={(e) => setNegativePrompt(e.target.value)}
                        className="mx-input w-full text-xs"
                        placeholder="e.g., no autotune, no harsh screaming, no fade-out..."
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* COLLAPSIBLE "> More Options" ACCORDION */}
              <div className="mx-panel rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setMoreOptionsOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/[0.02] cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {moreOptionsOpen ? <ChevronDown className="h-4 w-4 text-amber-400" /> : <ChevronRight className="h-4 w-4 text-amber-400" />}
                    <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                    <span className="font-display text-sm font-bold">More Options</span>
                  </div>
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)] truncate max-w-[260px]">
                    {genre} · {bpm} BPM · {musicalKey} · {timeSignature} · {durationSec}s
                  </span>
                </button>

                {moreOptionsOpen && (
                  <div className="px-4 pb-4 pt-3 space-y-4 border-t border-[var(--border-subtle)]">
                    {/* Story / Concept Prompt */}
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                        Concept &amp; Visual Direction Brief
                      </label>
                      <textarea
                        rows={2}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        className="mx-input w-full text-xs resize-y"
                        placeholder="Emotional arc, story theme, or music video atmosphere..."
                      />
                    </div>

                    {/* Vocal Mode, Gender, Delivery, FX */}
                    <div className="mx-elevated rounded-xl p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-purple-300">Vocal Setup</span>
                        <div className="flex gap-1">
                          {(
                            [
                              ['instrumental', 'Instrumental'],
                              ['solo', 'Solo'],
                              ['duet', 'Duet'],
                              ['group', 'Choir'],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setVocalMode(id)}
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                                vocalMode === id ? 'bg-purple-500 text-white' : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {!isInstrumental && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Gender</label>
                            <select value={vocalGender} onChange={(e) => setVocalGender(e.target.value as 'auto' | 'male' | 'female' | 'mixed')} className="mx-input w-full text-xs">
                              <option value="auto">Auto</option>
                              <option value="male">Male</option>
                              <option value="female">Female</option>
                              <option value="mixed">Mixed</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Timbre</label>
                            <select value={vocalStyle} onChange={(e) => setVocalStyle(e.target.value)} className="mx-input w-full text-xs">
                              {VOCAL_STYLES.map((vs) => <option key={vs.id} value={vs.id}>{vs.label}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Vocal FX</label>
                            <select value={vocalEffect} onChange={(e) => setVocalEffect(e.target.value)} className="mx-input w-full text-xs">
                              {VOCAL_EFFECTS.map((vx) => <option key={vx.id} value={vx.id}>{vx.label}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Language</label>
                            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="mx-input w-full text-xs">
                              <option value="en">English</option>
                              <option value="es">Spanish</option>
                              <option value="fr">French</option>
                              <option value="pt">Portuguese</option>
                              <option value="de">German</option>
                              <option value="it">Italian</option>
                              <option value="ja">Japanese</option>
                              <option value="ko">Korean</option>
                            </select>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Musical & Production Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Genre</label>
                        <select value={genre} onChange={(e) => setGenre(e.target.value)} className="mx-input w-full text-xs">
                          {GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Subgenre</label>
                        <input value={subgenre} onChange={(e) => setSubgenre(e.target.value)} className="mx-input w-full text-xs" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">BPM</label>
                        <input type="number" min={40} max={220} value={bpm} onChange={(e) => setBpm(Number(e.target.value) || 120)} className="mx-input w-full font-mono-tech text-xs" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Musical Key</label>
                        <select value={musicalKey} onChange={(e) => setMusicalKey(e.target.value)} className="mx-input w-full text-xs">
                          {KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Time Signature</label>
                        <select value={timeSignature} onChange={(e) => setTimeSignature(e.target.value)} className="mx-input w-full font-mono-tech text-xs">
                          {TIME_SIGNATURES.map((ts) => <option key={ts} value={ts}>{ts}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Mood</label>
                        <select value={mood} onChange={(e) => setMood(e.target.value)} className="mx-input w-full text-xs">
                          {MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Production Era</label>
                        <select value={productionEra} onChange={(e) => setProductionEra(e.target.value)} className="mx-input w-full text-xs">
                          {PRODUCTION_ERAS.map((era) => <option key={era} value={era}>{era}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-muted)]">Groove Feel</label>
                        <select value={grooveFeel} onChange={(e) => setGrooveFeel(e.target.value)} className="mx-input w-full text-xs">
                          {GROOVE_FEELS.map((gf) => <option key={gf} value={gf}>{gf}</option>)}
                        </select>
                      </div>
                    </div>

                    {/* Target Duration Presets */}
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>Target Duration ({durationSec}s)</span>
                        <span className="font-mono-tech text-[10px] text-amber-300">
                          {hasLiveProvider ? 'Full target sent to provider' : 'Local preview caps at 12s'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {DURATION_PRESETS.map((dp) => (
                          <button
                            key={dp.sec}
                            type="button"
                            onClick={() => setDurationSec(dp.sec)}
                            className={`rounded-lg px-2.5 py-1 font-mono-tech text-[11px] cursor-pointer ${
                              durationSec === dp.sec
                                ? 'bg-cyan-400 text-black font-bold'
                                : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                            }`}
                          >
                            {dp.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sliders: Energy, Style Weight, Weirdness, Seed */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-[var(--bg-midnight)] p-3 border border-[var(--border-subtle)]">
                      <div>
                        <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                          <span>Energy</span><span className="font-mono-tech text-amber-300">{energy}%</span>
                        </div>
                        <input type="range" min={10} max={100} value={energy} onChange={(e) => setEnergy(Number(e.target.value))} className="mt-1 w-full accent-amber-400" />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                          <span>Style Influence</span><span className="font-mono-tech text-cyan-300">{styleWeight}%</span>
                        </div>
                        <input type="range" min={0} max={100} value={styleWeight} onChange={(e) => setStyleWeight(Number(e.target.value))} className="mt-1 w-full accent-cyan-400" />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                          <span>Weirdness</span><span className="font-mono-tech text-purple-300">{weirdness}%</span>
                        </div>
                        <input type="range" min={0} max={100} value={weirdness} onChange={(e) => setWeirdness(Number(e.target.value))} className="mt-1 w-full accent-purple-400" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">Seed</label>
                        <div className="flex gap-1">
                          <input value={seedInput} onChange={(e) => setSeedInput(e.target.value.replace(/[^0-9]/g, ''))} placeholder="Random" className="mx-input w-full py-1 font-mono-tech text-[11px]" />
                          <button type="button" onClick={() => setSeedInput(String(Math.floor(100000 + Math.random() * 899999)))} className="mx-btn-ghost px-1.5" title="Randomize seed">
                            <Dices className="h-3.5 w-3.5 text-cyan-400" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Structure Chips */}
                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Song Structure</span>
                        <div className="flex flex-wrap gap-1">
                          {SECTION_PRESETS.slice(0, 7).map((preset) => (
                            <button key={preset} type="button" onClick={() => addSection(preset)} className="rounded bg-[var(--bg-midnight)] px-1.5 py-0.5 text-[10px] text-cyan-400 border border-[var(--border-subtle)] cursor-pointer">
                              + {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {structure.map((sec, idx) => (
                          <div key={`${sec}-${idx}`} className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 text-[11px]">
                            <button type="button" onClick={() => moveSection(idx, -1)} disabled={idx === 0} className="text-cyan-300 disabled:opacity-30 cursor-pointer"><ArrowLeft className="h-3 w-3" /></button>
                            <span className="font-mono-tech font-semibold">{sec}</span>
                            <button type="button" onClick={() => moveSection(idx, 1)} disabled={idx === structure.length - 1} className="text-cyan-300 disabled:opacity-30 cursor-pointer"><ArrowRight className="h-3 w-3" /></button>
                            <button type="button" onClick={() => removeSection(idx)} className="text-rose-400 cursor-pointer"><X className="h-3 w-3" /></button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Instruments */}
                    <div>
                      <span className="mb-1.5 block text-[11px] font-semibold text-[var(--text-secondary)]">
                        Instruments ({instruments.length})
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {INSTRUMENT_POOL.map((inst) => {
                          const active = instruments.includes(inst);
                          return (
                            <button
                              key={inst}
                              type="button"
                              onClick={() => toggleInstrument(inst)}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] cursor-pointer ${
                                active
                                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50'
                                  : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                              }`}
                            >
                              {inst}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          value={customInstrument}
                          onChange={(e) => setCustomInstrument(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustomInstrument())}
                          placeholder="Add custom instrument..."
                          className="mx-input flex-1 py-1 text-xs"
                        />
                        <button type="button" onClick={addCustomInstrument} className="mx-btn-ghost py-1 px-2.5 text-xs">
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Audio Reference & Rights Authorization */}
                    <div className="mx-elevated rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-cyan-400">Audio Reference / Remix (Rights-Gated)</span>
                        <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">Influence {referenceInfluence}%</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select value={sourceTrackId} onChange={(e) => setSourceTrackId(e.target.value)} className="mx-input text-xs">
                          <option value="">None (Fresh Generation)</option>
                          {tracks.map((t) => (
                            <option key={t.id} value={t.id}>{t.title} ({t.bpm} BPM)</option>
                          ))}
                        </select>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={referenceInfluence}
                          onChange={(e) => setReferenceInfluence(Number(e.target.value))}
                          className="accent-cyan-400 self-center"
                        />
                      </div>
                      <input
                        value={sectionEditInstruction}
                        onChange={(e) => setSectionEditInstruction(e.target.value)}
                        placeholder="Section edit instruction (e.g. Rebuild Chorus with heavier guitars)"
                        className="mx-input w-full text-xs"
                      />
                      <label className="flex items-start gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={authorizationConfirmed}
                          onChange={(e) => setAuthorizationConfirmed(e.target.checked)}
                          className="mt-0.5 accent-cyan-400"
                        />
                        <span className="text-[var(--text-secondary)]">
                          I confirm I own or hold commercial rights to transform/remix any selected reference audio.
                        </span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Song Title + Save To Artist Workspace + Batch Takes */}
          <div className="mx-panel rounded-2xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                  Song Title (Optional)
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mx-input w-full text-xs"
                  placeholder="Enter a song title..."
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                  Save to Artist / Workspace
                </label>
                <select
                  value={artistId}
                  onChange={(e) => setArtistId(e.target.value)}
                  className="mx-input w-full text-xs"
                >
                  <option value="">Studio Session (Default)</option>
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">Takes:</span>
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setBatchCount(n)}
                    className={`h-7 w-7 rounded-lg font-mono-tech text-[11px] font-bold cursor-pointer ${
                      batchCount === n
                        ? 'bg-amber-400 text-black'
                        : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {n}x
                  </button>
                ))}
              </div>
              {costEstimate && (
                <div className="flex items-center gap-1.5 font-mono-tech text-[11px] text-amber-300">
                  <Coins className="h-3.5 w-3.5" />
                  <span>{costEstimate.estimated_credits} cr · CAD ${Number(costEstimate.estimated_cad || 0).toFixed(2)}</span>
                </div>
              )}
            </div>

            {/* Full-Width Prominent Create Pill Button */}
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating}
              className="mx-btn-primary w-full rounded-full py-3 text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
            >
              {generating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating
                ? 'Creating...'
                : `Create ${activeMode === 'song_video' ? 'Song + Video' : activeMode === 'song_only' ? 'Song' : 'Visuals'}`}
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: MY SONGS / QUEUE / VERSIONS FEED */}
        <div className="xl:col-span-5 mx-panel rounded-2xl p-4 space-y-3.5">
          {/* Feed Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
            <div className="flex items-center gap-1">
              {(
                [
                  ['songs', `My Songs (${tracks.length})`],
                  ['queue', `Queue (${jobs.length})`],
                  ['versions', 'Versions'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setRightTab(tabId)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    rightTab === tabId ? 'bg-cyan-400/20 text-cyan-300 border border-cyan-400/40' : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => audioUploadRef.current?.click()}
              className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] hover:border-cyan-400/50 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Upload className="h-3 w-3" /> + Upload audio
            </button>
          </div>

          {/* Latest Output Banner */}
          {lastResult && rightTab === 'songs' && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-[11px] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-emerald-200 min-w-0">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Latest track ready &amp; saved on disk</span>
              </div>
              <OriginBadge origin={lastResult.generation_source} compact />
            </div>
          )}

          {/* TAB: MY SONGS FEED */}
          {rightTab === 'songs' && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={feedSearch}
                  onChange={(e) => setFeedSearch(e.target.value)}
                  placeholder="Search songs, genre, key..."
                  className="mx-input w-full pl-8 py-1.5 text-xs"
                />
              </div>

              <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
                {filteredFeedTracks.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center">No tracks match your filter yet.</p>
                ) : (
                  filteredFeedTracks.map((t) => {
                    const playing = audioState.track?.id === t.id && audioState.playing;
                    return (
                      <div
                        key={t.id}
                        className={`mx-elevated rounded-xl p-2.5 flex items-center gap-3 border transition ${
                          activeTrack?.id === t.id ? 'border-cyan-400/60' : 'border-transparent hover:border-cyan-400/30'
                        }`}
                      >
                        {/* Cover Art with Duration Overlay */}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTrack(t);
                            audioEngine.togglePlay(t);
                          }}
                          className="relative h-14 w-14 rounded-lg overflow-hidden shrink-0 group cursor-pointer bg-[var(--bg-midnight)]"
                          aria-label={`Play ${t.title}`}
                        >
                          <img
                            src={resolveMediaUrl(t.cover_url || '/assets/album-rabbit-holes.png')}
                            alt={t.title}
                            onError={(e) => {
                              e.currentTarget.src = resolveMediaUrl('/assets/album-rabbit-holes.png');
                            }}
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/45 flex items-center justify-center opacity-80 group-hover:opacity-100">
                            {playing ? <Pause className="h-4 w-4 text-cyan-300" /> : <Play className="h-4 w-4 text-white" />}
                          </div>
                          <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 font-mono-tech text-[9px] text-white">
                            {formatDuration(t.duration_sec)}
                          </span>
                        </button>

                        {/* Track Info */}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-display text-xs font-bold">{t.title}</span>
                            <OriginBadge origin={t.generation_source} compact />
                          </div>
                          <p className="truncate text-[11px] text-[var(--text-secondary)]">
                            {t.genre} · {t.bpm} BPM · {t.musical_key}
                          </p>
                          <p className="truncate text-[10px] text-[var(--text-muted)]">
                            {t.prompt || t.mood}
                          </p>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTrack(t);
                              setActiveWorkspace('daw');
                            }}
                            className="mx-btn-ghost px-2 py-1 text-[10px] inline-flex items-center gap-1"
                            title="Open in DAW"
                          >
                            <Layers className="h-3 w-3 text-cyan-400" /> DAW
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCompareTrackId(t.id);
                              setRightTab('versions');
                            }}
                            className="mx-btn-ghost px-2 py-1 text-[10px] inline-flex items-center gap-1"
                            title="Track Versions & Revisions"
                          >
                            <GitBranch className="h-3 w-3 text-purple-400" /> Versions
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB: LIVE GENERATION QUEUE */}
          {rightTab === 'queue' && (
            <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
              {jobs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-6 text-center">No generation jobs recorded yet.</p>
              ) : (
                jobs.slice(0, 15).map((job) => (
                  <div key={job.id} className="mx-elevated rounded-xl p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{job.title}</span>
                      <span className="font-mono-tech text-[10px] uppercase text-emerald-400">{job.status}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-[var(--bg-midnight)] overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-cyan-400 to-purple-500" style={{ width: `${job.progress}%` }} />
                    </div>
                    <div className="mt-1 flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
                      <span>{job.generation_source}</span>
                      <span>{job.progress}%</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB: VERSIONS & SECTION REGEN */}
          {rightTab === 'versions' && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Select Track</label>
                <select value={compareTrackId} onChange={(e) => setCompareTrackId(e.target.value)} className="mx-input w-full text-xs">
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id}>{t.title} ({t.bpm} BPM)</option>
                  ))}
                </select>
              </div>
              {compareTrack && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-midnight)] p-3 border border-[var(--border-subtle)]">
                  <input value={newVerLabel} onChange={(e) => setNewVerLabel(e.target.value)} className="mx-input w-full text-xs" placeholder="Revision label..." />
                  <input value={newVerNotes} onChange={(e) => setNewVerNotes(e.target.value)} className="mx-input w-full text-xs" placeholder="Section revision notes..." />
                  <button
                    type="button"
                    onClick={() => void handleCreateVersion()}
                    disabled={creatingVersion}
                    className="mx-btn-gold w-full py-2 text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    {creatingVersion ? 'Synthesizing Revision...' : 'Synthesize New Version'}
                  </button>
                </div>
              )}
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {loadingVersions ? (
                  <p className="text-xs text-[var(--text-muted)]">Loading version history...</p>
                ) : versions.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No versions loaded yet.</p>
                ) : (
                  versions.map((v) => (
                    <div key={v.id} className="mx-elevated rounded-xl p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-tech font-bold text-cyan-400">v{v.version_number} · {v.label}</span>
                        <OriginBadge origin={v.generation_source} compact />
                      </div>
                      {v.notes && <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{v.notes}</p>}
                    </div>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveWorkspace('distribution')}
                className="mx-btn-ghost w-full py-2 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Disc3 className="h-3.5 w-3.5 text-amber-400" /> Prepare Release in Distribution Centre
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Full-Screen Expand Modal for Lyrics or Styles */}
      {expandedEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="mx-panel w-full max-w-3xl rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-cyan-300 flex items-center gap-2">
                {expandedEditor === 'lyrics' ? <FileText className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
                {expandedEditor === 'lyrics' ? 'Full-Screen Lyrics Studio' : 'Full-Screen Style Prompt Editor'}
              </h2>
              <button type="button" onClick={() => setExpandedEditor(null)} className="mx-btn-ghost p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>
            {expandedEditor === 'lyrics' ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {SECTION_PRESETS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertLyricTag(tag)}
                      className="rounded bg-[var(--bg-midnight)] px-2.5 py-1 font-mono-tech text-xs text-purple-300 border border-purple-400/30 cursor-pointer"
                    >
                      [{tag}]
                    </button>
                  ))}
                </div>
                <textarea
                  rows={16}
                  value={lyrics}
                  onChange={(e) => setLyrics(e.target.value)}
                  className="mx-input w-full font-mono-tech text-sm leading-relaxed"
                />
              </>
            ) : (
              <>
                <textarea
                  rows={8}
                  value={stylePrompt}
                  onChange={(e) => setStylePrompt(e.target.value)}
                  className="mx-input w-full text-sm leading-relaxed"
                />
                <input
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="Exclude Styles (Negative Prompt)..."
                  className="mx-input w-full text-xs"
                />
              </>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setExpandedEditor(null)} className="mx-btn-primary text-xs px-5 py-2">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
