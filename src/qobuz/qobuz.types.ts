import { QobuzItemType, QobuzQuality } from './qobuz.constants';

/** Credentials needed to talk to the Qobuz API. */
export interface QobuzAppCredentials {
  appId: string;
  /** Candidate app secrets; the working one is discovered at runtime. */
  secrets: string[];
}

/** A parsed Qobuz URL or raw id reference. */
export interface ResolvedReference {
  type: QobuzItemType;
  id: string;
}

/** Minimal track shape we rely on from the Qobuz API. */
export interface QobuzTrack {
  id: number;
  title: string;
  version?: string | null;
  track_number?: number;
  media_number?: number;
  duration?: number;
  maximum_bit_depth?: number;
  maximum_sampling_rate?: number;
  isrc?: string;
  copyright?: string;
  composer?: { name?: string };
  performer?: { name?: string };
  performers?: string;
  album?: QobuzAlbum;
}

export interface QobuzAlbum {
  id: string;
  title: string;
  version?: string | null;
  artist?: { name?: string };
  genre?: { name?: string };
  released_at?: number;
  release_date_original?: string;
  tracks_count?: number;
  image?: { large?: string; small?: string; thumbnail?: string };
  label?: { name?: string };
  upc?: string;
  copyright?: string;
  tracks?: { items: QobuzTrack[] };
}

export interface QobuzPlaylist {
  id: number;
  name: string;
  owner?: { name?: string };
  tracks_count?: number;
  tracks?: { items: QobuzTrack[] };
}

export interface QobuzArtist {
  id: number;
  name: string;
  albums?: { items: QobuzAlbum[] };
}

/** Result of resolving a reference into a downloadable plan. */
export interface DownloadPlan {
  type: QobuzItemType;
  /** Human readable title (album/playlist/track name). */
  title: string;
  /** Sub-directory the tracks should live in (empty for single tracks). */
  folder: string;
  tracks: QobuzTrack[];
  album?: QobuzAlbum;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface TrackProgress {
  trackId: number;
  title: string;
  status: 'pending' | 'downloading' | 'done' | 'skipped' | 'error';
  quality?: QobuzQuality;
  percent: number;
  error?: string;
  path?: string;
}

export interface DownloadJob {
  id: string;
  reference: string;
  status: JobStatus;
  title: string;
  type: QobuzItemType | 'unknown';
  requestedQuality: QobuzQuality;
  createdAt: number;
  updatedAt: number;
  total: number;
  completed: number;
  tracks: TrackProgress[];
  error?: string;
}
