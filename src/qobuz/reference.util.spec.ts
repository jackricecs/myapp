import { parseReference } from './reference.util';

describe('parseReference', () => {
  it('parses open.qobuz.com album URLs', () => {
    expect(parseReference('https://open.qobuz.com/album/abc123')).toEqual({
      type: 'album',
      id: 'abc123',
    });
  });

  it('parses play.qobuz.com track URLs', () => {
    expect(parseReference('https://play.qobuz.com/track/12345678')).toEqual({
      type: 'track',
      id: '12345678',
    });
  });

  it('parses localized www.qobuz.com album URLs', () => {
    expect(
      parseReference('https://www.qobuz.com/us-en/album/some-title/xyz789'),
    ).toEqual({ type: 'album', id: 'xyz789' });
  });

  it('parses playlist URLs', () => {
    expect(parseReference('https://open.qobuz.com/playlist/555')).toEqual({
      type: 'playlist',
      id: '555',
    });
  });

  it('parses artist (interpreter) URLs', () => {
    expect(
      parseReference('https://www.qobuz.com/us-en/interpreter/foo/999'),
    ).toEqual({ type: 'artist', id: '999' });
  });

  it('parses type:id shorthand', () => {
    expect(parseReference('album:abc')).toEqual({ type: 'album', id: 'abc' });
    expect(parseReference('track:12')).toEqual({ type: 'track', id: '12' });
  });

  it('parses a bare path', () => {
    expect(parseReference('album/abc123')).toEqual({
      type: 'album',
      id: 'abc123',
    });
  });

  it('treats a bare number as a track id', () => {
    expect(parseReference('12345678')).toEqual({
      type: 'track',
      id: '12345678',
    });
  });

  it('throws on unrecognised input', () => {
    expect(() => parseReference('not a qobuz link')).toThrow();
    expect(() => parseReference('')).toThrow();
  });
});
