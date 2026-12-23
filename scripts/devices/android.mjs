/**
 * Installs the APK on the attached Android device or emulator and uses it as
 * its owner would: plays a song, then presses the media card's buttons in Quick
 * Settings and on the lock screen, and measures the phone's navigation against
 * the system's own bar in both of its forms. The songs come from the stand-in
 * for YouTube (youtube.mjs), so this runs where YouTube refuses to serve.
 *
 *   node scripts/devices/android.mjs app-debug.apk [folder for screenshots]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { attach, listen, logOf, note, sleep } from './page.mjs';
import { standIn } from './youtube.mjs';

const [apk, shots = 'device-shots'] = process.argv.slice(2);
const APP = 'in.dechord.app';
const PORT = 9333;
mkdirSync(shots, { recursive: true });

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
const shell = (command) => adb('shell', command).trim();
const shot = (name) => writeFileSync(`${shots}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));

const results = [];
async function check(name, run) {
  try {
    const detail = await run();
    results.push(`ok    ${name}${detail ? `: ${detail}` : ''}`);
  } catch (error) {
    results.push(`FAIL  ${name}: ${error.message.split('\n')[0]}`);
  }
  console.log(results.at(-1));
}
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};
async function eventually(read, wanted, what, ms = 8000) {
  const end = Date.now() + ms;
  let value;
  for (;;) {
    value = await read();
    if (wanted(value)) return value;
    if (Date.now() > end) throw new Error(`${what}, but it is ${JSON.stringify(value)}`);
    await sleep(250);
  }
}

// ---- The system's own screens --------------------------------------------------------

/** What is on the screen now, the system's parts included. */
function screen() {
  let xml = '';
  for (let i = 0; i < 4 && !xml.includes('<node'); i++) {
    try {
      xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
    } catch {
      // "could not get idle state": something on it is moving. Ask again.
    }
  }
  return [...xml.matchAll(/<node ([^>]*?)\/?>/g)].map(([, attributes]) => {
    const node = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    const [left, top, right, bottom] = (node.bounds?.match(/-?\d+/g) ?? []).map(Number);
    return { id: node['resource-id'] ?? '', label: node['content-desc'] ?? '', text: node.text ?? '', kind: node.class ?? '', app: node.package ?? '', left, top, right, bottom };
  });
}
const tap = ({ left, top, right, bottom }) => shell(`input tap ${(left + right) >> 1} ${(top + bottom) >> 1}`);

/** A button of the media card, wherever the system shows it. */
function cardButton(which) {
  const id = { play: 'actionPlayPause', pause: 'actionPlayPause', next: 'actionNext', previous: 'actionPrev' }[which];
  const nodes = screen().filter((n) => n.app === 'com.android.systemui' && n.right > n.left);
  const found = nodes.find((n) => n.id.endsWith(`/${id}`) && (which === 'next' || which === 'previous' || n.label.toLowerCase() === which))
    ?? nodes.find((n) => n.label.toLowerCase() === which);
  if (!found) throw new Error(`the media card has no ${which} button; it shows ${nodes.map((n) => n.label || n.text).filter(Boolean).join(' | ').slice(0, 400)}`);
  return found;
}
/** What Android believes the app is doing. */
function session() {
  const dump = shell('dumpsys media_session');
  const own = dump.split(/\n(?=\s{4}\S)/).find((part) => part.includes(`package=${APP}`)) ?? '';
  return {
    state: /state=PlaybackState \{state=(?:(\w+)\()?(\d)/.exec(own)?.slice(1).filter(Boolean).at(-1) ?? null,
    title: /metadata:.*?description=([^,\n]*)/s.exec(own)?.[1] ?? null,
    active: /active=(\w+)/.exec(own)?.[1] ?? null,
  };
}
const PLAYING = '3';
const PAUSED = '2';

// ---- The app ---------------------------------------------------------------------------

let page = null;
let youtube = null;
async function connect({ real = false } = {}) {
  page?.close();
  const pid = await eventually(() => shell(`pidof ${APP} || true`), Boolean, 'the app should be running', 20_000);
  adb('forward', '--remove-all');
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  page = await attach({ port: PORT });
  if (!real) youtube = await standIn(page);
}

adb('install', '-r', '-g', apk);
shell(`am start -W -n ${APP}/.MainActivity`);
await connect({ real: true });
const about = {
  android: shell('getprop ro.build.version.release'),
  size: shell('wm size').split(' ').at(-1),
  density: shell('wm density').split(' ').at(-1),
  webview: await page.run(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]),
};
note('Device', JSON.stringify(about));

// Liked songs to play from, so there is a queue to skip through.
const SONGS = [
  ['J7p4bzqLvCw', 'Blinding Lights', 'The Weeknd'],
  ['7CTJcHjkq0E', 'Billie Jean', 'Michael Jackson'],
  ['BSTsnWoslP4', 'Bohemian Rhapsody', 'Queen'],
  ['HaEYUJ2aRHs', 'Dynamite', 'BTS'],
  ...Array.from({ length: 20 }, (_, i) => [`filler${String(i).padStart(5, '0')}`, `Filler ${i}`, 'Nobody']),
];
await page.run((songs) => {
  const likes = songs.map(([videoId, title, artist]) => ({
    videoId, title, artists: [{ name: artist, id: null }], album: null, thumbnail: null, durationSec: 200, explicit: false, index: null, plays: null,
  }));
  localStorage.setItem('dechord:library', JSON.stringify({ likes, history: [], playlists: [], saved: [], disliked: [] }));
}, SONGS);

const title = () => page.run(() => document.querySelector('[data-mini-player] button')?.getAttribute('aria-label') ?? null);
const paused = async () => (await page.playhead())?.paused ?? null;

const play = (name) => page.run((song) => document.querySelector(`button[aria-label="Play ${song}"]`).click(), name);

let playing = false;
await check('the app starts as the Android app, and its proxy reaches YouTube', async () => {
  expect(await page.run(() => window.dechordNative === true), 'dechordNative is not set');
  const [status, start] = await page.run(async () => {
    const response = await fetch('https://www.youtube.com/sw.js_data');
    return [response.status, (await response.text()).slice(0, 4)];
  });
  expect(status === 200 && start === ")]}'", `YouTube answered ${status} ${start}`);
});
await connect();
await page.open('/library/songs');
await check('a song whose stream is cut after a minute plays past it', async () => {
  await play(SONGS[0][1]);
  const heard = await listen(page, 75);
  playing = heard.reached > 5;
  note(`Log of ${SONGS[0][0]}`, logOf(page, SONGS[0][0]).slice(0, 40).join('\n'), heard.why ? 'warning' : 'notice');
  note('The stand-in', `${youtube.players.join('\n')}\n${[...youtube.errors].join('\n')}`);
  expect(!heard.why, `${heard.why} at ${heard.reached.toFixed(0)}s`);
  return `started in ${heard.started}ms, ${heard.silence}ms of silence`;
});

async function pressAll(where, show) {
  const now = await title();
  const playingBefore = SONGS.find(([, name]) => now?.includes(name))?.[1];
  for (const [which, done] of [
    ['pause', async () => eventually(paused, (p) => p === true, 'the song should be paused')],
    ['play', async () => eventually(paused, (p) => p === false, 'the song should be playing')],
    ['next', async () => {
      const at = Math.max(0, SONGS.findIndex(([, name]) => name === playingBefore));
      await eventually(title, (t) => t?.includes(SONGS[at + 1][1]), `${SONGS[at + 1][1]} should be on`);
    }],
    // A song that has been on a few seconds starts over; one that just began gives way to the one before it.
    ['previous', async (before) => {
      const was = await title();
      await eventually(async () => ({ title: await title(), t: (await page.playhead())?.t }), (now) => now.title !== was || now.t < before, 'the song should start over or give way to the one before it');
    }],
  ]) {
    await check(`${where}: ${which}`, async () => {
      if (which === 'previous') await eventually(async () => (await page.playhead())?.t ?? 0, (t) => t > 6, 'the song should have been on a while', 30_000);
      await show();
      const button = cardButton(which);
      const before = (await page.playhead())?.t ?? 0;
      tap(button);
      await done(before);
      if (which === 'pause' || which === 'play') {
        await eventually(() => session().state, (s) => s === (which === 'play' ? PLAYING : PAUSED), `Android should show it ${which === 'play' ? 'playing' : 'paused'}`);
      }
    });
    await sleep(1500);
  }
}

if (playing) {
  await check('Android’s media session has the song', async () => {
    const now = session();
    expect(now.state === PLAYING && now.title?.includes(SONGS[0][1]), JSON.stringify(now));
  });
  await pressAll('Quick Settings', async () => {
    shell('cmd statusbar expand-settings');
    await sleep(2500);
    shot('quick-settings');
  });
  shell('cmd statusbar collapse');

  await check('goes on playing behind another app, and its buttons work there', async () => {
    shell('input keyevent KEYCODE_HOME');
    await sleep(1500);
    const before = (await page.playhead()).t;
    await sleep(5000);
    expect((await page.playhead()).t > before + 3, 'it stopped');
    shell('cmd statusbar expand-settings');
    await sleep(2500);
    tap(cardButton('pause'));
    await eventually(paused, (p) => p === true, 'the song should be paused');
    tap(cardButton('play'));
    await eventually(paused, (p) => p === false, 'the song should be playing');
    shell('cmd statusbar collapse');
  });

  shell('locksettings set-disabled false');
  shell('input keyevent KEYCODE_SLEEP');
  await sleep(3000);
  await check('goes on playing with the screen off', async () => {
    const before = (await page.playhead()).t;
    await sleep(8000);
    expect((await page.playhead()).t > before + 6, 'it stopped');
  });
  await check('a headset’s button pauses and plays with the screen off', async () => {
    shell('input keyevent KEYCODE_MEDIA_PAUSE');
    await eventually(paused, (p) => p === true, 'the song should be paused');
    await sleep(90_000);
    shell('input keyevent KEYCODE_MEDIA_PLAY');
    await eventually(paused, (p) => p === false, 'the song should be playing after a pause of 90 seconds');
  });
  await pressAll('Lock screen', async () => {
    shell('input keyevent KEYCODE_WAKEUP');
    await sleep(2000);
    shot('lock-screen');
  });
  shell('input keyevent KEYCODE_WAKEUP');
  shell('wm dismiss-keyguard');
  await sleep(1500);
}

// ---- The phone's navigation --------------------------------------------------------------

shell(`am start -W -n ${APP}/.MainActivity`);
await sleep(1500);

/** The page's parts in screen pixels, and the system bar's top edge. */
async function measure() {
  const web = screen().find((n) => n.kind === 'android.webkit.WebView');
  expect(web, 'no WebView on the screen');
  const parts = await page.run(() => {
    const box = (e) => (e ? (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(e.getBoundingClientRect()) : null);
    const hit = (e) => {
      const b = e.getBoundingClientRect();
      const at = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
      return !!at && e.contains(at);
    };
    const gear = document.querySelector('header a[href="/settings"]');
    const tabs = [...document.querySelectorAll('[data-tab]')];
    return {
      width: innerWidth, height: innerHeight, scale: devicePixelRatio,
      gear: box(gear), gearHit: hit(gear),
      player: box(document.querySelector('[data-mini-player]')),
      nav: box(document.querySelector('[data-phone-dock] nav')),
      tabs: tabs.map((t) => [t.dataset.tab, hit(t)]),
    };
  });
  const [, height] = about.size.split('x').map(Number);
  const bars = shell('dumpsys window displays');
  const frames = [...bars.matchAll(/type=navigationBars,? frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/g)].map((m) => m.slice(1).map(Number)).filter(([, top, , bottom]) => bottom > top);
  const status = [...bars.matchAll(/type=statusBars,? frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/g)].map((m) => Number(m[4]));
  return { web, parts, barTop: Math.min(height, ...frames.map(([, top]) => top)), statusBottom: Math.max(0, ...status) };
}

for (const mode of ['threebutton', 'gestural']) {
  shell(`cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.${mode}`);
  await sleep(4000);
  await connect();
  await page.open('/library/songs');
  await play(SONGS[0][1]);
  await page.until(() => !!document.querySelector('[data-mini-player]'), [], 15_000, 'the small player').catch((error) => console.log(error.message));
  await check(`${mode}: Settings and the tabs are clear of the system's bars`, async () => {
    const { web, parts, barTop, statusBottom } = await measure();
    shot(`navigation-${mode}`);
    const navBottom = web.top + parts.nav.bottom * parts.scale;
    const gearTop = web.top + parts.gear.top * parts.scale;
    const facts = `page ${parts.width}x${parts.height}, tabs end at ${Math.round(navBottom)}, bar starts at ${barTop}; Settings starts at ${Math.round(gearTop)}, status bar ends at ${statusBottom}`;
    expect(navBottom <= barTop, facts);
    expect(gearTop >= statusBottom, facts);
    expect(parts.player && parts.player.bottom <= parts.nav.top, `the small player is not clear of the tabs: ${JSON.stringify(parts.player)} over ${JSON.stringify(parts.nav)}`);
    expect(parts.gearHit && parts.tabs.every(([, hit]) => hit), `something covers a button: ${JSON.stringify(parts.tabs)} settings ${parts.gearHit}`);
    return facts;
  });
  await check(`${mode}: a finger reaches Settings and every tab`, async () => {
    const press = async (selector) => {
      const { web, parts } = await measure();
      const b = await page.run((s) => (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector(s).getBoundingClientRect()), selector);
      tap(Object.fromEntries(Object.entries(b).map(([side, value]) => [side, Math.round(value * parts.scale + (side === 'left' || side === 'right' ? web.left : web.top))])));
    };
    for (const [selector, path] of [['header a[href="/settings"]', '/settings'], ['[data-tab=home]', '/home'], ['[data-tab=new]', '/new'], ['[data-tab=search]', '/search'], ['[data-tab=library]', '/library']]) {
      await press(selector);
      await eventually(() => page.run(() => location.pathname), (at) => at === path, `${path} should open`);
    }
  });
  await check(`${mode}: the bar folds on a scroll down and unfolds on a scroll up`, async () => {
    await page.open('/library/songs');
    await sleep(1000);
    const [width, height] = about.size.split('x').map(Number);
    const folded = () => page.run(() => !!document.querySelector('[data-phone-dock][data-folded]'));
    shell(`input swipe ${width >> 1} ${Math.round(height * 0.6)} ${width >> 1} ${Math.round(height * 0.25)} 400`);
    await eventually(folded, (f) => f === true, 'it should be folded');
    await sleep(700);
    shot(`folded-${mode}`);
    shell(`input swipe ${width >> 1} ${Math.round(height * 0.3)} ${width >> 1} ${Math.round(height * 0.6)} 400`);
    await eventually(folded, (f) => f === false, 'it should be unfolded');
  });
}
await check('the keyboard leaves the search field in view', async () => {
  await page.open('/search');
  const { web, parts } = await measure();
  const field = await page.run(() => (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector('main input').getBoundingClientRect()));
  tap(Object.fromEntries(Object.entries(field).map(([side, value]) => [side, Math.round(value * parts.scale + (side === 'left' || side === 'right' ? web.left : web.top))])));
  await sleep(2500);
  shot('keyboard');
  const height = await page.run(() => visualViewport.height);
  return `the page is ${Math.round(height)} of ${parts.height} high with the keyboard up`;
});

const failed = results.filter((r) => r.startsWith('FAIL')).length;
note(`Android ${about.android}: ${results.length - failed} of ${results.length} checks passed`, results.join('\n'), failed ? 'error' : 'notice');
page.close();
process.exit(failed ? 1 : 0);
