import { describe, expect, it } from 'vitest';
import { browseHref } from './links';

describe('browseHref for playlist links', () => {
  it('opens a bare playlist id as a playlist, not as /browse (which YouTube 400s)', () => {
    expect(browseHref({ browseId: 'PLauIakxQC9OXxmial8RvMM0R3a9HZYUU7', params: null })).toBe(
      '/playlist/PLauIakxQC9OXxmial8RvMM0R3a9HZYUU7',
    );
  });

  it('opens mixes and radios as playlists, and an album list id as an album', () => {
    expect(browseHref({ browseId: 'RDAMVMabcd1234', params: null })).toBe('/playlist/RDAMVMabcd1234');
    expect(browseHref({ browseId: 'OLAK5uy_kAbC', params: null })).toBe('/album/OLAK5uy_kAbC');
    expect(browseHref({ browseId: 'VLOLAK5uy_kAbC', params: null })).toBe('/album/VLOLAK5uy_kAbC');
  });

  it('keeps VL-prefixed list ids, music album ids and channel ids on their own routes', () => {
    expect(browseHref({ browseId: 'VLPL123', params: null })).toBe('/playlist/VLPL123');
    expect(browseHref({ browseId: 'MPREb_abc', params: null })).toBe('/album/MPREb_abc');
    expect(browseHref({ browseId: 'UCabc', params: null })).toBe('/artist/UCabc');
    expect(browseHref({ browseId: 'dechord:genre:Amapiano', params: null })).toBe('/browse/dechord%3Agenre%3AAmapiano');
  });
});
