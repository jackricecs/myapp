import { QobuzItemType } from './qobuz.constants';
import { ResolvedReference } from './qobuz.types';

const TYPE_ALIASES: Record<string, QobuzItemType> = {
  track: 'track',
  album: 'album',
  playlist: 'playlist',
  artist: 'artist',
  interpreter: 'artist',
  label: 'label',
};

/**
 * Parse a Qobuz share URL or a `type:id` shorthand into a typed reference.
 *
 * Accepts forms like:
 *   https://open.qobuz.com/album/abc123
 *   https://play.qobuz.com/track/12345678
 *   https://www.qobuz.com/us-en/album/.../abc123
 *   album/abc123
 *   track:12345678
 */
export function parseReference(input: string): ResolvedReference {
  const raw = input.trim();
  if (!raw) throw new Error('Empty reference');

  // type:id shorthand
  const shorthand = /^(track|album|playlist|artist|label):([\w-]+)$/i.exec(raw);
  if (shorthand) {
    return {
      type: TYPE_ALIASES[shorthand[1].toLowerCase()],
      id: shorthand[2],
    };
  }

  // Interpret as a URL (with scheme) or a bare path. We only split paths by
  // "/" — for a schemeless input we must NOT run it through new URL() or the
  // first segment would be parsed as the host.
  let segments: string[];
  if (raw.includes('://')) {
    try {
      segments = new URL(raw).pathname.split('/').filter(Boolean);
    } catch {
      segments = raw.split(/[?#]/)[0].split('/').filter(Boolean);
    }
  } else {
    segments = raw.split(/[?#]/)[0].split('/').filter(Boolean);
  }

  // Find a known type keyword. Qobuz ids are always the final path segment,
  // whether the URL is `/album/{id}` (player) or `/album/{slug}/{id}` (store).
  for (let i = 0; i < segments.length - 1; i++) {
    const type = TYPE_ALIASES[segments[i].toLowerCase()];
    if (type) {
      const id = segments[segments.length - 1];
      if (id) return { type, id };
    }
  }

  // Bare numeric id with no type — assume a track.
  if (/^\d+$/.test(raw)) {
    return { type: 'track', id: raw };
  }

  throw new Error(
    `Could not recognise a Qobuz track/album/playlist/artist in "${input}"`,
  );
}
