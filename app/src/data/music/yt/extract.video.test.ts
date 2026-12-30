import { describe, expect, it } from 'vitest';
import { trackOf } from './extract';

const UGC = 'MUSIC_VIDEO_TYPE_UGC';
const ATV = 'MUSIC_VIDEO_TYPE_ATV';

const watch = (type: string) => ({
  clickTrackingParams: 'x',
  watchEndpoint: {
    videoId: 'vid',
    watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } },
  },
});

const thumb = (width: number, height: number) => ({
  thumbnails: [{ url: `https://img/${width}x${height}.jpg`, width, height }],
});

/** A playlist row as the WEB client sends it, with a play button stating [type]. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    videoId: 'vid00000001',
    title: { runs: [{ text: 'A song' }] },
    lengthText: { simpleText: '3:48' },
    shortBylineText: { runs: [{ text: 'An artist', navigationEndpoint: { browseEndpoint: { browseId: 'UC_ARTIST' } } }] },
    overlay: { musicItemThumbnailOverlayRenderer: { content: { musicPlayButtonRenderer: { playNavigationEndpoint: watch(UGC) } } } },
    thumbnail: thumb(400, 225),
    ...overrides,
  };
}

describe('trackOf: a row is a music video or a catalogue song by what YouTube states', () => {
  it('marks a stated video upload a video, even with square cover art', () => {
    const t = trackOf(row({ thumbnail: thumb(400, 400) }), 'playlistVideoRenderer');
    expect(t?.video).toBe(true);
  });

  it('marks a stated catalogue track a song, even with widescreen art', () => {
    const t = trackOf(row({ overlay: { content: { musicPlayButtonRenderer: { playNavigationEndpoint: watch(ATV) } } } }), 'playlistVideoRenderer');
    expect(t?.video).toBe(false);
  });

  it('falls back to the artwork’s shape when no type is stated', () => {
    const bare = row({ overlay: {} });
    expect(trackOf(bare, 'playlistVideoRenderer')?.video).toBe(true);
    expect(trackOf({ ...bare, thumbnail: thumb(400, 400) }, 'playlistVideoRenderer')?.video).toBe(false);
  });

  it('reads the type off the row’s own endpoint too, and calls a lockup card a video', () => {
    const t = trackOf(row({ overlay: {}, navigationEndpoint: watch(ATV), thumbnail: thumb(400, 225) }), 'playlistVideoRenderer');
    expect(t?.video).toBe(false);
    const lockup = trackOf(
      {
        contentId: 'vid00000002',
        contentType: 'MUSIC_VIDEO_TYPE_ATV',
        metadata: { lockupMetadataViewModel: { title: { content: 'A card' } } },
        contentImage: { thumbnailViewModel: { image: { sources: [{ url: 'https://img/x.jpg', width: 400, height: 400 }] } } },
      },
      'lockupViewModel',
    );
    expect(lockup?.video).toBe(true);
  });
});
