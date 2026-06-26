import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance, AxiosError } from 'axios';
import { createHash } from 'crypto';
import { BundleService } from './bundle.service';
import {
  BROWSER_USER_AGENT,
  QOBUZ_API_BASE,
  QobuzQuality,
  QUALITY_FALLBACK_ORDER,
} from './qobuz.constants';
import {
  QobuzAlbum,
  QobuzArtist,
  QobuzPlaylist,
  QobuzTrack,
} from './qobuz.types';

/** A known, always-streamable track id used to validate app secrets. */
const SECRET_PROBE_TRACK_ID = 5966783;

export interface FileUrl {
  url: string;
  format_id: QobuzQuality;
  mime_type?: string;
  bit_depth?: number;
  sampling_rate?: number;
  /** Present when Qobuz returns a preview/sample instead of the full file. */
  sample?: boolean;
}

function md5(input: string): string {
  return createHash('md5').update(input).digest('hex');
}

/**
 * Thin client over the Qobuz JSON API. Handles credential resolution,
 * login, request signing and the handful of endpoints we need.
 */
@Injectable()
export class QobuzClientService implements OnModuleInit {
  private readonly logger = new Logger(QobuzClientService.name);
  private http!: AxiosInstance;

  private appId = '';
  private secret = '';
  private userAuthToken = '';
  private ready = false;
  private initError?: string;

  constructor(
    private readonly config: ConfigService,
    private readonly bundle: BundleService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.initialize();
    } catch (err) {
      // Don't crash the app if Qobuz can't be reached at boot; surface the
      // problem through the API instead so the user can fix their config.
      this.initError = err instanceof Error ? err.message : String(err);
      this.logger.error(`Qobuz init failed: ${this.initError}`);
    }
  }

  isReady(): boolean {
    return this.ready;
  }

  getStatus(): { ready: boolean; appId?: string; error?: string } {
    return {
      ready: this.ready,
      appId: this.ready ? this.appId : undefined,
      error: this.initError,
    };
  }

  /** Resolve credentials, log in, and validate the working secret. */
  async initialize(): Promise<void> {
    const { appId, secrets } = await this.resolveCredentials();
    this.appId = appId;

    this.http = axios.create({
      baseURL: QOBUZ_API_BASE,
      timeout: 30000,
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        'X-App-Id': appId,
      },
    });

    await this.login();
    this.secret = await this.findValidSecret(secrets);
    this.ready = true;
    this.initError = undefined;
    this.logger.log('Qobuz client ready');
  }

  /** Config values take precedence; fall back to bundle extraction. */
  private async resolveCredentials(): Promise<{
    appId: string;
    secrets: string[];
  }> {
    const cfgAppId = this.config.get<string>('QOBUZ_APP_ID');
    const cfgSecret = this.config.get<string>('QOBUZ_SECRET');
    const configuredSecrets = (cfgSecret ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (cfgAppId && configuredSecrets.length > 0) {
      this.logger.log('Using Qobuz app_id/secret from configuration');
      return { appId: cfgAppId, secrets: configuredSecrets };
    }

    this.logger.log(
      'Resolving Qobuz credentials from the web player bundle' +
        (cfgAppId ? ' (app_id from config)' : ''),
    );
    const fromBundle = await this.bundle.fetchCredentials();
    return {
      appId: cfgAppId || fromBundle.appId,
      secrets:
        configuredSecrets.length > 0
          ? [...configuredSecrets, ...fromBundle.secrets]
          : fromBundle.secrets,
    };
  }

  private async login(): Promise<void> {
    const token = this.config.get<string>('QOBUZ_USER_AUTH_TOKEN');
    if (token) {
      this.userAuthToken = token;
      this.http.defaults.headers.common['X-User-Auth-Token'] = token;
      this.logger.log('Authenticated with provided user auth token');
      return;
    }

    const email = this.config.get<string>('QOBUZ_EMAIL');
    const md5Pwd = this.config.get<string>('QOBUZ_PASSWORD_MD5');
    const plainPwd = this.config.get<string>('QOBUZ_PASSWORD');
    if (!email || (!md5Pwd && !plainPwd)) {
      throw new Error(
        'Missing credentials: set QOBUZ_USER_AUTH_TOKEN, or QOBUZ_EMAIL plus ' +
          'QOBUZ_PASSWORD / QOBUZ_PASSWORD_MD5',
      );
    }
    const password = md5Pwd || md5(plainPwd!);

    try {
      const { data } = await this.http.post('/user/login', null, {
        params: { email, password, app_id: this.appId },
      });
      if (!data?.user_auth_token) {
        throw new Error('Login succeeded but no user_auth_token was returned');
      }
      const credential = data.user?.credential?.label;
      this.userAuthToken = data.user_auth_token;
      this.http.defaults.headers.common['X-User-Auth-Token'] =
        this.userAuthToken;
      this.logger.log(
        `Logged in as ${email}${credential ? ` (${credential})` : ''}`,
      );
    } catch (err) {
      const status = (err as AxiosError).response?.status;
      if (status === 401) {
        throw new Error('Qobuz login failed: invalid email/password');
      }
      if (status === 400) {
        throw new Error('Qobuz login failed: invalid app_id');
      }
      throw err;
    }
  }

  /** Probe each candidate secret until one produces a valid file URL. */
  private async findValidSecret(secrets: string[]): Promise<string> {
    for (const secret of secrets) {
      try {
        await this.requestFileUrl(
          SECRET_PROBE_TRACK_ID,
          QobuzQuality.MP3,
          secret,
        );
        this.logger.log('Validated working app secret');
        return secret;
      } catch {
        // try the next candidate
      }
    }
    throw new Error(
      'None of the candidate app secrets were accepted by Qobuz. ' +
        'Provide a valid QOBUZ_SECRET or let the bundle extractor run.',
    );
  }

  private signFileUrl(
    trackId: number,
    formatId: QobuzQuality,
    ts: number,
    secret: string,
  ): string {
    // Params are concatenated in alphabetical order: format_id, intent, track_id.
    const toSign =
      `trackgetFileUrlformat_id${formatId}intentstream` +
      `track_id${trackId}${ts}${secret}`;
    return md5(toSign);
  }

  private async requestFileUrl(
    trackId: number,
    formatId: QobuzQuality,
    secret: string,
  ): Promise<FileUrl> {
    const ts = Math.floor(Date.now() / 1000);
    const sig = this.signFileUrl(trackId, formatId, ts, secret);
    const { data } = await this.http.get<FileUrl>('/track/getFileUrl', {
      params: {
        request_ts: ts,
        request_sig: sig,
        track_id: trackId,
        format_id: formatId,
        intent: 'stream',
      },
    });
    if (!data?.url) {
      throw new Error('No download URL returned for track');
    }
    return data;
  }

  /**
   * Resolve a downloadable file URL for a track, honouring the requested
   * quality and falling back to lower formats when the requested one is not
   * available for this track/subscription.
   */
  async getFileUrl(
    trackId: number,
    requestedQuality: QobuzQuality,
  ): Promise<FileUrl> {
    this.assertReady();
    const order = [
      requestedQuality,
      ...QUALITY_FALLBACK_ORDER.filter((q) => q < requestedQuality),
    ];
    let lastError: unknown;
    for (const quality of order) {
      try {
        const file = await this.requestFileUrl(trackId, quality, this.secret);
        if (file.sample) {
          // Only a preview is available at this quality; try a lower one.
          lastError = new Error('Only a sample is available at this quality');
          continue;
        }
        return file;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('Unable to resolve a downloadable URL for this track');
  }

  // ---- Metadata endpoints -------------------------------------------------

  async getTrack(trackId: number | string): Promise<QobuzTrack> {
    this.assertReady();
    const { data } = await this.http.get('/track/get', {
      params: { track_id: trackId },
    });
    return data;
  }

  async getAlbum(albumId: string): Promise<QobuzAlbum> {
    this.assertReady();
    const { data } = await this.http.get('/album/get', {
      params: { album_id: albumId },
    });
    return data;
  }

  async getPlaylist(playlistId: string | number): Promise<QobuzPlaylist> {
    this.assertReady();
    const { data } = await this.http.get('/playlist/get', {
      params: {
        playlist_id: playlistId,
        extra: 'tracks',
        limit: 1000,
        offset: 0,
      },
    });
    return data;
  }

  async getArtist(artistId: string | number): Promise<QobuzArtist> {
    this.assertReady();
    const { data } = await this.http.get('/artist/get', {
      params: { artist_id: artistId, extra: 'albums', limit: 100, offset: 0 },
    });
    return data;
  }

  async search(
    query: string,
    type: 'track' | 'album' | 'artist' | 'playlist',
    limit = 20,
  ): Promise<any> {
    this.assertReady();
    const { data } = await this.http.get(`/${type}/search`, {
      params: { query, limit, offset: 0 },
    });
    return data;
  }

  private assertReady(): void {
    if (!this.ready) {
      throw new Error(
        this.initError
          ? `Qobuz client not ready: ${this.initError}`
          : 'Qobuz client is still initializing',
      );
    }
  }
}
