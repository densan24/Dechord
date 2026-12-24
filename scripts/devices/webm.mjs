/**
 * [seconds] of sound as YouTube serves it: Opus in WebM, seekable by its cues,
 * at about 130 kbps. The packets are noise (any bytes decode to something), so
 * no encoder is needed and the system hears a page that is really playing.
 */
export function webm(seconds) {
  const size = (n, bytes = 8) => Buffer.from(Array.from({ length: bytes }, (_, i) => (i === 0 ? 0x80 >> (bytes - 1) : 0) | (Math.floor(n / 2 ** (8 * (bytes - 1 - i))) & 0xff)));
  const box = (id, ...parts) => {
    const body = Buffer.concat(parts);
    return Buffer.concat([Buffer.from(id, 'hex'), size(body.length), body]);
  };
  const uint = (id, n) => {
    const hex = n.toString(16);
    return box(id, Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex'));
  };
  const float = (id, n) => {
    const b = Buffer.alloc(8);
    b.writeDoubleBE(n);
    return box(id, b);
  };
  const text = (id, s) => box(id, Buffer.from(s));

  let seed = 7;
  const noise = (length) => Buffer.from(Array.from({ length }, () => (seed = (seed * 48271) % 2147483647) & 0xff));
  // 20 ms, full band, stereo, one frame to a packet.
  const packets = Array.from({ length: 50 }, () => Buffer.concat([Buffer.from([0xfc]), noise(324)]));

  const head = box('1a45dfa3', uint('4286', 1), uint('42f7', 1), uint('42f2', 4), uint('42f3', 8), text('4282', 'webm'), uint('4287', 4), uint('4285', 2));
  const opusHead = Buffer.from('4f707573486561640102380180bb0000000000', 'hex');
  const info = box('1549a966', uint('2ad7b1', 1_000_000), float('4489', seconds * 1000), text('4d80', 'dechord'), text('5741', 'dechord'));
  const tracks = box('1654ae6b', box('ae',
    uint('d7', 1), uint('73c5', 1), uint('83', 2), text('86', 'A_OPUS'), box('63a2', opusHead), uint('56aa', 6_500_000), uint('56bb', 80_000_000),
    box('e1', float('b5', 48_000), uint('9f', 2)),
  ));

  const EVERY = 10;
  const clusters = [];
  for (let at = 0; at < seconds; at += EVERY) {
    const blocks = [];
    for (let ms = 0; ms < Math.min(EVERY, seconds - at) * 1000; ms += 20) {
      const start = Buffer.from([0x81, ms >> 8, ms & 0xff, 0x80]);
      blocks.push(box('a3', start, packets[(ms / 20) % packets.length]));
    }
    clusters.push(box('1f43b675', uint('e7', at * 1000), ...blocks));
  }
  const cues = (offset) => {
    let position = offset;
    return box('1c53bb6b', ...clusters.map((cluster, i) => {
      const fixed = Buffer.alloc(8);
      fixed.writeBigUInt64BE(BigInt(position));
      position += cluster.length;
      return box('bb', uint('b3', i * EVERY * 1000), box('b7', uint('f7', 1), box('f1', fixed)));
    }));
  };
  const before = info.length + tracks.length;
  const index = cues(before + cues(0).length);
  const body = Buffer.concat([info, tracks, index, ...clusters]);
  const segment = Buffer.concat([Buffer.from('18538067', 'hex'), size(body.length)]);
  const indexStart = head.length + segment.length + before;
  return { bytes: Buffer.concat([head, segment, body]), init: [0, indexStart - 1], index: [indexStart, indexStart + index.length - 1] };
}
