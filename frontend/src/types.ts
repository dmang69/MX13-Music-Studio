export type WorkspaceId =
  | 'home'
  | 'simple-studio'
  | 'advanced-settings'
  | 'advanced-create'
  | 'advanced-library'
  | 'music-generator'
  | 'artist-forge'
  | 'lyrics-studio'
  | 'recording-studio'
  | 'daw'
  | 'mixing-mastering'
  | 'voice-studio'
  | 'video-studio'
  | 'artwork-studio'
  | 'sfx-studio'
  | 'project-library'
  | 'music-discovery'
  | 'distribution'
  | 'artist-management'
  | 'label-management'
  | 'royalties'
  | 'rights-licensing'
  | 'marketing'
  | 'website-epk'
  | 'collaboration'
  | 'marketplace'
  | 'ai-assistant'
  | 'ai-model-manager'
  | 'admin'
  | 'settings';

export type WorkspaceRole = 'creator' | 'studio' | 'label' | 'admin';
export type CreationMode = 'song_video' | 'song_only' | 'video_only';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  role: string;
  workspace_mode: WorkspaceRole;
  tenant_id: string;
  tenant_name: string;
  plan_id: string;
  credits_balance: number;
  mfa_enabled: boolean;
}

export interface Artist {
  id: string;
  name: string;
  artist_type: string;
  tagline: string;
  bio: string;
  avatar_url: string;
  model_sheet_url?: string;
  visual_style: string;
  voice_identity: string;
  voice_consent_status: string;
  voice_consent_holder?: string;
  personality: string;
  genre_dna: string[];
  mx13_universe_link: string;
  social_links: Record<string, string>;
  branding_kit: Record<string, string>;
  website_slug?: string;
  contract_status?: string;
  created_at?: string;
}

export interface TrackVersion {
  id: string;
  version_number: number;
  label: string;
  notes: string;
  generation_source: string;
  provider_id: string;
  audio_url: string;
  created_at: string;
}

export interface Track {
  id: string;
  project_id?: string;
  artist_id?: string;
  artist_name?: string;
  title: string;
  mode: CreationMode;
  prompt: string;
  lyrics: string;
  genre: string;
  subgenre?: string;
  bpm: number;
  musical_key: string;
  mood: string;
  energy: number;
  duration_sec: number;
  instruments: string[];
  vocal_style: string;
  language: string;
  structure: string[];
  cover_url: string;
  cover_art_url?: string;
  audio_url: string;
  generation_source: 'PROVIDER_AI' | 'DEMO_SYNTH_PREVIEW' | 'USER_UPLOAD' | string;
  disclosure: string;
  provider_id: string;
  isrc?: string;
  license_status: string;
  commercial_rights_note: string;
  versions?: TrackVersion[];
  created_at?: string;
}

export interface VideoScene {
  index: number;
  section: string;
  lyric_line: string;
  prompt: string;
  camera: string;
  transition: string;
  filter: string;
  duration_sec: number;
  status: string;
  approved: boolean;
  visual_url?: string;
}

export interface VideoProject {
  id: string;
  track_id?: string;
  artist_id?: string;
  title: string;
  mode: string;
  aspect_ratio: '9:16' | '16:9' | '1:1';
  resolution: '720p' | '1080p' | '4K';
  lip_sync: boolean;
  subtitles_enabled: boolean;
  green_screen_mode: boolean;
  scenes: VideoScene[];
  generation_source: string;
  disclosure: string;
  created_at?: string;
}

export interface GenerationJob {
  id: string;
  mode: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stage: string;
  provider_id: string;
  generation_source: string;
  disclosure: string;
  error_message?: string;
  result_track_id?: string;
  result_video_id?: string;
  created_at?: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  category: string;
  processing_mode: 'cloud' | 'local' | 'hybrid';
  capabilities: string[];
  license_url: string;
  terms_note: string;
  configured: boolean;
  enabled: boolean;
  masked_key?: string;
  base_url?: string;
  default_model?: string;
  fallback_priority: number;
  last_test_status?: string;
}

export interface HardwareInfo {
  os: string;
  cpu: string;
  cpu_cores: number;
  ram_gb: number;
  gpus: { name: string; vram_mb: number }[];
  ffmpeg_available: boolean;
  ollama_reachable: boolean;
  comfyui_reachable: boolean;
  local_storage_path: string;
  recommended_tier: string;
}

export interface StemChannel {
  id: string;
  name: string;
  color: string;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  compThreshold: number;
  reverbSend: number;
  delaySend: number;
  distortion: number;
  gateThreshold: number;
  deEsser: number;
}
