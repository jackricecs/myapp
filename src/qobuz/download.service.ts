import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { randomUUID } from 'crypto';
import { createWriteStream, promises as fs } from 'fs';
import { dirname, join } from 'path';
import { Subject } from 'rxjs';
import sanitize from 'sanitize-filename';
import { QobuzClientService } from './qobuz-client.service';
import { MetadataService, TrackTags } from './metadata.service';
import { QobuzItemType, QobuzQuality, qualityLabel } from './qobuz.constants';
import { parseReference } from './reference.util';
import {
  DownloadJob,
  DownloadPlan,
  QobuzAlbum,
  QobuzTrack,
  TrackProgress,
} from './qobuz.types';

@Injectable()
export class DownloadService {
  private readonly logger = new Logger(DownloadService.name);
  private readonly jobs = new Map<string, DownloadJob>();
  private readonly events = new Subject<DownloadJob>();
  private readonly downloadDir: string;
  private readonly defaultQuality: QobuzQuality;

  constructor(
    private readonly config: ConfigService,
    private readonly client: QobuzClientService,
    private readonly metadata: MetadataService,
  ) {
    this.downloadDir =
      this.config.get<string>('DOWNLOAD_DIR') ||
      join(process.cwd(), 'downloads');
    this.defaultQuality =
      (Number(this.config.get('DEFAULT_QUALITY')) as QobuzQuality) ||
      QobuzQuality.HIRES192;
  }

  /** Stream of job snapshots for SSE consumers. */
  get stream() {
    return this.events.asObservable();
  }

  getDownloadDir(): string {
    return this.downloadDir;
  }

  getDefaultQuality(): QobuzQuality {
    return this.defaultQuality;
  }

  listJobs(): DownloadJob[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  getJob(id: string): DownloadJob {
    const job = this.jobs.get(id);
    if (!job) throw new NotFoundException(`No job with id ${id}`);
    return job;
  }

  /**
   * Resolve a reference to a concrete download plan without starting a
   * download — useful for showing the user what they're about to fetch.
   */
  async preview(reference: string): Promise<DownloadPlan> {
    const ref = parseReference(reference);
    return this.buildPlan(ref.type, ref.id);
  }

  /** Create and start a download job for the given reference. */
  async startDownload(
    reference: string,
    quality?: QobuzQuality,
  ): Promise<DownloadJob> {
    const ref = parseReference(reference);
    const job: DownloadJob = {
      id: randomUUID(),
      reference,
      status: 'queued',
      title: reference,
      type: ref.type,
      requestedQuality: quality ?? this.defaultQuality,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      total: 0,
      completed: 0,
      tracks: [],
    };
    this.jobs.set(job.id, job);
    this.emit(job);

    // Run asynchronously; the caller polls/streams progress.
    void this.runJob(job, ref.type, ref.id);
    return job;
  }

  private async runJob(
    job: DownloadJob,
    type: QobuzItemType,
    id: string,
  ): Promise<void> {
    try {
      const plan = await this.buildPlan(type, id);
      job.title = plan.title;
      job.total = plan.tracks.length;
      job.tracks = plan.tracks.map<TrackProgress>((t) => ({
        trackId: t.id,
        title: trackDisplayName(t),
        status: 'pending',
        percent: 0,
      }));
      job.status = 'running';
      this.emit(job);

      const targetDir = plan.folder
        ? join(this.downloadDir, plan.folder)
        : this.downloadDir;
      await fs.mkdir(targetDir, { recursive: true });

      const coverPath = await this.maybeDownloadCover(plan.album, targetDir);

      for (let i = 0; i < plan.tracks.length; i++) {
        const track = plan.tracks[i];
        const prog = job.tracks[i];
        try {
          prog.status = 'downloading';
          this.emit(job);
          const path = await this.downloadTrack(
            track,
            targetDir,
            job.requestedQuality,
            plan,
            coverPath,
            (percent, q) => {
              prog.percent = percent;
              prog.quality = q;
              this.emit(job);
            },
          );
          prog.status = 'done';
          prog.percent = 100;
          prog.path = path;
          job.completed++;
        } catch (err) {
          prog.status = 'error';
          prog.error = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Track ${track.id} failed: ${prog.error}`);
        }
        job.updatedAt = Date.now();
        this.emit(job);
      }

      job.status = 'completed';
      this.emit(job);
      this.logger.log(
        `Job ${job.id} finished: ${job.completed}/${job.total} tracks`,
      );
    } catch (err) {
      job.status = 'failed';
      job.error = err instanceof Error ? err.message : String(err);
      this.emit(job);
      this.logger.error(`Job ${job.id} failed: ${job.error}`);
    }
  }

  /** Turn a typed reference into the list of tracks to download. */
  private async buildPlan(
    type: QobuzItemType,
    id: string,
  ): Promise<DownloadPlan> {
    switch (type) {
      case 'track': {
        const track = await this.client.getTrack(id);
        return {
          type,
          title: trackDisplayName(track),
          folder: track.album ? albumFolder(track.album) : '',
          tracks: [track],
          album: track.album,
        };
      }
      case 'album': {
        const album = await this.client.getAlbum(id);
        const tracks = (album.tracks?.items ?? []).map((t) => ({
          ...t,
          album,
        }));
        return {
          type,
          title: `${album.artist?.name ?? 'Unknown'} - ${album.title}`,
          folder: albumFolder(album),
          tracks,
          album,
        };
      }
      case 'playlist': {
        const playlist = await this.client.getPlaylist(id);
        return {
          type,
          title: playlist.name,
          folder: sanitize(playlist.name) || `playlist-${id}`,
          tracks: playlist.tracks?.items ?? [],
        };
      }
      case 'artist': {
        const artist = await this.client.getArtist(id);
        const albums = artist.albums?.items ?? [];
        const tracks: QobuzTrack[] = [];
        for (const summary of albums) {
          const full = await this.client.getAlbum(summary.id);
          for (const t of full.tracks?.items ?? []) {
            tracks.push({ ...t, album: full });
          }
        }
        return {
          type,
          title: artist.name,
          folder: sanitize(artist.name) || `artist-${id}`,
          tracks,
        };
      }
      default:
        throw new Error(`Unsupported reference type: ${type}`);
    }
  }

  private async downloadTrack(
    track: QobuzTrack,
    targetDir: string,
    quality: QobuzQuality,
    plan: DownloadPlan,
    coverPath: string | undefined,
    onProgress: (percent: number, q: QobuzQuality) => void,
  ): Promise<string> {
    const file = await this.client.getFileUrl(track.id, quality);
    const isFlac =
      (file.mime_type?.includes('flac') ?? false) ||
      file.format_id !== QobuzQuality.MP3;
    const ext = isFlac ? 'flac' : 'mp3';

    const filename = buildTrackFilename(track, plan, ext);
    const finalPath = join(targetDir, filename);
    const tmpPath = `${finalPath}.part`;
    await fs.mkdir(dirname(finalPath), { recursive: true });

    this.logger.debug(
      `Downloading "${filename}" (${qualityLabel(file.format_id)})`,
    );

    const response = await axios.get(file.url, {
      responseType: 'stream',
      timeout: 0,
    });
    const total = Number(response.headers['content-length']) || 0;
    let received = 0;

    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(tmpPath);
      response.data.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (total > 0) {
          onProgress(
            Math.min(99, Math.round((received / total) * 100)),
            file.format_id,
          );
        }
      });
      response.data.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      response.data.pipe(out);
    });

    await fs.rename(tmpPath, finalPath);
    await this.metadata.tag(
      finalPath,
      isFlac,
      buildTags(track, plan),
      coverPath,
    );
    onProgress(100, file.format_id);
    return finalPath;
  }

  private async maybeDownloadCover(
    album: QobuzAlbum | undefined,
    targetDir: string,
  ): Promise<string | undefined> {
    const url = album?.image?.large || album?.image?.small;
    if (!url) return undefined;
    try {
      const coverPath = join(targetDir, 'cover.jpg');
      const response = await axios.get(url, { responseType: 'arraybuffer' });
      await fs.writeFile(coverPath, Buffer.from(response.data));
      return coverPath;
    } catch (err) {
      this.logger.warn(
        `Could not download cover art: ${err instanceof Error ? err.message : err}`,
      );
      return undefined;
    }
  }

  private emit(job: DownloadJob): void {
    job.updatedAt = Date.now();
    // Emit a shallow clone so SSE consumers see a stable snapshot.
    this.events.next({ ...job, tracks: job.tracks.map((t) => ({ ...t })) });
  }
}

// ---- pure helpers ---------------------------------------------------------

function trackDisplayName(track: QobuzTrack): string {
  const base = track.title ?? `track-${track.id}`;
  return track.version ? `${base} (${track.version})` : base;
}

function albumFolder(album: QobuzAlbum): string {
  const artist = album.artist?.name ?? 'Unknown Artist';
  const name = album.version
    ? `${album.title} (${album.version})`
    : album.title;
  return sanitize(`${artist} - ${name}`) || `album-${album.id}`;
}

function buildTrackFilename(
  track: QobuzTrack,
  plan: DownloadPlan,
  ext: string,
): string {
  const name = trackDisplayName(track);
  if (plan.type === 'track') {
    const artist = track.performer?.name || track.album?.artist?.name || '';
    const prefix = artist ? `${artist} - ` : '';
    return `${sanitize(`${prefix}${name}`) || `track-${track.id}`}.${ext}`;
  }
  const num = track.track_number
    ? String(track.track_number).padStart(2, '0')
    : '';
  const prefix = num ? `${num} - ` : '';
  return `${sanitize(`${prefix}${name}`) || `track-${track.id}`}.${ext}`;
}

function buildTags(track: QobuzTrack, plan: DownloadPlan): TrackTags {
  const album = track.album ?? plan.album;
  const year = album?.release_date_original
    ? album.release_date_original.slice(0, 4)
    : album?.released_at
      ? String(new Date(album.released_at * 1000).getFullYear())
      : undefined;
  return {
    title: track.title,
    artist: track.performer?.name || album?.artist?.name,
    albumArtist: album?.artist?.name,
    album: album?.title,
    trackNumber: track.track_number,
    trackTotal: album?.tracks_count,
    discNumber: track.media_number,
    year,
    genre: album?.genre?.name,
    composer: track.composer?.name,
    isrc: track.isrc,
    copyright: track.copyright || album?.copyright,
    label: album?.label?.name,
  };
}

// Re-exported for tests.
export const __test = {
  trackDisplayName,
  albumFolder,
  buildTrackFilename,
  buildTags,
};
