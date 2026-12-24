/**
 * Plays songs from YouTube in a running Dechord and checks each one gets
 * past the minute where they used to stop.
 *
 *   node scripts/devices/playback.mjs --port 9333 --songs 10 --seconds 80
 *
 * --stand-in plays them from a stand-in for YouTube instead (youtube.mjs), for
 * machines YouTube refuses. --report only says how it went.
 */
import { parseArgs } from 'node:util';
import { attach, listen, logOf, note, playId } from './page.mjs';
import { standIn } from './youtube.mjs';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '9333' },
    songs: { type: 'string', default: '10' },
    seconds: { type: 'string', default: '80' },
    'stand-in': { type: 'boolean', default: false },
    report: { type: 'boolean', default: false },
  },
});

// From the Debug page's list (app/src/pages/DebugPage.tsx), without the age-restricted ones.
const SONGS = [
  'J7p4bzqLvCw', 'ZEcqHA7dbwM', 'xUNqsfFUwhY', 'h4R4aSIAG0A', 'BSTsnWoslP4', '7CTJcHjkq0E', 'ZVgHPSyEIqk', '3YgtjHZyCIQ',
  'kIft-LUHHVA', 'NJAv_7lHUIU', 'FM2ykrYbzqg', 'HaEYUJ2aRHs', 'juRFjpB5Ppg', 'RHR0tKRxiyY', 'gI7hyn18Xn8',
];

const page = await attach({ port: values.port });
const youtube = values['stand-in'] ? await standIn(page) : null;
await page.open('/debug');
note('Page', await page.run(() => `${location.href}\n${navigator.userAgent}`));

const rows = [];
let failed = 0;
for (const id of SONGS.slice(0, Number(values.songs))) {
  const from = page.lines.at(-1)?.at ?? 0;
  await playId(page, id);
  const { started, reached, silence, why } = await listen(page, Number(values.seconds));
  rows.push(`${why ? 'FAIL' : 'ok  '} ${id} start ${started ?? '-'}ms, reached ${reached.toFixed(0)}s, silence ${silence}ms${why ? `, ${why}` : ''}`);
  console.log(rows.at(-1));
  if (why) {
    failed += 1;
    if (failed <= 3) note(`Log of ${id}`, logOf(page, id, from).slice(-40).join('\n'), 'warning');
  } else if (rows.length === 1) note(`Log of ${id}`, logOf(page, id, from).slice(0, 40).join('\n'));
}
if (youtube) note('The stand-in', `${youtube.visitors} visitors, ${youtube.served} ranges served, ${youtube.refused} refused\n${youtube.players.join('\n')}\n${[...youtube.errors].join('\n')}`);
note(`${rows.length - failed} of ${rows.length} songs played past ${values.seconds}s${youtube ? ' from the stand-in' : ' from YouTube'}`, rows.join('\n'), !failed ? 'notice' : values.report ? 'warning' : 'error');
page.close();
process.exit(failed && !values.report ? 1 : 0);
