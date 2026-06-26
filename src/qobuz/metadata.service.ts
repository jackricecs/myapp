import { Injectable, Logger } from '@nestjs/common';
import { spawn, spawnSync } from 'child_process';
import { promises as fs } from 'fs';
import NodeID3 from 'node-id3';

export interface TrackTags {
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  trackNumber?: number;
  trackTotal?: number;
  discNumber?: number;
  year?: string;
  genre?: string;
  composer?: string;
  isrc?: string;
  copyright?: string;
  label?: string;
}

/**
 * Writes audio tags (and embeds cover art) into downloaded files.
 *  - MP3  : handled natively via node-id3.
 *  - FLAC : handled via ffmpeg when available; otherwise skipped gracefully.
 */
@Injectable()
export class MetadataService {
  private readonly logger = new Logger(MetadataService.name);
  private ffmpegAvailable: boolean | null = null;

  hasFfmpeg(): boolean {
    if (this.ffmpegAvailable === null) {
      const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      this.ffmpegAvailable = !res.error && res.status === 0;
      if (!this.ffmpegAvailable) {
        this.logger.warn(
          'ffmpeg not found — FLAC files will be downloaded without embedded tags',
        );
      }
    }
    return this.ffmpegAvailable;
  }

  async tag(
    filePath: string,
    isFlac: boolean,
    tags: TrackTags,
    coverPath?: string,
  ): Promise<void> {
    try {
      if (isFlac) {
        await this.tagFlac(filePath, tags, coverPath);
      } else {
        this.tagMp3(filePath, tags, coverPath);
      }
    } catch (err) {
      // Tagging is best-effort; a failure should not discard the download.
      this.logger.warn(
        `Failed to tag ${filePath}: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  private tagMp3(filePath: string, tags: TrackTags, coverPath?: string): void {
    const id3: NodeID3.Tags = {
      title: tags.title,
      artist: tags.artist,
      performerInfo: tags.albumArtist,
      album: tags.album,
      trackNumber: tags.trackTotal
        ? `${tags.trackNumber ?? ''}/${tags.trackTotal}`
        : tags.trackNumber
          ? String(tags.trackNumber)
          : undefined,
      partOfSet: tags.discNumber ? String(tags.discNumber) : undefined,
      year: tags.year,
      genre: tags.genre,
      composer: tags.composer,
      ISRC: tags.isrc,
      copyright: tags.copyright,
      publisher: tags.label,
    };
    if (coverPath) {
      id3.image = coverPath;
    }
    NodeID3.write(id3, filePath);
  }

  private async tagFlac(
    filePath: string,
    tags: TrackTags,
    coverPath?: string,
  ): Promise<void> {
    if (!this.hasFfmpeg()) return;

    const tmpPath = `${filePath}.tagging.flac`;
    const meta: Record<string, string | undefined> = {
      TITLE: tags.title,
      ARTIST: tags.artist,
      ALBUMARTIST: tags.albumArtist,
      ALBUM: tags.album,
      TRACKNUMBER: tags.trackNumber ? String(tags.trackNumber) : undefined,
      TRACKTOTAL: tags.trackTotal ? String(tags.trackTotal) : undefined,
      DISCNUMBER: tags.discNumber ? String(tags.discNumber) : undefined,
      DATE: tags.year,
      GENRE: tags.genre,
      COMPOSER: tags.composer,
      ISRC: tags.isrc,
      COPYRIGHT: tags.copyright,
      LABEL: tags.label,
    };

    const args = ['-y', '-i', filePath];
    if (coverPath) args.push('-i', coverPath);
    args.push('-map', '0:a');
    if (coverPath) {
      args.push(
        '-map',
        '1:v',
        '-c:v',
        'copy',
        '-disposition:v',
        'attached_pic',
      );
    }
    args.push('-c:a', 'copy');
    for (const [key, value] of Object.entries(meta)) {
      if (value !== undefined && value !== '') {
        args.push('-metadata', `${key}=${value}`);
      }
    }
    args.push('-f', 'flac', tmpPath);

    await this.runFfmpeg(args);
    await fs.rename(tmpPath, filePath);
  }

  private runFfmpeg(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn('ffmpeg', args, {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      proc.stderr.on('data', (d) => (stderr += d.toString()));
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else
          reject(
            new Error(`ffmpeg exited with ${code}: ${stderr.slice(-500)}`),
          );
      });
    });
  }
}
