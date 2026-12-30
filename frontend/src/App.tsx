import { readPreference, writePreference } from './context/preferences';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Bot, Briefcase, Building2, Cpu, Disc3, DollarSign, Film, FolderKanban, Globe, Headphones, Home, Image as ImageIcon, Layers, Menu, Mic, Moon, Palette, Radio, Scale, Settings, Shield, ShoppingBag, Sliders, Sparkles, Sun, Users, Volume2, Wand2 } from 'lucide-react';
import { apiRequest, connectJobsSocket, getAuthToken, setAuthToken } from './api/client';
import { audioEngine } from './audio/engine';
import { PersistentPlayer } from './components/PersistentPlayer';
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

const HomeDashboard = React.lazy(() => import('./workspaces/HomeDashboard').then(m => ({ default: m.HomeDashboard })));
const AiMusicGenerator = React.lazy(() => import('./workspaces/AiMusicGenerator').then(m => ({ default: m.AiMusicGenerator })));
const ArtistForge = React.lazy(() => import('./workspaces/ArtistForge').then(m => ({ default: m.ArtistForge })));
const LyricsStudio = React.lazy(() => import('./workspaces/LyricsStudio').then(m => ({ default: m.LyricsStudio })));
const RecordingStudio = React.lazy(() => import('./workspaces/RecordingStudio').then(m => ({ default: m.RecordingStudio })));
const DawWorkspace = React.lazy(() => import('./workspaces/DawWorkspace').then(m => ({ default: m.DawWorkspace })));
const MixingMastering = React.lazy(() => import('./workspaces/MixingMastering').then(m => ({ default: m.MixingMastering })));
const VoiceStudio = React.lazy(() => import('./workspaces/VoiceStudio').then(m => ({ default: m.VoiceStudio })));
const MusicVideoStudio = React.lazy(() => import('./workspaces/MusicVideoStudio').then(m => ({ default: m.MusicVideoStudio })));
const ImageArtworkStudio = React.lazy(() => import('./workspaces/ImageArtworkStudio').then(m => ({ default: m.ImageArtworkStudio })));
const SoundEffectsStudio = React.lazy(() => import('./workspaces/SoundEffectsStudio').then(m => ({ default: m.SoundEffectsStudio })));
const ProjectLibrary = React.lazy(() => import('./workspaces/ProjectLibrary').then(m => ({ default: m.ProjectLibrary })));
const MusicDiscovery = React.lazy(() => import('./workspaces/MusicDiscovery').then(m => ({ default: m.MusicDiscovery })));
const DistributionCentre = React.lazy(() => import('./workspaces/DistributionCentre').then(m => ({ default: m.DistributionCentre })));
const ArtistManagement = React.lazy(() => import('./workspaces/ArtistManagement').then(m => ({ default: m.ArtistManagement })));
const LabelManagement = React.lazy(() => import('./workspaces/LabelManagement').then(m => ({ default: m.LabelManagement })));
const RoyaltiesAccounting = React.lazy(() => import('./workspaces/RoyaltiesAccounting').then(m => ({ default: m.RoyaltiesAccounting })));
const RightsLicensing = React.lazy(() => import('./workspaces/RightsLicensing').then(m => ({ default: m.RightsLicensing })));
const MarketingPromotions = React.lazy(() => import('./workspaces/MarketingPromotions').then(m => ({ default: m.MarketingPromotions })));
const WebsiteEpkBuilder = React.lazy(() => import('./workspaces/WebsiteEpkBuilder').then(m => ({ default: m.WebsiteEpkBuilder })));
const CollaborationCentre = React.lazy(() => import('./workspaces/CollaborationCentre').then(m => ({ default: m.CollaborationCentre })));
const MarketplaceWorkspace = React.lazy(() => import('./workspaces/MarketplaceWorkspace').then(m => ({ default: m.MarketplaceWorkspace })));
const AiAssistantWorkspace = React.lazy(() => import('./workspaces/AiAssistantWorkspace').then(m => ({ default: m.AiAssistantWorkspace })));
const AiModelManager = React.lazy(() => import('./workspaces/AiModelManager').then(m => ({ default: m.AiModelManager })));
const AdminWorkspace = React.lazy(() => import('./workspaces/AdminWorkspace').then(m => ({ default: m.AdminWorkspace })));
const SettingsIntegrations = React.lazy(() => import('./workspaces/SettingsIntegrations').then(m => ({ default: m.SettingsIntegrations })));


import { SimpleHome, SimpleCreate, SimpleStudio, SimpleLibrary, SimpleSettings } from './workspaces/SimpleWorkspaces';
import { OnboardingWizard, type StartingPoint } from './components/OnboardingWizard';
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


const SIMPLE_NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'music-generator', label: 'Create', icon: Sparkles },
  { id: 'simple-studio', label: 'Studio', icon: Mic },
  { id: 'project-library', label: 'My Music', icon: FolderKanban },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;
const SIMPLE_IDS: WorkspaceId[] = SIMPLE_NAV.map(n => n.id);

export const App: React.FC = () => {
  const [proMode, setProPreference] = useState(() => readPreference('mx13_pro_mode') === 'true');
  const [activeWorkspace, setWorkspace] = useState<WorkspaceId>('home');
  const mainRef=useRef<HTMLElement>(null);
  useEffect(()=>{mainRef.current?.scrollTo({top:0});},[activeWorkspace]);
  const [onboardingOpen, setOnboardingOpen] = useState(() => readPreference('mx13_onboarded_v2') !== 'true');
  const [songPrompt, setSongPrompt] = useState('');
  const [studioStart, setStudioStart] = useState<'record' | 'import' | 'none'>('none');
  const setActiveWorkspace = useCallback((id: WorkspaceId) => {
    const target = !proMode && !SIMPLE_IDS.includes(id)
      ? (['daw','mixing-mastering','recording-studio'].includes(id) ? 'simple-studio' : ['lyrics-studio','voice-studio','artwork-studio','video-studio'].includes(id) ? 'music-generator' : 'settings')
      : id;
    setWorkspace(target);
    setMobileMenuOpen(false);
  }, [proMode]);
  const setProMode = useCallback((enabled: boolean) => {
    setProPreference(enabled);
    writePreference('mx13_pro_mode', String(enabled));
    if (!enabled) setWorkspace('settings');
  }, []);
  const finishOnboarding = (start?: StartingPoint) => {
    writePreference('mx13_onboarded_v2','true');
    setOnboardingOpen(false);
    if (start === 'create') setWorkspace('music-generator');
    if (start === 'record' || start === 'import') {
      setStudioStart(start);
      setWorkspace('simple-studio');
    }
  };
  const [activeMode, setActiveMode] = useState<CreationMode>('song_only');
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (readPreference('mx13_theme') as 'dark' | 'light') || 'dark'
  );
  const [highContrast, setHighContrast] = useState<boolean>(
    () => readPreference('mx13_hc') === 'true'
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(
    () => readPreference('mx13_rm') === 'true'
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
    writePreference('mx13_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-contrast', highContrast ? 'high' : 'normal');
    writePreference('mx13_hc', String(highContrast));
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduced-motion', String(reducedMotion));
    writePreference('mx13_rm', String(reducedMotion));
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
      if (!authenticated) { setBackendOnline(false); return; }

      const [artistsRes, tracksRes, videosRes, jobsRes, providersRes, hwRes] = await Promise.all([
        apiRequest('/api/v1/artists').catch(() => ({ artists: [] })),
        apiRequest('/api/v1/studio/tracks').catch(() => ({ tracks: [] })),
        apiRequest('/api/v1/studio/videos').catch(() => ({ videos: [] })),
        apiRequest('/api/v1/studio/jobs').catch(() => ({ jobs: [] })),
        apiRequest('/api/v1/ai/providers').catch(() => ({ providers: [] })),
        apiRequest('/api/v1/system/hardware').catch(() => null),
      ]);

      setArtists(artistsRes.artists || []);
      const fetchedTracks: Track[] = (tracksRes.tracks || []).map((t: Track) => ({...t, cover_url: t.cover_url || t.cover_art_url || "/assets/mx13-music-logo.png"}));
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
    const retry = window.setInterval(() => { void refreshAll(); }, 30000);
    return () => { unsubWs(); window.clearInterval(retry); };
  }, [refreshAll, notify]);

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


  const ctxValue = {
      user, artists, tracks, videos, jobs, providers, hardware, activeTrack, activeWorkspace,
      activeMode, theme, highContrast, reducedMotion, backendOnline, proMode, setProMode,
      setActiveWorkspace, setActiveMode, setActiveTrack, setTheme, setHighContrast,
      setReducedMotion, switchRole, refreshAll, notify,
  };
  const renderWorkspace = () => {
    switch (activeWorkspace) {
      case 'home': return <SimpleHome onCreate={(prompt) => { setSongPrompt(prompt); setActiveWorkspace('music-generator'); }} onRecord={() => {setStudioStart('record'); setActiveWorkspace('simple-studio');}} />;
      case 'music-generator': return <SimpleCreate prompt={songPrompt} setPrompt={setSongPrompt} />;
      case 'simple-studio': return <SimpleStudio startingAction={studioStart} />;
      case 'advanced-create': return <AiMusicGenerator />;
      case 'advanced-library': return <ProjectLibrary />;
      case 'artist-forge': return <ArtistForge />;
      case 'lyrics-studio': return <LyricsStudio />;
      case 'recording-studio': return <RecordingStudio />;
      case 'daw': return <DawWorkspace />;
      case 'mixing-mastering': return <MixingMastering />;
      case 'voice-studio': return <VoiceStudio />;
      case 'video-studio': return <MusicVideoStudio />;
      case 'artwork-studio': return <ImageArtworkStudio />;
      case 'sfx-studio': return <SoundEffectsStudio />;
      case 'project-library': return <SimpleLibrary />;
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
      case 'settings': return <SimpleSettings onSetup={() => setOnboardingOpen(true)} />;
      case 'advanced-settings': return <SettingsIntegrations />;
      default: return <SimpleHome onCreate={(prompt) => {setSongPrompt(prompt); setActiveWorkspace('music-generator');}} onRecord={() => setActiveWorkspace('simple-studio')} />;
    }
  };


  const nav = [...SIMPLE_NAV, ...(proMode ? NAV_ITEMS.filter(n => !SIMPLE_IDS.includes(n.id) && (n.id !== 'admin' || user?.role === 'admin')) : []),
    ...(proMode ? [{id:'advanced-create' as WorkspaceId,label:'Full Song Generator',icon:Wand2},{id:'advanced-library' as WorkspaceId,label:'Full Catalogue',icon:FolderKanban},{id:'advanced-settings' as WorkspaceId,label:'Advanced Settings',icon:Settings}] : [])];
  const navigate = (id: WorkspaceId) => { if(id === 'music-generator') setSongPrompt(''); setActiveWorkspace(id); };
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (onboardingOpen || (e.target as HTMLElement)?.closest('input,textarea,select,button,[contenteditable]')) return;
      if (e.code === 'Space' && activeTrack) { e.preventDefault(); audioEngine.togglePlay(activeTrack); }
    };
    window.addEventListener('keydown',keydown); return () => window.removeEventListener('keydown',keydown);
  },[activeTrack,onboardingOpen]);
  return <StudioContext.Provider value={ctxValue}>
    <div className="studio-shell">
      <header className="studio-header">
        <div className="header-brand">
          <button className="icon-button" aria-label="Toggle navigation" onClick={() => window.innerWidth < 768 ? setMobileMenuOpen(v=>!v) : setSidebarOpen(v=>!v)}><Menu size={21}/></button>
          <button className="brand" onClick={()=>setActiveWorkspace('home')}><img src="./assets/mx13-music-logo.png" alt=""/><span>MX13 <small>Music Studios</small></span></button>
        </div>
        <div className="header-actions">
          {proMode && <span className="mode-indicator">Pro</span>}
          <button className="primary-cta" onClick={()=>navigate('music-generator')}>＋ <span>New Song</span></button>
          <button className="icon-button" aria-label="Toggle dark or light theme" onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={20}/>:<Moon size={20}/>}</button>
          <button className="icon-button" aria-label="Account and settings" onClick={()=>setActiveWorkspace('settings')}><Settings size={20}/></button>
        </div>
      </header>
      <div className="studio-body">
        {mobileMenuOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setMobileMenuOpen(false)}/>}
        <aside className={`studio-sidebar ${sidebarOpen?'':'sidebar-collapsed'} ${mobileMenuOpen?'mobile-open':''}`}>
          <nav aria-label="Main navigation">
            {nav.map(({id,label,icon:Icon},index)=><React.Fragment key={id}>
              {index===5&&<div className="nav-separator">Pro &amp; label tools</div>}
              <button className={`nav-entry ${activeWorkspace===id?'selected':''}`} aria-current={activeWorkspace===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={20}/><span>{label}</span></button>
            </React.Fragment>)}
          </nav>
        </aside>
        <main className="studio-main" ref={mainRef}>
          {!backendChecking&&!backendOnline&&<div className="connection-notice"><span>The studio is not connected. Your saved work is safe.</span><button className="secondary-button" onClick={()=>void refreshAll()}>Reconnect</button></div>}
          <React.Suspense fallback={<p className="muted">Opening workspace…</p>}>{renderWorkspace()}</React.Suspense>
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Quick navigation">{SIMPLE_NAV.map(({id,label,icon:Icon})=><button key={id} aria-current={activeWorkspace===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={20}/>{label}</button>)}</nav>
      {onboardingOpen&&<OnboardingWizard onFinish={finishOnboarding}/>}
      <div className="toast-stack" aria-live="polite">{toasts.map(t=><div key={t.id} className={`toast toast-${t.kind}`}>{t.message}</div>)}</div>
      <PersistentPlayer tracks={tracks} onNavigate={setActiveWorkspace} simple={!proMode}/>
    </div>
  </StudioContext.Provider>;
};
