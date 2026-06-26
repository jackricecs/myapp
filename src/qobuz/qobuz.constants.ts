/**
 * Shared constants for the Qobuz integration.
 */

/** Base URL for the public Qobuz JSON API (same one the web player uses). */
export const QOBUZ_API_BASE = 'https://www.qobuz.com/api.json/0.2';

/** Login page used to discover the JS bundle that carries app_id + secrets. */
export const QOBUZ_LOGIN_PAGE = 'https://play.qobuz.com/login';

/** Origin used to resolve relative bundle URLs. */
export const QOBUZ_PLAY_ORIGIN = 'https://play.qobuz.com';

/**
 * Qobuz quality format ids.
 *   5  -> MP3 320kbps
 *   6  -> FLAC 16bit / 44.1kHz (CD quality)
 *   7  -> FLAC 24bit up to 96kHz (Hi-Res)
 *   27 -> FLAC 24bit up to 192kHz (Hi-Res)
 */
export enum QobuzQuality {
  MP3 = 5,
  FLAC = 6,
  HIRES96 = 7,
  HIRES192 = 27,
}

/** All valid format ids in descending quality order (used for fallback). */
export const QUALITY_FALLBACK_ORDER: QobuzQuality[] = [
  QobuzQuality.HIRES192,
  QobuzQuality.HIRES96,
  QobuzQuality.FLAC,
  QobuzQuality.MP3,
];

export const VALID_QUALITIES: QobuzQuality[] = [
  QobuzQuality.MP3,
  QobuzQuality.FLAC,
  QobuzQuality.HIRES96,
  QobuzQuality.HIRES192,
];

export function qualityLabel(q: QobuzQuality): string {
  switch (q) {
    case QobuzQuality.MP3:
      return 'MP3 320';
    case QobuzQuality.FLAC:
      return 'FLAC 16/44.1';
    case QobuzQuality.HIRES96:
      return 'FLAC 24/96';
    case QobuzQuality.HIRES192:
      return 'FLAC 24/192';
    default:
      return `format ${q}`;
  }
}

/**
 * A browser-like user agent. Qobuz's API is friendlier to requests that look
 * like they come from the official web player.
 */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** Recognised Qobuz content types found in share URLs. */
export type QobuzItemType = 'track' | 'album' | 'playlist' | 'artist' | 'label';
