import { describe, expect, it } from 'vitest';
import { isVideoThumbnail } from './artwork';

describe('isVideoThumbnail', () => {
  it('treats i.ytimg.com stills as video thumbnails', () => {
    expect(isVideoThumbnail('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')).toBe(true);
    expect(isVideoThumbnail('https://i9.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')).toBe(true);
  });

  it('treats resizable CDN covers as square artwork', () => {
    expect(isVideoThumbnail('https://lh3.googleusercontent.com/example=w544-h544-l90-rj')).toBe(false);
    expect(isVideoThumbnail('https://yt3.googleusercontent.com/ytc/example=s900-c-k-c0x00ffffff-no-rj')).toBe(false);
    expect(isVideoThumbnail('https://ggpht.com/example')).toBe(false);
  });

  it('is false without artwork', () => {
    expect(isVideoThumbnail(null)).toBe(false);
    expect(isVideoThumbnail(undefined)).toBe(false);
    expect(isVideoThumbnail('')).toBe(false);
  });
});
