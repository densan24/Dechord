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

const quietly = (command) => {
  try {
    return shell(command);
  } catch (error) {
    return String(error);
  }
};

/** What Android says about each time the app's process ended, newest first, and its last crashes. */
function endings() {
  const exits = quietly(`dumpsys activity exit-info ${APP}`)
    .split('\n')
    .filter((line) => /timestamp=|reason=|description=/.test(line))
    .map((line) => line.trim());
  const why = quietly('logcat -d -v time').split('\n').filter((line) => /(Killing|Process) \d*:?.*in\.dechord\.app|in\.dechord\.app.*(has died|crash)|webview.*(changed|updated|replaced)|Force stopping/i.test(line));
  // The screen's own life: a page is gone without the process ending when Android builds its activity anew.
  const events = quietly('logcat -b events -d -v time').split('\n').filter((line) => /in\.dechord\.app|configuration_changed/.test(line) && !/binder|notification|sysui/i.test(line));
  return [...events.slice(-24), ...exits.slice(0, 12), ...why.slice(-6), quietly('logcat -b crash -d -t 60')].join('\n').slice(0, 3700);
}
/** Every change of configuration Android has announced, as its bits (ActivityInfo.CONFIG_*). */
const changes = () => [...shell('logcat -b events -d -s configuration_changed').matchAll(/configuration_changed\s*(?:\(\s*\d+\))?:\s*\[?(-?\d+)/g)].map((m) => Number(m[1]) >>> 0);
const ASSETS_PATHS = 0x80000000;
// Ahead of page.mjs's own, which ends the script.
process.prependListener('uncaughtException', () => note('How the app ended', endings(), 'error'));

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

/**
 * Where the media card's buttons are, wherever the system shows it. Read while
 * paused: the system never calls a screen with a running clock settled, and
 * describes none that isn't.
 */
async function card() {
  let last = null;
  let nodes = [];
  for (let i = 0; i < 12; i++) {
    nodes = screen().filter((n) => n.app === 'com.android.systemui' && n.right > n.left && n.bottom > n.top);
    const button = (id, word) => nodes.find((n) => n.id.endsWith(`/${id}`)) ?? nodes.find((n) => n.label.toLowerCase().startsWith(word));
    const found = { toggle: button('actionPlayPause', 'play'), next: button('actionNext', 'next'), previous: button('actionPrev', 'previous') };
    const places = Object.values(found).every(Boolean) && Object.values(found).map((n) => [n.left, n.top]).join();
    // Twice in the same place: the panel has stopped moving.
    if (places && places === last) return found;
    last = places;
    await sleep(700);
  }
  throw new Error(`no media card with its buttons; the screen has ${nodes.map((n) => n.label || n.text).filter(Boolean).join(' | ').slice(0, 400)}`);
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
shell('logcat -b events -c');
shell(`am start -W -n ${APP}/.MainActivity`);
await connect({ real: true });
const about = {
  android: shell('getprop ro.build.version.release'),
  size: shell('wm size').split(' ').at(-1),
  density: shell('wm density').split(' ').at(-1),
  webview: await page.run(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]),
  // What the page is told of the screen; the app doesn't go by it (data-touch).
  pointer: await page.run(() => ['pointer: coarse', 'pointer: fine', 'any-pointer: coarse', 'any-pointer: fine', 'hover: hover'].filter((q) => matchMedia(`(${q})`).matches).join(', ')),
};
note('Device', JSON.stringify(about));

// Once, on Android 14, the app was gone seconds after its first start. A repeat
// is a failure with Android's reason beside it; the rest is still worth running.
await check('stays open after its first start', async () => {
  for (let i = 0; i < 20 && !page.gone; i++) await sleep(500);
  if (!page.gone) return `changes since its start: ${changes().map((bits) => `0x${bits.toString(16)}`).join(' ') || 'none'}`;
  const reason = page.gone;
  note('How the first start ended', endings(), 'error');
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect({ real: true });
  throw new Error(reason);
});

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
  await page.until(() => window.dechordNative === true, [], 30_000, 'dechordNative');
  const ask = () =>
    page.run(async () => {
      const response = await fetch('https://www.youtube.com/sw.js_data');
      return [response.status, (await response.text()).slice(0, 4)];
    });
  // The page only learns that a request failed. The proxy itself says why, and a
  // phone just started may not be on the network yet: only that is waited for.
  const why = async () => {
    const { port } = new URL(await page.run(async () => (await Capacitor.Plugins.DechordProxy.base()).base));
    expect(Number(port) > 0, 'the proxy is not running');
    adb('forward', 'tcp:9444', `tcp:${port}`);
    const answer = await fetch(`http://localhost:9444/p/${Buffer.from('https://www.youtube.com/sw.js_data').toString('base64url')}`);
    return `${answer.status} ${(await answer.text()).slice(0, 200)}`;
  };
  const since = Date.now();
  const failures = [];
  let answer = null;
  while (!answer) {
    answer = await ask().catch(() => null);
    if (answer) break;
    const reason = await why();
    failures.push(`${((Date.now() - since) / 1000).toFixed(1)}s ${reason}`);
    expect(/^200 |UnknownHost|ConnectException|SocketTimeout|NoRouteToHost/.test(reason), `the proxy answers ${reason}`);
    expect(Date.now() - since < 60_000, `not reached in a minute: ${failures.join('; ')}`);
    await sleep(2000);
  }
  const [status, start] = answer;
  expect(status === 200 && start === ")]}'", `YouTube answered ${status} ${start}`);
  return failures.length ? `after ${failures.length} failed: ${failures.join('; ')}` : '';
});
await connect();
await page.open('/library/songs');
await check('a song whose stream is cut after a minute plays past it', async () => {
  await play(SONGS[0][1]);
  const heard = await listen(page, 75);
  playing = heard.reached > 5;
  note(`Log of ${SONGS[0][0]}`, logOf(page, SONGS[0][0]).slice(0, 40).join('\n'), heard.why ? 'warning' : 'notice');
  expect(!heard.why, `${heard.why} at ${heard.reached.toFixed(0)}s`);
  return `started in ${heard.started}ms, ${heard.silence}ms of silence`;
});

const at = async () => (await page.playhead())?.t ?? 0;
const isPlaying = async () => {
  await eventually(paused, (p) => p === false, 'the song should be playing');
  await eventually(() => session().state, (s) => s === PLAYING, 'Android should show it playing');
};
const isPaused = async () => {
  await eventually(paused, (p) => p === true, 'the song should be paused');
  await eventually(() => session().state, (s) => s === PAUSED, 'Android should show it paused');
};

/** The presses that have reached the page, so a lost one can be told from an ignored one. */
const heardKeys = () => page.run(() => {
  if (!window.__keys) {
    window.__keys = [];
    window.Capacitor.addListener('DechordMedia', 'mediaAction', (event) => window.__keys.push(event.action));
  }
  return window.__keys;
});

const clock = () => shell("date '+%m-%d %H:%M:%S.000'");
/**
 * Whether a press since then got as far as the app, by the app's own log. A locked
 * phone throws away a touch it takes for an accident, and its record of those goes in a note.
 */
function reachedTheApp(since, what) {
  const log = quietly(`logcat -v time -t '${since}'`).split('\n');
  const received = log.some((line) => line.includes('Notifying listeners for event mediaAction'));
  note(`A press the page never heard  ${what}`, [
    received ? 'the app received it' : 'Android never gave it to the app',
    ...quietly('dumpsys power').split('\n').filter((line) => /mWakefulness=|mHoldingDisplay/.test(line)),
    ...log.filter((line) => /falsing|mediaAction|MediaSession|Keyguard|in\.dechord\.app/i.test(line)).slice(-12),
    quietly('dumpsys activity service com.android.systemui/.SystemUIService FalsingManager').slice(-2200),
  ].join('\n'), 'warning');
  return received;
}

async function pressAll(where, show) {
  let buttons = null;
  await heardKeys();
  /** Presses a button where it is now, which can only be read while paused; else where it last was. */
  const press = async (which, wanted) => {
    const from = (await heardKeys()).length;
    let moved = '';
    if (await paused()) {
      const now = await card();
      if (buttons && now[which].top !== buttons[which].top) moved = `, moved from ${buttons[which].top} to ${now[which].top}`;
      buttons = now;
    }
    const { left, top, right, bottom } = buttons[which];
    for (let again = false; ; again = true) {
      const since = clock();
      tap(buttons[which]);
      try {
        await eventually(heardKeys, (keys) => keys.length > from, `the ${wanted} press should have reached the page`);
        break;
      } catch {
        const received = reachedTheApp(since, `${where} ${wanted}`);
        // Android's own doing on a locked phone, where the owner presses again. Anywhere else, or twice, it is a fault.
        if (received || again || where !== 'Lock screen') {
          throw new Error(`the ${wanted} press ${received ? 'reached the app but not its page' : 'never reached the app'} (button at ${left},${top} to ${right},${bottom}${moved})`);
        }
        moved += ', at the second press: Android kept the first from the app';
      }
    }
    const heard = (await heardKeys()).slice(from);
    expect(heard.join() === wanted, `the app heard ${heard}, not ${wanted}`);
    return moved;
  };
  await check(`${where}: the song's card is there, with its buttons`, async () => {
    shell('input keyevent KEYCODE_MEDIA_PAUSE');
    await isPaused();
    await show();
    buttons = await card();
    shot(where.toLowerCase().replaceAll(' ', '-'));
  });
  if (!buttons) return;
  await check(`${where}: play`, async () => {
    const moved = await press('toggle', 'play');
    await isPlaying();
    return moved;
  });
  await sleep(1500);
  await check(`${where}: pause`, async () => {
    const moved = await press('toggle', 'pause');
    await isPaused();
    return moved;
  });
  await sleep(1500);
  await check(`${where}: next`, async () => {
    const was = await title();
    const moved = await press('next', 'next');
    await eventually(title, (t) => t !== was, 'another song should be on');
    await isPlaying();
    return (await title()).replace('Open player: ', '') + moved;
  });
  await check(`${where}: previous starts the song over, and pressed again goes one back`, async () => {
    const was = await title();
    await eventually(at, (t) => t > 11, 'the song should have been on for the 10 seconds that takes', 25_000);
    shell('input keyevent KEYCODE_MEDIA_PAUSE');
    await isPaused();
    await press('previous', 'previous');
    await eventually(at, (t) => t < 1, 'the song should start over');
    expect((await title()) === was, `it went to ${await title()}`);
    await press('previous', 'previous');
    await eventually(title, (t) => t !== was, 'the song before it should be on');
    await isPlaying();
  });
  return buttons;
}

if (playing) {
  await check('Android’s media session has the song', async () => {
    const now = session();
    expect(now.state === PLAYING && now.title?.includes(SONGS[0][1]), JSON.stringify(now));
  });
  shell('settings put system screen_off_timeout 1800000');
  // The shade as one pull brings it down. Pulled out to full size on this screen,
  // its footer lies over the card's lower half and takes the presses meant for it.
  const pullDown = async () => {
    shell('cmd statusbar expand-notifications');
    await sleep(3000);
  };
  await pressAll('Quick Settings', pullDown);
  shell('cmd statusbar collapse');

  await check('goes on playing behind another app, six songs out of six', async () => {
    const heard = [];
    // The last is the first of the two, which the presses below go on from.
    for (const song of [2, 1, 2, 1, 2, 1]) {
      shell(`am start -W -n ${APP}/.MainActivity`);
      await sleep(1500);
      await play(SONGS[song][1]);
      shell('input keyevent KEYCODE_HOME');
      heard.push(await listen(page, 20));
    }
    const facts = heard.map((h) => `${h.why ?? 'on'} at ${h.reached.toFixed(0)}s, ${h.silence}ms of silence`).join('; ');
    expect(heard.every((h) => !h.why), facts);
    return facts;
  });
  await pressAll('Quick Settings over another app', pullDown);
  shell('cmd statusbar collapse');

  shell('locksettings set-disabled false');
  await play(SONGS[2][1]);
  await sleep(2000);
  shell('input keyevent KEYCODE_SLEEP');
  await check('screen off: a stream cut after a minute plays on', async () => {
    const refusedBefore = youtube.refused;
    const heard = await listen(page, 90);
    note(`Log of ${SONGS[2][0]}, screen off`, logOf(page, SONGS[2][0]).slice(0, 40).join('\n'), heard.why ? 'warning' : 'notice');
    expect(!heard.why, `${heard.why} at ${heard.reached.toFixed(0)}s`);
    return `${heard.silence}ms of silence, ${youtube.refused - refusedBefore} ranges refused on the way`;
  });
  await check('screen off: the next song starts by itself', async () => {
    const was = await title();
    const ended = await eventually(title, (t) => t !== was, 'the next song should be on', 130_000).then(() => Date.now());
    await eventually(at, (t) => t > 3 && t < 60, 'the next song should be playing', 20_000);
    return `${(await title()).replace('Open player: ', '')}, 3s in after ${((Date.now() - ended) / 1000).toFixed(1)}s`;
  });
  await check('screen off: that one is cut without warning, and picks up where it was', async () => {
    const refusedBefore = youtube.refused;
    const heard = await listen(page, 80);
    const id = SONGS[3][0];
    note(`Log of ${id}  screen off`, logOf(page, id).slice(0, 40).join('\n'), heard.why ? 'warning' : 'notice');
    expect(!heard.why, `${heard.why} at ${heard.reached.toFixed(0)}s`);
    expect(youtube.refused > refusedBefore, 'it was never cut, so this shows nothing');
    return `${heard.silence}ms of silence`;
  });
  await check('screen off: a headset’s button pauses, and plays after a minute and a half', async () => {
    shell('input keyevent KEYCODE_MEDIA_PAUSE');
    await isPaused();
    await sleep(90_000);
    shell('input keyevent KEYCODE_MEDIA_PLAY');
    await isPlaying();
  });
  await check('screen off: six quick presses of next, and six of previous, all count', async () => {
    const place = async () => {
      const now = await title();
      return SONGS.findIndex(([, name]) => now?.includes(`: ${name} by`));
    };
    for (const [key, step] of [['next', 1], ['previous', -1]]) {
      const start = await place();
      for (let i = 0; i < 6; i++) {
        shell(`cmd media_session dispatch ${key}`);
        await sleep(900);
      }
      await eventually(place, (n) => n === start + 6 * step, `it should be on song ${start + 6 * step}`);
      await isPlaying();
    }
  });
  const buttons = await pressAll('Lock screen', async () => {
    shell('input keyevent KEYCODE_WAKEUP');
    await sleep(2500);
  });
  if (buttons) {
    await check('Lock screen: of twenty presses of play and pause, the app loses none', async () => {
      const lost = [];
      for (let i = 1; i <= 20; i++) {
        const from = (await heardKeys()).length;
        const since = clock();
        tap(buttons.toggle);
        await sleep(1800);
        const heard = (await heardKeys()).length - from;
        expect(heard <= 1, `press ${i} counted ${heard} times`);
        if (heard) continue;
        expect(!reachedTheApp(since, `Lock screen, press ${i} of 20`), `press ${i} reached the app but not its page`);
        lost.push(i);
      }
      expect(lost.length <= 5, `Android kept ${lost.length} from the app: ${lost.join()}`);
      return lost.length ? `Android kept ${lost.length} from the app: ${lost.join()}` : 'Android let all of them through';
    });
  }
  note('The stand-in', `${youtube.refused} ranges refused\n${youtube.players.join('\n')}\n${[...youtube.errors].join('\n')}`);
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

// ---- The library and the account -----------------------------------------------------------

/** Taps the page's element whose text is [text] with a finger, the last one if there are several. */
async function touch(text) {
  const web = screen().find((n) => n.kind === 'android.webkit.WebView');
  const at = await page.run((wanted) => {
    const found = [...document.querySelectorAll('button, a, [role=menuitem], span')].filter((e) => e.textContent.trim() === wanted && e.getClientRects().length).at(-1);
    if (!found) return null;
    found.scrollIntoView({ block: 'center' });
    const b = found.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, scale: devicePixelRatio };
  }, text);
  expect(at, `nothing on the page says "${text}"`);
  shell(`input tap ${Math.round(web.left + at.x * at.scale)} ${Math.round(web.top + at.y * at.scale)}`);
  await sleep(700);
}
const pageSays = () => page.run(() => document.querySelector('#scrollable-page')?.innerText ?? document.body.innerText);

await check('one touch plays a song, and its menu is there without hovering', async () => {
  await page.open('/library/songs');
  await sleep(1500);
  await touch(SONGS[2][1]);
  await eventually(title, (now) => now?.includes(SONGS[2][1]), `${SONGS[2][1]} should be the song`);
  const shown = await page.run(() => {
    const menu = document.querySelector('#scrollable-page [aria-haspopup=menu][aria-label*="Billie Jean"]');
    return menu ? getComputedStyle(menu).display : null;
  });
  expect(shown && shown !== 'none', `the menu button is ${shown}`);
});

// Every page the old sidebar led to, by finger alone from the tabs.
await check('every destination is reached by touch', async () => {
  const at = () => page.run(() => location.pathname);
  const press = async (selector) => {
    const web = screen().find((n) => n.kind === 'android.webkit.WebView');
    const spot = await page.run((s) => {
      const b = document.querySelector(s).getBoundingClientRect();
      return { x: (b.left + b.width / 2) * devicePixelRatio, y: (b.top + b.height / 2) * devicePixelRatio };
    }, selector);
    shell(`input tap ${Math.round(web.left + spot.x)} ${Math.round(web.top + spot.y)}`);
  };
  const reached = [];
  const arrive = async (path) => {
    await eventually(at, (now) => now === path, `${path} should open`);
    reached.push(path);
  };
  for (const [tab, path] of [['home', '/home'], ['new', '/new'], ['search', '/search']]) {
    await press(`[data-tab=${tab}]`);
    await arrive(path);
  }
  for (const [name, path] of [
    ['Recently Played', '/library/recent'],
    ['Artists', '/library/artists'],
    ['Saved', '/library/albums'],
    ['Liked Songs', '/library/songs'],
    ['Made for You', '/library/made-for-you'],
    ['Downloads', '/downloads'],
    ['Playlists', '/library/playlists'],
  ]) {
    await press('[data-tab=library]');
    await eventually(at, (now) => now === '/library', 'the Library tab should open');
    await sleep(700);
    await touch(name);
    await arrive(path);
  }
  await press('header a[href="/settings"]');
  await arrive('/settings');
  await sleep(700);
  await touch('Account & Integrations');
  await arrive('/settings/account');
  return reached.join(' ');
});

await check('a playlist made on the phone opens, and is there after a restart', async () => {
  await page.open('/library/playlists');
  await sleep(1000);
  await touch('New Playlist');
  shell('input text Ulendo');
  await sleep(500);
  shell('input keyevent KEYCODE_ENTER');
  await eventually(() => page.run(() => JSON.parse(localStorage.getItem('dechord:library')).playlists.map((p) => p.title)), (all) => all.includes('Ulendo'), 'the playlist should be kept');
  shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  shell(`am force-stop ${APP}`);
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect();
  await page.open('/library/playlists');
  await sleep(1500);
  await touch('Ulendo');
  await eventually(() => page.run(() => location.pathname), (at) => at.startsWith('/playlist/'), 'it should open');
  await eventually(pageSays, (text) => text.includes('Ulendo') && text.includes('No songs yet'), 'its page should be shown');
  shot('own-playlist');
});

// No Google account lives on an emulator, and this build's key is unknown to
// Google, so a sign-in can't succeed here. What can be seen is that the phone's
// side answers, Google is really asked, and nobody is said to be signed in.
await check('the YouTube account: signed out, and the sign-in button reaches Google', async () => {
  await page.open('/settings/account');
  await eventually(pageSays, (text) => text.includes('Not signed in') && text.includes('Continue with Google'), 'it should offer the sign-in');
  const identity = await page.run(() => window.Capacitor.nativePromise('GoogleAccount', 'identity', {}));
  expect(identity.packageName === APP && /^([0-9A-F]{2}:){19}[0-9A-F]{2}$/.test(identity.sha1), `the app calls itself ${JSON.stringify(identity)}`);
  const refused = await page.run(() => window.Capacitor.nativePromise('GoogleAccount', 'get', { url: 'https://example.com/' }).then(() => 'answered', (error) => error.message));
  expect(refused.startsWith('Not a YouTube'), `another address was ${refused}`);

  await touch('Continue with Google');
  const front = () => /ResumedActivity.*? (\S+\/\S+)/i.exec(shell('dumpsys activity activities'))?.[1] ?? '';
  const outcome = await eventually(
    async () => (front().startsWith('com.google.android.gms') ? `Google's screen (${front()})` : await page.run(() => document.querySelector('[role=alert]')?.textContent ?? null)),
    Boolean,
    'Google or a reason should show',
    30_000,
  );
  await sleep(1500);
  shot('google');
  for (let i = 0; i < 4 && !front().startsWith(APP); i++) {
    shell('input keyevent KEYCODE_BACK');
    await sleep(1500);
  }
  expect(front().startsWith(APP), `going back should return to Dechord, but ${front()} is in front`);
  await eventually(pageSays, (text) => text.includes('Not signed in') && text.includes('Continue with Google'), 'it should still say nobody is signed in', 15_000);
  return outcome;
});

// Any of these built the activity, and so the page, anew: the song ended.
await check('a song plays on while the phone’s look changes', async () => {
  const palette = (color) => `settings put secure theme_customization_overlay_packages '{"android.theme.customization.color_source":"preset","android.theme.customization.system_palette":"${color}","android.theme.customization.theme_style":"TONAL_SPOT"}'`;
  const navigation = (mode) => `cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.${mode}`;
  const steps = [
    ['navigation mode', navigation('threebutton'), navigation('gestural')],
    ['wallpaper colours', palette('B32800'), palette('3355CC')],
    ['font size', 'settings put system font_scale 1.3', 'settings put system font_scale 1.0'],
    ['display size', 'wm density 440', 'wm density 480'],
    ['dark mode', 'cmd uimode night yes', 'cmd uimode night no'],
  ];
  await connect();
  await page.open('/library/songs');
  await play(SONGS[3][1]);
  await isPlaying();
  await page.run(() => (window.__same = true));
  const seen = [];
  for (const [name, ...ways] of steps) {
    for (const way of ways) {
      shell('logcat -b events -c');
      const from = await at();
      shell(way);
      await sleep(3500);
      if (page.gone) note(`How the page ended: ${name}`, endings(), 'error');
      expect(!page.gone, `${name}: ${page.gone}`);
      expect(await page.run(() => window.__same === true), `${name}: the page was loaded anew`);
      const now = await at();
      expect((await paused()) === false && now > from + 1, `${name}: the song went from ${from.toFixed(1)}s to ${now.toFixed(1)}s`);
      if (way === ways[0]) {
        const bits = changes();
        // Otherwise this proves nothing about what a wallpaper does.
        if (name === 'navigation mode') expect(bits.some((b) => b & ASSETS_PATHS), `the navigation mode should have changed the phone's resources, not ${bits.join()}`);
        seen.push(`${name} ${bits.map((b) => `0x${b.toString(16)}`).join('+') || 'not announced'}`);
        if (name === 'font size') seen.push(`(text at ${await page.run(() => getComputedStyle(document.querySelector('#scrollable-page h1')).fontSize)})`);
      }
    }
  }
  return seen.join(', ');
});

// Pages whose first call to the phone got no answer (askForProxy in app/src/shell/native.ts).
const lost = page.lines.filter((l) => l.text.includes('did not answer')).map((l) => `${(l.at / 1000).toFixed(1)} ${l.text}`);
note('Answers lost on the way to a page', lost.join('\n') || 'none');

// As on the day it is installed: nothing stored, nothing warmed up.
await check('starts afresh six times out of six', async () => {
  const took = [];
  for (let i = 0; i < 6; i++) {
    shell(`pm clear ${APP}`);
    const since = Date.now();
    shell(`am start -W -n ${APP}/.MainActivity`);
    try {
      await connect({ real: true });
      await page.until(() => window.dechordNative === true && !!document.querySelector('#scrollable-page h1, #scrollable-page input'), [], 30_000, 'the first page');
      took.push(`${((Date.now() - since) / 1000).toFixed(1)}s`);
      await sleep(4000);
      expect(!page.gone, page.gone);
    } catch (error) {
      note(`How start ${i + 1} ended`, endings(), 'error');
      throw new Error(`start ${i + 1}: ${error.message}`);
    }
  }
  return took.join(' ');
});

const failed = results.filter((r) => r.startsWith('FAIL')).length;
note(`Android ${about.android}: ${results.length - failed} of ${results.length} checks passed`, results.join('\n'), failed ? 'error' : 'notice');
page.close();
process.exit(failed ? 1 : 0);
