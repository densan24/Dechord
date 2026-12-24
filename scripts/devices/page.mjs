/**
 * Drives a running Dechord (the installed Windows app, or the APK's WebView)
 * over the DevTools protocol, the way someone would: by its own pages and
 * buttons. No dependencies; Node 22 has WebSocket.
 */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every element that is ever played, since the player's isn't in the document. */
const HOOK = `(() => {
  if (window.__played) return;
  window.__played = new Set();
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__played.add(this); return play.apply(this, arguments); };
})()`;

export async function attach({ port, timeout = 60_000 }) {
  const until = Date.now() + timeout;
  let target = null;
  for (;;) {
    try {
      const list = await (await fetch(`http://localhost:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && !t.url.startsWith('devtools:') && t.webSocketDebuggerUrl);
    } catch {
      // Not listening yet.
    }
    if (target) break;
    if (Date.now() > until) throw new Error(`no page answered on port ${port}`);
    await sleep(500);
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('the DevTools socket would not open'));
  });
  let id = 0;
  const waiting = new Map();
  const listeners = new Map();
  const lines = [];
  const started = Date.now();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = waiting.get(message.id) ?? {};
      waiting.delete(message.id);
      if (message.error) reject?.(new Error(message.error.message));
      else resolve?.(message.result);
    } else if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (text.startsWith('Dechord')) lines.push({ at: Date.now() - started, text });
    } else if (message.method === 'Runtime.exceptionThrown') {
      const { exception, text } = message.params.exceptionDetails;
      lines.push({ at: Date.now() - started, text: `UNCAUGHT ${exception?.description ?? text}` });
    }
    listeners.get(message.method)?.(message.params);
  };
  // Gone (the app quit, or its page crashed): an answer that can't come must not be waited for.
  let gone = null;
  socket.onclose = () => {
    gone = new Error('the app closed its page');
    for (const { reject } of waiting.values()) reject(gone);
    waiting.clear();
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      const n = ++id;
      waiting.set(n, { resolve, reject });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
  /** Runs [fn] in the page with [args]. */
  const run = async (fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });

  const until_ = async (fn, args, ms, what) => {
    const end = Date.now() + ms;
    for (;;) {
      const value = await run(fn, ...args).catch(() => null);
      if (value) return value;
      if (gone) throw gone;
      if (Date.now() > end) throw new Error(`waited ${ms / 1000}s for ${what}`);
      await sleep(250);
    }
  };

  return {
    lines,
    run,
    send,
    on: (method, listener) => listeners.set(method, listener),
    until: until_,
    close: () => socket.close(),
    /** Why there is no page to talk to any more, or null. */
    get gone() {
      return gone?.message ?? null;
    },
    /** Loads one of the app's pages afresh. */
    async open(path) {
      const origin = await run(() => location.origin === 'null' ? `${location.protocol}//${location.host}` : location.origin);
      await send('Page.navigate', { url: `${origin}${path}` });
      await sleep(500);
      await until_(() => document.readyState === 'complete' && !!document.querySelector('#scrollable-page h1, #scrollable-page input'), [], 60_000, `${path} to load`);
    },
    /** What is sounding: position, whether it's paused, and which song the element is on. */
    playhead: () =>
      run(() => {
        const all = [...(window.__played ?? [])].filter((m) => !(m instanceof HTMLVideoElement && m.muted));
        const now = all.find((m) => !m.paused) ?? all.at(-1);
        return now ? { t: now.currentTime, paused: now.paused, ready: now.readyState, duration: now.duration, error: now.error?.message ?? null } : null;
      }),
  };
}

/** Plays [videoId] from the Debug page's own form, which needs no search. */
export const playId = (page, videoId) =>
  page.run((value) => {
    const input = document.querySelector('input[aria-label="Video id or YouTube link"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise((resolve) => setTimeout(() => (input.form.requestSubmit(), resolve(true)), 100));
  }, videoId);

/**
 * Listens to the song just started until it has played to [seconds]. Returns
 * how far it got, the silence on the way, and how long it took to start.
 */
export async function listen(page, seconds, { startWithin = 45 } = {}) {
  const asked = Date.now();
  let started = null;
  let last = null;
  let lastMove = Date.now();
  let silence = 0;
  let reached = 0;
  for (;;) {
    await sleep(250);
    const now = Date.now();
    const head = await page.playhead().catch(() => null);
    if (page.gone) return { started, reached, silence, why: page.gone };
    const t = head?.t ?? 0;
    if (started === null) {
      // The last song's position is still there until the new one loads.
      if (head && t > 0.05 && t < seconds / 2) {
        started = now - asked;
        lastMove = now;
        last = t;
      } else if (now - asked > startWithin * 1000) return { started, reached: 0, silence: 0, why: 'never started' };
      continue;
    }
    if (t > last + 0.01) {
      if (now - lastMove > 750) silence += now - lastMove;
      lastMove = now;
      last = t;
      reached = Math.max(reached, t);
    } else if (t < last - 1) last = t;
    if (reached >= seconds) return { started, reached, silence, why: null };
    if (now - lastMove > 45_000) return { started, reached, silence: silence + (now - lastMove), why: head?.paused ? 'stopped' : 'went silent' };
  }
}

// ---- Reporting ---------------------------------------------------------------------

/** A line on the run's own page in GitHub Actions, and in the log everywhere. */
export function note(title, text, level = 'notice') {
  console.log(`${title}\n${text}\n`);
  if (!process.env.GITHUB_ACTIONS) return;
  const escaped = text.slice(0, 3800).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::${level} title=${title.replaceAll(/[,:%\n]/g, ' ')}::${escaped}`);
}

export const logOf = (page, videoId, from = 0) =>
  page.lines
    .filter((l) => l.at >= from && (l.text.includes(`[${videoId}]`) || !/^Dechord \[/.test(l.text)))
    .map((l) => `${(l.at / 1000).toFixed(1)} ${l.text.replace(/^Dechord /, '').replace(`[${videoId}] `, '')}`);

process.on('uncaughtException', (error) => {
  note('The script stopped', `${error.stack ?? error}\n${error.stderr ?? ''}`, 'error');
  process.exit(1);
});
