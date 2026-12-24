/**
 * A stand-in for YouTube, for machines YouTube won't serve (it refuses a data
 * centre's address: "Sign in to confirm you’re not a bot"). It answers the
 * running app's own requests as they leave the page, through DevTools, so the
 * build under test is the one people install, unchanged.
 *
 * It does what stopped songs after a minute (docs/youtube-playback.md): some
 * visitors are refused every range past the first 60 seconds. Harsher than
 * YouTube, every visitor here serves one song in full and is cut off in the
 * next: by turns with the experiment's mark on its URLs, which the app can see
 * before it starts, and without one, which it only finds out mid-song.
 */
import { webm } from './webm.mjs';

const CAPPED = '52227522';
const LENGTH = 200;
const CAPPED_AT = 60;

/** Where a request is really going: on Android it rides in the app's own proxy's path (app/src/shell/native.ts). */
function targetOf(address) {
  const url = new URL(address);
  const inProxy = /^\/p\/([\w-]+)$/.exec(url.pathname);
  return inProxy && url.hostname === '127.0.0.1' ? new URL(Buffer.from(inProxy[1], 'base64url').toString() + url.search) : url;
}

/** @param page from page.mjs */
export async function standIn(page) {
  const song = webm(LENGTH);
  const seen = { visitors: 0, players: [], refused: 0, served: 0, errors: new Set() };
  /** The song each visitor was given in full. */
  const full = new Map();
  const cut = new Map();
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const answer = (status, body = '', more = {}) => ({ status, body: Buffer.from(body), headers: { ...headers, ...more } });
  const json = (value) => answer(200, JSON.stringify(value), { 'content-type': 'application/json' });

  /** What youtube.com's own page would tell a new visitor about itself; YouTube.js reads it by position. */
  function visit() {
    const device = Array(108).fill(null);
    Object.assign(device, { 0: 'en', 1: 'MW', 3: '127.0.0.1', 11: '', 12: '', 13: `visitor-${seen.visitors++}`, 16: '2.20261222.00.00', 17: 'Windows', 18: '10.0', 61: [''], 79: 'Africa/Blantyre', 86: 'Chrome', 87: '143.0.0.0' });
    return answer(200, `)]}'\n${JSON.stringify([[null, null, [[device], 'key']]])}`);
  }

  function player(asked) {
    const { clientName, visitorData } = asked.context.client;
    // The first of all is cut off from its first song, as an unlucky new install is.
    if (!full.has(visitorData)) full.set(visitorData, full.size ? asked.videoId : null);
    const limited = full.get(visitorData) !== asked.videoId;
    if (limited && !cut.has(asked.videoId)) cut.set(asked.videoId, cut.size % 2 ? 'unmarked' : 'marked');
    const marked = limited && cut.get(asked.videoId) === 'marked';
    seen.players.push(`${asked.videoId} ${clientName} ${visitorData}: ${limited ? `the first minute, ${cut.get(asked.videoId)}` : 'in full'}`);
    if (clientName !== 'VISIONOS') return json({ playabilityStatus: { status: 'UNPLAYABLE', reason: 'The stand-in only answers VISIONOS' } });
    const query = new URLSearchParams({ c: clientName, id: asked.videoId, expire: String(Math.floor(Date.now() / 1000) + 20_000), fexp: `51331020,${marked ? CAPPED : '51552689'}`, till: String(limited ? CAPPED_AT : LENGTH) });
    return json({
      playabilityStatus: { status: 'OK' },
      videoDetails: { videoId: asked.videoId, title: `Song ${asked.videoId}`, author: 'Stand-in', lengthSeconds: String(LENGTH), thumbnail: { thumbnails: [] } },
      streamingData: {
        expiresInSeconds: '20000',
        adaptiveFormats: [{
          itag: 251,
          url: `https://rr1---sn-standin.googlevideo.com/videoplayback?${query}`,
          mimeType: 'audio/webm; codecs="opus"',
          bitrate: 133_000,
          averageBitrate: 130_000,
          initRange: { start: String(song.init[0]), end: String(song.init[1]) },
          indexRange: { start: String(song.index[0]), end: String(song.index[1]) },
          contentLength: String(song.bytes.length),
          approxDurationMs: String(LENGTH * 1000),
          lastModified: '1',
          quality: 'tiny',
          projectionType: 'RECTANGULAR',
          audioQuality: 'AUDIO_QUALITY_MEDIUM',
          audioSampleRate: '48000',
          audioChannels: 2,
        }],
      },
    });
  }

  function stream(url, range) {
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(range ?? url.searchParams.get('range') ?? '') ?? [];
    const start = Number(from ?? 0);
    const end = to ? Math.min(Number(to), song.bytes.length - 1) : song.bytes.length - 1;
    if (start / song.bytes.length >= Number(url.searchParams.get('till')) / LENGTH) {
      seen.refused++;
      return answer(403);
    }
    seen.served++;
    return answer(206, song.bytes.subarray(start, end + 1), { 'content-type': 'audio/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${song.bytes.length}` });
  }

  function respond({ method, headers: sent, postData, url: address }) {
    const url = targetOf(address);
    const youtube = url.hostname === 'www.youtube.com' || url.hostname === 'youtube.com';
    if (!youtube && !url.hostname.endsWith('.googlevideo.com')) return null;
    if (method === 'OPTIONS') return answer(204);
    if (!youtube) return stream(url, sent.Range ?? sent.range);
    if (url.pathname === '/sw.js_data') return visit();
    if (url.pathname === '/iframe_api') return answer(200, "var scriptUrl = 'https:\\/\\/www.youtube.com\\/s\\/player\\/5tand1n0\\/www-widgetapi.vflset\\/www-widgetapi.js';");
    if (url.pathname.startsWith('/s/player/')) return answer(200, '(function(){var a={signatureTimestamp:20000};})();');
    if (url.pathname === '/youtubei/v1/config') return json({});
    if (url.pathname === '/youtubei/v1/player') return player(JSON.parse(postData));
    return answer(404);
  }

  page.on('Fetch.requestPaused', async ({ requestId, request }) => {
    try {
      if (request.hasPostData && request.postData === undefined) {
        request.postData = (await page.send('Network.getRequestPostData', { requestId }).catch(() => ({ postData: '{}' }))).postData;
      }
      const reply = respond(request);
      if (!reply) return void (await page.send('Fetch.continueRequest', { requestId }));
      await page.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: reply.status,
        responseHeaders: Object.entries(reply.headers).map(([name, value]) => ({ name, value })),
        body: reply.body.toString('base64'),
      });
    } catch (error) {
      // A request dropped by a new page or another song has no one left to answer.
      if (!/Invalid InterceptionId|closed its page/.test(error.message)) seen.errors.add(error.message);
    }
  });
  await page.send('Fetch.enable', {
    patterns: ['https://www.youtube.com/*', 'https://youtube.com/*', 'https://*.googlevideo.com/*', 'http://127.0.0.1:*/p/*'].map((urlPattern) => ({ urlPattern })),
  });
  return seen;
}
