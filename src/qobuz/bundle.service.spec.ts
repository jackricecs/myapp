import { BundleService } from './bundle.service';

/**
 * Build a fragment whose (join -> slice(0,-44) -> base64 decode) yields the
 * given secret, mirroring the reassembly the extractor performs.
 */
function seedFor(secret: string): string {
  const b64 = Buffer.from(secret, 'utf-8').toString('base64');
  return b64 + 'A'.repeat(44);
}

describe('BundleService extraction', () => {
  const service = new BundleService();
  // Access private methods for unit testing.
  const extractAppId = (b: string) => (service as any).extractAppId(b);
  const extractSecrets = (b: string) => (service as any).extractSecrets(b);

  it('extracts a 9-digit app id', () => {
    const bundle =
      'foo production:{api:{appId:"123456789",appSecret:"' +
      '0'.repeat(32) +
      '"} bar';
    expect(extractAppId(bundle)).toBe('123456789');
  });

  it('returns null when no app id is present', () => {
    expect(extractAppId('nothing here')).toBeNull();
  });

  it('reassembles a single-seed secret', () => {
    const bundle = `a.initialSeed("${seedFor('topsecret')}",window.utimezone.berlin)`;
    expect(extractSecrets(bundle)).toContain('topsecret');
  });

  it('returns an empty array when no seeds are present', () => {
    expect(extractSecrets('no seeds at all')).toEqual([]);
  });
});
