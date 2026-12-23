import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Bot,
  Briefcase,
  Building2,
  Cpu,
  Disc3,
  DollarSign,
  Download,
  Film,
  FolderKanban,
  Globe,
  Headphones,
  Home,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Menu,
  Mic,
  Moon,
  Music,
  Palette,
  Radio,
  Scale,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, connectJobsSocket, getAuthToken, setAuthToken } from './api/client';
import { audioEngine } from './audio/engine';
import { PersistentPlayer } from './components/PersistentPlayer';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { StateBanner } from './components/StudioPrimitives';
import { StudioContext } from './context/StudioContext';
import type {
  Artist,
  CreationMode,
  GenerationJob,
  HardwareInfo,
  ProviderInfo,
  Track,
  UserProfile,
  VideoProject,
  WorkspaceId,
  WorkspaceRole,
} from './types';

import { HomeDashboard } from './workspaces/HomeDashboard';
import { AiMusicGenerator } from './workspaces/AiMusicGenerator';
import { ArtistForge } from './workspaces/ArtistForge';
import { LyricsStudio } from './workspaces/LyricsStudio';
import { RecordingStudio } from './workspaces/RecordingStudio';
import { DawWorkspace } from './workspaces/DawWorkspace';
import { MixingMastering } from './workspaces/MixingMastering';
import { VoiceStudio } from './workspaces/VoiceStudio';
import { MusicVideoStudio } from './workspaces/MusicVideoStudio';
import { ImageArtworkStudio } from './workspaces/ImageArtworkStudio';
import { SoundEffectsStudio } from './workspaces/SoundEffectsStudio';
import { ProjectLibrary } from './workspaces/ProjectLibrary';
import { MusicDiscovery } from './workspaces/MusicDiscovery';
import { DistributionCentre } from './workspaces/DistributionCentre';
import { ArtistManagement } from './workspaces/ArtistManagement';
import { LabelManagement } from './workspaces/LabelManagement';
import { RoyaltiesAccounting } from './workspaces/RoyaltiesAccounting';
import { RightsLicensing } from './workspaces/RightsLicensing';
import { MarketingPromotions } from './workspaces/MarketingPromotions';
import { WebsiteEpkBuilder } from './workspaces/WebsiteEpkBuilder';
import { CollaborationCentre } from './workspaces/CollaborationCentre';
import { MarketplaceWorkspace } from './workspaces/MarketplaceWorkspace';
import { AiAssistantWorkspace } from './workspaces/AiAssistantWorkspace';
import { AiModelManager } from './workspaces/AiModelManager';
import { AdminWorkspace } from './workspaces/AdminWorkspace';
import { SettingsIntegrations } from './workspaces/SettingsIntegrations';

interface NavItem {
  id: WorkspaceId;
  num: string;
  label: string;
  group: 'Create' | 'Produce' | 'Visualize' | 'Release' | 'Grow' | 'Manage';
  icon: React.ComponentType<{ className?: string }>;
  roles?: WorkspaceRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', num: '01', label: 'Home Dashboard', group: 'Create', icon: Home },
  { id: 'music-generator', num: '02', label: 'AI Music Generator', group: 'Create', icon: Sparkles },
  { id: 'artist-forge', num: '03', label: 'Artist Forge', group: 'Create', icon: Palette },
  { id: 'lyrics-studio', num: '04', label: 'Lyrics Studio', group: 'Create', icon: Wand2 },
  { id: 'voice-studio', num: '08', label: 'Voice Studio', group: 'Create', icon: Headphones },

  { id: 'recording-studio', num: '05', label: 'Recording Studio', group: 'Produce', icon: Mic },
  { id: 'daw', num: '06', label: 'Digital Audio Workstation', group: 'Produce', icon: Layers },
  { id: 'mixing-mastering', num: '07', label: 'Mixing & Mastering', group: 'Produce', icon: Sliders },
  { id: 'sfx-studio', num: '11', label: 'Sound Effects Studio', group: 'Produce', icon: Volume2 },

  { id: 'video-studio', num: '09', label: 'Music Video Studio', group: 'Visualize', icon: Film },
  { id: 'artwork-studio', num: '10', label: 'Artwork Studio', group: 'Visualize', icon: ImageIcon },

  { id: 'distribution', num: '14', label: 'Distribution Centre', group: 'Release', icon: Disc3 },
  { id: 'project-library', num: '12', label: 'Music Catalogue', group: 'Release', icon: FolderKanban },
  { id: 'rights-licensing', num: '18', label: 'Publishing & Rights', group: 'Release', icon: Scale },

  { id: 'marketing', num: '19', label: 'Marketing & Promotions', group: 'Grow', icon: Award },
  { id: 'music-discovery', num: '13', label: 'Music Discovery', group: 'Grow', icon: Radio },
  { id: 'website-epk', num: '20', label: 'Artist Websites & EPKs', group: 'Grow', icon: Globe },
  { id: 'royalties', num: '17', label: 'Royalties & Analytics', group: 'Grow', icon: DollarSign },
  { id: 'marketplace', num: '22', label: 'Marketplace', group: 'Grow', icon: ShoppingBag },

  { id: 'artist-management', num: '15', label: 'Artist Management', group: 'Manage', icon: Briefcase },
  { id: 'label-management', num: '16', label: 'Record Label Management', group: 'Manage', icon: Building2 },
  { id: 'collaboration', num: '21', label: 'Collaboration Centre', group: 'Manage', icon: Users },
  { id: 'ai-assistant', num: '23', label: 'AI Assistant', group: 'Manage', icon: Bot },
  { id: 'ai-model-manager', num: '24', label: 'AI Model Manager', group: 'Manage', icon: Cpu },
  { id: 'admin', num: '25', label: 'Administration', group: 'Manage', icon: Shield, roles: ['admin', 'label'] },
  { id: 'settings', num: '26', label: 'Settings & Integrations', group: 'Manage', icon: Settings },
];

const GROUPS: NavItem['group'][] = [
  'Create',
  'Produce',
  'Visualize',
  'Release',
  'Grow',
  'Manage',
];

export const App: React.FC = () => {
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>(() => {
    const param = new URLSearchParams(window.location.search).get('workspace') as WorkspaceId | null;
    if (param && NAV_ITEMS.some((n) => n.id === param)) return param;
    return 'home';
  });
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [isInstalledPwa, setIsInstalledPwa] = useState(
    () => window.matchMedia('(display-mode: standalone)').matches || (window as any).mx13Desktop?.isDesktop === true
  );
  const [activeMode, setActiveMode] = useState<CreationMode>('song_video');
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('mx13_theme') as 'dark' | 'light') || 'dark'
  );
  const [highContrast, setHighContrast] = useState<boolean>(
    () => localStorage.getItem('mx13_hc') === 'true'
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(
    () => localStorage.getItem('mx13_rm') === 'true'
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [dragHover, setDragHover] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const globalUploadRef = useRef<HTMLInputElement | null>(null);

  const [backendOnline, setBackendOnline] = useState(false);
  const [backendChecking, setBackendChecking] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [videos, setVideos] = useState<VideoProject[]>([]);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: string }[]>([]);

  const notify = useCallback(
    (message: string, kind: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mx13_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-contrast', highContrast ? 'high' : 'normal');
    localStorage.setItem('mx13_hc', String(highContrast));
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduced-motion', String(reducedMotion));
    localStorage.setItem('mx13_rm', String(reducedMotion));
  }, [reducedMotion]);

  const refreshAll = useCallback(async () => {
    try {
      await apiRequest('/api/v1/health');
      setBackendOnline(true);

      let authenticated = false;
      if (!getAuthToken()) {
        const localRes = await apiRequest('/api/v1/auth/local-session', { method: 'POST' });
        if (localRes.access_token) {
          setAuthToken(localRes.access_token);
          authenticated = true;
        }
        if (localRes.user) setUser(localRes.user);
      } else {
        try {
          const meRes = await apiRequest('/api/v1/auth/me');
          setUser(meRes.user);
          authenticated = true;
        } catch {
          const localRes = await apiRequest('/api/v1/auth/local-session', { method: 'POST' });
          if (localRes.access_token) {
            setAuthToken(localRes.access_token);
            authenticated = true;
          }
          if (localRes.user) setUser(localRes.user);
        }
      }
      if (!authenticated) return;

      const [artistsRes, tracksRes, videosRes, jobsRes, providersRes, hwRes] = await Promise.all([
        apiRequest('/api/v1/artists').catch(() => ({ artists: [] })),
        apiRequest('/api/v1/studio/tracks').catch(() => ({ tracks: [] })),
        apiRequest('/api/v1/studio/videos').catch(() => ({ videos: [] })),
        apiRequest('/api/v1/studio/jobs').catch(() => ({ jobs: [] })),
        apiRequest('/api/v1/ai/providers').catch(() => ({ providers: [] })),
        apiRequest('/api/v1/system/hardware').catch(() => null),
      ]);

      setArtists(artistsRes.artists || []);
      const fetchedTracks: Track[] = tracksRes.tracks || [];
      setTracks(fetchedTracks);
      setVideos(videosRes.videos || []);
      setJobs(jobsRes.jobs || []);
      setProviders(providersRes.providers || []);
      if (hwRes) setHardware(hwRes);
      if (fetchedTracks.length > 0) {
        setActiveTrack((prev) => {
          const next = prev ? fetchedTracks.find((t) => t.id === prev.id) || fetchedTracks[0] : fetchedTracks[0];
          if (!audioEngine.getState().track && next) {
            audioEngine.loadTrack(next, false);
          }
          return next;
        });
      }
    } catch {
      setBackendOnline(false);
    } finally {
      setBackendChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const unsubWs = connectJobsSocket((ev) => {
      if (ev?.type === 'job_update' && ev.job) {
        setJobs((prev) => {
          const idx = prev.findIndex((j) => j.id === ev.job.id);
          if (idx === -1) return [ev.job, ...prev];
          const copy = [...prev];
          copy[idx] = ev.job;
          return copy;
        });
        if (ev.job.status === 'completed') {
          notify(`Job completed: ${ev.job.title}`, 'success');
          void refreshAll();
        }
      }
    });
    return unsubWs;
  }, [refreshAll, notify]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPromptEvent(null);
      notify('MX13 Music Studios installed as an app!', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [notify]);

  const handleInstallApp = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        setIsInstalledPwa(true);
      }
      setInstallPromptEvent(null);
    } else {
      setShowInstallModal(true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (!inInput && e.code === 'Space') {
        e.preventDefault();
        audioEngine.togglePlay(activeTrack || tracks[0]);
      } else if (!inInput && e.key === '?') {
        setShowShortcuts((v) => !v);
      } else if (e.altKey && e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (NAV_ITEMS[idx]) setActiveWorkspace(NAV_ITEMS[idx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTrack, tracks]);

  const switchRole = useCallback(
    async (role: WorkspaceRole) => {
      try {
        const res = await apiRequest('/api/v1/auth/workspace-role', {
          method: 'POST',
          body: JSON.stringify({ workspace_mode: role }),
        });
        if (res.user) setUser(res.user);
        notify(`Switched workspace view to ${role.toUpperCase()}`, 'info');
      } catch (err: any) {
        notify(err.message || 'Could not switch workspace role', 'error');
      }
    },
    [notify]
  );

  const uploadStudioFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setUploadingMedia(true);
      let okCount = 0;
      let lastErr = '';
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file, file.name);
        try {
          await apiRequest('/api/v1/studio/uploads', { method: 'POST', body: fd });
          okCount += 1;
        } catch (err: any) {
          lastErr = err?.message || `Failed to upload ${file.name}`;
        }
      }
      setUploadingMedia(false);
      if (okCount > 0) {
        notify(`Imported ${okCount} media file(s) into Uploaded Media Library`, 'success');
        sessionStorage.setItem('mx13_library_tab', 'uploads');
        setActiveWorkspace('project-library');
        await refreshAll();
      }
      if (lastErr) {
        notify(lastErr, 'error');
      }
    },
    [notify, refreshAll]
  );

  const handleGlobalDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragHover(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    void uploadStudioFiles(files);
  };

  const filteredNav = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    return NAV_ITEMS.filter((item) => {
      if (q && !item.label.toLowerCase().includes(q) && !item.num.includes(q)) return false;
      return true;
    });
  }, [navSearch]);

  const ctxValue = useMemo(
    () => ({
      user,
      artists,
      tracks,
      videos,
      jobs,
      providers,
      hardware,
      activeTrack,
      activeWorkspace,
      activeMode,
      theme,
      highContrast,
      reducedMotion,
      backendOnline,
      setActiveWorkspace,
      setActiveMode,
      setActiveTrack,
      setTheme,
      setHighContrast,
      setReducedMotion,
      switchRole,
      refreshAll,
      notify,
    }),
    [
      user,
      artists,
      tracks,
      videos,
      jobs,
      providers,
      hardware,
      activeTrack,
      activeWorkspace,
      activeMode,
      theme,
      highContrast,
      reducedMotion,
      backendOnline,
      switchRole,
      refreshAll,
      notify,
    ]
  );

  const renderWorkspace = () => {
    switch (activeWorkspace) {
      case 'home': return <HomeDashboard />;
      case 'music-generator': return <AiMusicGenerator />;
      case 'artist-forge': return <ArtistForge />;
      case 'lyrics-studio': return <LyricsStudio />;
      case 'recording-studio': return <RecordingStudio />;
      case 'daw': return <DawWorkspace />;
      case 'mixing-mastering': return <MixingMastering />;
      case 'voice-studio': return <VoiceStudio />;
      case 'video-studio': return <MusicVideoStudio />;
      case 'artwork-studio': return <ImageArtworkStudio />;
      case 'sfx-studio': return <SoundEffectsStudio />;
      case 'project-library': return <ProjectLibrary />;
      case 'music-discovery': return <MusicDiscovery />;
      case 'distribution': return <DistributionCentre />;
      case 'artist-management': return <ArtistManagement />;
      case 'label-management': return <LabelManagement />;
      case 'royalties': return <RoyaltiesAccounting />;
      case 'rights-licensing': return <RightsLicensing />;
      case 'marketing': return <MarketingPromotions />;
      case 'website-epk': return <WebsiteEpkBuilder />;
      case 'collaboration': return <CollaborationCentre />;
      case 'marketplace': return <MarketplaceWorkspace />;
      case 'ai-assistant': return <AiAssistantWorkspace />;
      case 'ai-model-manager': return <AiModelManager />;
      case 'admin': return <AdminWorkspace />;
      case 'settings': return <SettingsIntegrations />;
      default: return <HomeDashboard />;
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeWorkspace) || NAV_ITEMS[0];

  return (
    <StudioContext.Provider value={ctxValue}>
      <div
        className="flex h-screen flex-col overflow-hidden bg-[var(--bg-midnight)] text-[var(--text-primary)]"
        onDragOver={(e) => {
          e.preventDefault();
          setDragHover(true);
        }}
        onDragLeave={() => setDragHover(false)}
        onDrop={handleGlobalDrop}
      >
        {dragHover && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
            <div className="mx-panel mx-glow-cyan rounded-2xl p-10 text-center">
              <Upload className="mx-auto mb-3 h-10 w-10 text-cyan-400" />
              <h2 className="font-display text-xl font-bold">Drop Audio, Video, or Artwork</h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                MX13 routes audio to DAW, images to Artwork Studio, and clips to Video Studio.
              </p>
            </div>
          </div>
        )}

        {/* Top Bar — Clean Studio Header (56px per DESIGN.md) */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-low)] px-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (window.innerWidth < 1024) setMobileMenuOpen((v) => !v);
                else setSidebarOpen((v) => !v);
              }}
              className="mx-btn-ghost p-2"
              aria-label="Toggle workspace navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div
              className="flex items-center gap-2.5 cursor-pointer"
              onClick={() => setActiveWorkspace('home')}
            >
              <img
                src="./assets/mx13-music-logo.png"
                alt="MX13 Music Studios"
                className="h-8 w-8 rounded-lg object-cover border border-[var(--border-strong)]"
              />
              <div>
                <div className="font-display text-sm font-bold leading-tight">
                  MX13 Music Studios <span className="font-normal text-[var(--text-secondary)]">&amp; Distribution</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)] hidden sm:block">
                  Create. Produce. Master. Distribute. · {currentNav.label}
                </div>
              </div>
            </div>
          </div>

          {/* Role Workspace Switcher */}
          <div
            role="group"
            aria-label="Workspace role view"
            className="hidden xl:flex items-center gap-1 rounded-lg bg-[var(--bg-midnight)] p-1 border border-[var(--border-subtle)]"
          >
            {(['creator', 'studio', 'label', 'admin'] as WorkspaceRole[]).map((r) => {
              const isActive = (user?.workspace_mode || 'studio') === r;
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => void switchRole(r)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer transition ${
                    isActive
                      ? 'bg-[var(--accent-cyan)] text-[#00363D] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {r}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={uploadingMedia}
              onClick={() => globalUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/45 px-2.5 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
              title="Import Audio, Video, Cover Art, or Lyrics into your Studio Library"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{uploadingMedia ? 'Importing...' : 'Import Media'}</span>
            </button>
            <input
              ref={globalUploadRef}
              type="file"
              multiple
              accept=".wav,.mp3,.flac,.ogg,.m4a,.aac,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.txt,.md,.lrc,.json"
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files || []);
                e.target.value = '';
                if (list.length) void uploadStudioFiles(list);
              }}
            />
            <span className={`hidden lg:inline-flex items-center gap-1 font-mono-tech text-[10px] px-2 py-1 rounded-md border border-[var(--border-subtle)] ${backendOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
              <Activity className="h-3 w-3" />
              {backendOnline ? 'API' : 'OFFLINE'}
            </span>
            {!isInstalledPwa && (
              <button
                onClick={() => void handleInstallApp()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent-cyan)] hover:border-[var(--accent-cyan)] cursor-pointer"
                title="Install on Phone (iOS / Android) or Windows"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Install</span>
              </button>
            )}
            <button
              onClick={() => setAiDrawerOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border cursor-pointer transition ${
                aiDrawerOpen
                  ? 'border-[var(--accent-purple)] bg-purple-500/15 text-[var(--accent-purple)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Toggle collapsible AI Production Assistant"
            >
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Assistant</span>
            </button>
            <button
              onClick={() => setActiveWorkspace('settings')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2.5 py-1.5 font-mono-tech text-xs font-medium text-[var(--accent-gold)] cursor-pointer"
              title="Rollover credits & never-expire packs"
            >
              <Music className="h-3.5 w-3.5" />
              {user?.credits_balance ?? 1240}
            </button>
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="mx-btn-ghost p-1.5"
              aria-label="Toggle dark or light theme"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-[var(--accent-gold)]" /> : <Moon className="h-4 w-4 text-[var(--accent-purple)]" />}
            </button>
            <button
              onClick={() => setShowShortcuts(true)}
              className="mx-btn-ghost p-1.5 hidden sm:inline-flex"
              aria-label="Command palette & keyboard shortcuts"
              title="Command Palette (Ctrl+K)"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              onClick={() => setActiveWorkspace('settings')}
              className="inline-flex items-center gap-2 rounded-full pl-1 pr-2.5 py-0.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] cursor-pointer"
              title={user?.display_name || 'Daniel Owings'}
              aria-label="Account profile and settings"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--accent-gold)]/50 bg-gradient-to-br from-cyan-500/25 to-amber-500/20 font-display text-[11px] font-bold text-[var(--accent-cyan)]">
                {(user?.display_name || 'Daniel Owings')
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('') || 'DO'}
              </span>
              <span className="hidden xl:inline text-xs font-medium">{user?.display_name || 'Daniel Owings'}</span>
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar (240px per DESIGN.md) */}
          <aside
            className={`${
              mobileMenuOpen ? 'fixed inset-y-0 left-0 z-50 flex w-60' : 'hidden lg:flex'
            } ${sidebarOpen ? 'lg:w-60' : 'lg:w-0 lg:overflow-hidden lg:border-0'} flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface-low)] transition-all duration-200`}
          >
            <div className="flex items-center gap-2 p-3 border-b border-[var(--border-subtle)]">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Jump to workspace (26)..."
                  className="mx-input w-full pl-8 py-1.5 text-xs"
                />
              </div>
              {mobileMenuOpen && (
                <button onClick={() => setMobileMenuOpen(false)} className="mx-btn-ghost p-1.5">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <nav className="flex-1 overflow-y-auto px-2.5 py-2 pb-24 space-y-4" aria-label="MX13 26 Workspaces">
              {GROUPS.map((group) => {
                const items = filteredNav.filter((i) => i.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      {group}
                    </div>
                    <div className="space-y-0.5">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active = activeWorkspace === item.id;
                        return (
                          <button
                            key={item.id}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => {
                              setActiveWorkspace(item.id);
                              setMobileMenuOpen(false);
                            }}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium cursor-pointer transition ${
                              active
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/35'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-400' : ''}`} />
                            <span className="truncate flex-1">{item.label}</span>
                            <span className="font-mono-tech text-[10px] opacity-55">{item.num}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </aside>

          {/* Workspace Canvas */}
          <main className="flex-1 overflow-y-auto bg-[var(--bg-graphite)] p-4 md:p-6 pb-40 md:pb-28">
            <div className="mx-auto max-w-[1440px] space-y-4">
              {!backendChecking && !backendOnline && (
                <StateBanner
                  kind="offline"
                  title="Backend API Offline (:8013)"
                  description="Local Web Audio playback, DAW editing, and UI navigation remain available. Cloud AI generation and live DSP submissions are paused until the API reconnects."
                  actionLabel="Reconnect API"
                  onAction={() => void refreshAll()}
                />
              )}
              {renderWorkspace()}
            </div>
          </main>
        </div>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          className="md:hidden fixed bottom-[64px] left-0 right-0 z-40 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[#0A0D14]/95 backdrop-blur-xl px-2 py-1.5"
          aria-label="Mobile quick navigation"
        >
          {[
            { id: 'home' as WorkspaceId, label: 'Home', Icon: Home },
            { id: 'music-generator' as WorkspaceId, label: 'Create', Icon: Sparkles },
            { id: 'daw' as WorkspaceId, label: 'DAW', Icon: Layers },
            { id: 'video-studio' as WorkspaceId, label: 'Video', Icon: Film },
            { id: 'distribution' as WorkspaceId, label: 'Release', Icon: Disc3 },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              aria-current={activeWorkspace === id ? 'page' : undefined}
              onClick={() => setActiveWorkspace(id)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                activeWorkspace === id ? 'text-cyan-400' : 'text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-semibold text-amber-400 cursor-pointer"
          >
            <Menu className="h-4 w-4" />
            <span>All 26</span>
          </button>
        </nav>

        {/* Phone / Desktop Install Guide Modal */}
        {showInstallModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="mx-panel w-full max-w-md rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-cyan-400 flex items-center gap-2">
                  <Download className="h-5 w-5" /> Install MX13 Music Studios
                </h2>
                <button onClick={() => setShowInstallModal(false)} className="mx-btn-ghost p-1.5">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3 text-xs text-[var(--text-secondary)]">
                <div className="rounded-xl bg-[var(--bg-midnight)] p-3 border border-[var(--border-subtle)]">
                  <div className="font-display font-bold text-amber-400 mb-1">iPhone / iPad (iOS Safari)</div>
                  <p>1. Open this website in <strong>Safari</strong>.<br />2. Tap the <strong>Share</strong> button (square with up arrow).<br />3. Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</p>
                </div>
                <div className="rounded-xl bg-[var(--bg-midnight)] p-3 border border-[var(--border-subtle)]">
                  <div className="font-display font-bold text-cyan-400 mb-1">Android Phone (Chrome / Edge)</div>
                  <p>1. Open this website over <strong>HTTPS</strong> in Chrome or Edge.<br />2. Tap the browser menu (⋮) → <strong>Install app</strong> / <strong>Add to Home screen</strong>.</p>
                </div>
                <div className="rounded-xl bg-[var(--bg-midnight)] p-3 border border-[var(--border-subtle)]">
                  <div className="font-display font-bold text-purple-400 mb-1">Windows 10 / 11 Desktop</div>
                  <p>Run <code>MX13-Music-Studios-Setup-x64.exe</code> or <code>MX13-Music-Studios-x64.msi</code> from the desktop installer package, or click your browser address bar Install icon.</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Toast Stack */}
        <div className="fixed top-16 right-4 z-50 space-y-2 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xl border backdrop-blur-md ${
                t.kind === 'error'
                  ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
                  : t.kind === 'success'
                    ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                    : t.kind === 'warning'
                      ? 'bg-amber-950/90 border-amber-500/50 text-amber-200'
                      : 'bg-[#10141F]/95 border-cyan-400/40 text-cyan-100'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>

        {/* Centralized Command Palette & Shortcuts Modal */}
        {showShortcuts && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="mx-panel w-full max-w-lg rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-cyan-400">Command Palette &amp; Shortcuts</h2>
                <button onClick={() => setShowShortcuts(false)} className="mx-btn-ghost p-1.5">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Search any of the 26 workspaces..."
                className="mx-input w-full text-sm"
                autoFocus
              />
              <div className="max-h-56 overflow-y-auto space-y-1">
                {filteredNav.slice(0, 10).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveWorkspace(item.id);
                      setNavSearch('');
                      setShowShortcuts(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-2 text-xs hover:border hover:border-cyan-400/50 cursor-pointer"
                  >
                    <span>
                      <span className="font-mono-tech text-cyan-400 mr-2">{item.num}</span>
                      {item.label}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{item.group}</span>
                  </button>
                ))}
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1.5 text-xs">
                {[
                  ['Space', 'Play / Pause active track'],
                  ['Alt + 1..9', 'Jump to Workspaces 01–09'],
                  ['Ctrl / Cmd + K', 'Toggle Command Palette'],
                  ['Drag & Drop', 'Import Audio / Video / Artwork directly'],
                ].map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-1.5">
                    <span className="text-[var(--text-secondary)]">{desc}</span>
                    <kbd className="font-mono-tech rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-cyan-400">{k}</kbd>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <AiAssistantDrawer open={aiDrawerOpen} onClose={() => setAiDrawerOpen(false)} />
        <PersistentPlayer tracks={tracks} onNavigate={setActiveWorkspace} />
      </div>
    </StudioContext.Provider>
  );
};
