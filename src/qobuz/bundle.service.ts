import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import {
  BROWSER_USER_AGENT,
  QOBUZ_LOGIN_PAGE,
  QOBUZ_PLAY_ORIGIN,
} from './qobuz.constants';
import { QobuzAppCredentials } from './qobuz.types';

/**
 * Extracts the `app_id` and the candidate app `secrets` from the Qobuz web
 * player's JavaScript bundle.
 *
 * This is a faithful port of the well-known "spoofbuz" technique used by
 * qobuz-dl: the secrets are split across timezone-keyed seed/info/extras
 * fragments inside bundle.js, reassembled, and base64 decoded.
 */
@Injectable()
export class BundleService {
  private readonly logger = new Logger(BundleService.name);

  private readonly bundleUrlRegex =
    /<script src="(\/resources\/\d+\.\d+\.\d+-[a-z]\d{3}\/bundle\.js)"><\/script>/;
  private readonly appIdRegex =
    /production:\{api:\{appId:"(\d{9})",appSecret:"(\w{32})"/;
  private readonly seedTimezoneRegex =
    /[a-z]\.initialSeed\("([\w=]+)",window\.utimezone\.([a-z]+)\)/g;

  /** Download the bundle and parse credentials out of it. */
  async fetchCredentials(): Promise<QobuzAppCredentials> {
    const bundle = await this.downloadBundle();
    const appId = this.extractAppId(bundle);
    const secrets = this.extractSecrets(bundle);
    if (!appId || secrets.length === 0) {
      throw new Error(
        'Failed to parse app_id/secrets from the Qobuz bundle. ' +
          'Qobuz may have changed their web player; provide QOBUZ_APP_ID and ' +
          'QOBUZ_SECRET manually instead.',
      );
    }
    this.logger.log(
      `Extracted Qobuz credentials from bundle (app_id=${appId}, ${secrets.length} secret candidate(s))`,
    );
    return { appId, secrets };
  }

  private async downloadBundle(): Promise<string> {
    const headers = { 'User-Agent': BROWSER_USER_AGENT };
    const loginPage = await axios.get<string>(QOBUZ_LOGIN_PAGE, {
      headers,
      responseType: 'text',
    });
    const match = this.bundleUrlRegex.exec(loginPage.data);
    if (!match) {
      throw new Error('Could not locate bundle.js URL on the Qobuz login page');
    }
    const bundleUrl = QOBUZ_PLAY_ORIGIN + match[1];
    this.logger.debug(`Fetching Qobuz bundle: ${bundleUrl}`);
    const bundle = await axios.get<string>(bundleUrl, {
      headers,
      responseType: 'text',
    });
    return bundle.data;
  }

  private extractAppId(bundle: string): string | null {
    const match = this.appIdRegex.exec(bundle);
    return match ? match[1] : null;
  }

  /**
   * Reassemble every candidate secret. Ordering mirrors the original JS: the
   * second timezone seed is moved to the front before the info/extras
   * fragments are appended.
   */
  private extractSecrets(bundle: string): string[] {
    // timezone -> [seed, info?, extras?]
    const secrets = new Map<string, string[]>();
    for (const m of bundle.matchAll(this.seedTimezoneRegex)) {
      const [, seed, timezone] = m;
      secrets.set(timezone, [seed]);
    }
    if (secrets.size === 0) return [];

    // Move the key at index 1 to the front (matches Python move_to_end(..., last=False)).
    const keys = [...secrets.keys()];
    if (keys.length > 1) {
      const reordered = [keys[1], ...keys.filter((_, i) => i !== 1)];
      const rebuilt = new Map<string, string[]>();
      for (const k of reordered) rebuilt.set(k, secrets.get(k)!);
      secrets.clear();
      for (const [k, v] of rebuilt) secrets.set(k, v);
    }

    const timezonesCapitalized = [...secrets.keys()]
      .map((tz) => tz.charAt(0).toUpperCase() + tz.slice(1))
      .join('|');
    const infoExtrasRegex = new RegExp(
      `name:"\\w+/(${timezonesCapitalized})",info:"([\\w=]+)",extras:"([\\w=]+)"`,
      'g',
    );
    for (const m of bundle.matchAll(infoExtrasRegex)) {
      const [, timezone, info, extras] = m;
      const key = timezone.toLowerCase();
      const existing = secrets.get(key);
      if (existing) existing.push(info, extras);
    }

    const result: string[] = [];
    for (const parts of secrets.values()) {
      const joined = parts.join('');
      // The trailing 44 chars are a checksum that is not part of the secret.
      const trimmed = joined.slice(0, -44);
      if (!trimmed) continue;
      try {
        const decoded = Buffer.from(trimmed, 'base64').toString('utf-8');
        if (decoded) result.push(decoded);
      } catch {
        // ignore malformed fragments
      }
    }
    return result;
  }
}
