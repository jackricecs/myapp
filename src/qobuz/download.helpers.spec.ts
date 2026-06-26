import { __test } from './download.service';
import { DownloadPlan, QobuzTrack } from './qobuz.types';

const { trackDisplayName, albumFolder, buildTrackFilename, buildTags } = __test;

const album = {
  id: 'al1',
  title: 'Greatest Hits',
  artist: { name: 'The Band' },
  genre: { name: 'Rock' },
  tracks_count: 12,
  release_date_original: '1999-05-20',
  label: { name: 'Some Label' },
};

const track: QobuzTrack = {
  id: 42,
  title: 'A Song',
  track_number: 3,
  media_number: 1,
  performer: { name: 'The Band' },
  composer: { name: 'A Writer' },
  isrc: 'US1234567890',
  album,
};

describe('download helpers', () => {
  it('builds a display name with version', () => {
    expect(trackDisplayName(track)).toBe('A Song');
    expect(trackDisplayName({ ...track, version: 'Live' })).toBe(
      'A Song (Live)',
    );
  });

  it('builds an album folder name', () => {
    expect(albumFolder(album)).toBe('The Band - Greatest Hits');
  });

  it('sanitizes illegal filesystem characters in folders', () => {
    const folder = albumFolder({ ...album, title: 'A/B: C?' });
    expect(folder).not.toMatch(/[\\/:?]/);
  });

  it('prefixes album tracks with a zero-padded track number', () => {
    const plan = { type: 'album' } as DownloadPlan;
    expect(buildTrackFilename(track, plan, 'flac')).toBe('03 - A Song.flac');
  });

  it('names single-track downloads with the artist', () => {
    const plan = { type: 'track' } as DownloadPlan;
    expect(buildTrackFilename(track, plan, 'flac')).toBe(
      'The Band - A Song.flac',
    );
  });

  it('maps Qobuz metadata into tags including the year', () => {
    const plan = { type: 'album', album } as DownloadPlan;
    const tags = buildTags(track, plan);
    expect(tags).toMatchObject({
      title: 'A Song',
      artist: 'The Band',
      album: 'Greatest Hits',
      trackNumber: 3,
      trackTotal: 12,
      discNumber: 1,
      year: '1999',
      genre: 'Rock',
      composer: 'A Writer',
      isrc: 'US1234567890',
      label: 'Some Label',
    });
  });
});
