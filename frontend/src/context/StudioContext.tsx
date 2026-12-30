import React, { createContext, useContext } from 'react';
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
} from '../types';

export interface StudioAppContextValue {
  user: UserProfile | null;
  artists: Artist[];
  tracks: Track[];
  videos: VideoProject[];
  jobs: GenerationJob[];
  providers: ProviderInfo[];
  hardware: HardwareInfo | null;
  activeTrack: Track | null;
  activeWorkspace: WorkspaceId;
  activeMode: CreationMode;
  theme: 'dark' | 'light';
  highContrast: boolean;
  reducedMotion: boolean;
  backendOnline: boolean;
  proMode: boolean;
  setProMode: (enabled: boolean) => void;
  setActiveWorkspace: (id: WorkspaceId) => void;
  setActiveMode: (mode: CreationMode) => void;
  setActiveTrack: (track: Track | null) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  setHighContrast: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  switchRole: (role: WorkspaceRole) => Promise<void>;
  refreshAll: () => Promise<void>;
  notify: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const StudioContext = createContext<StudioAppContextValue | null>(null);

export function useStudio(): StudioAppContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used within StudioContext.Provider');
  return ctx;
}
