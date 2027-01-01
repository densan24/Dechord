/** A stand-in for GoogleAccountPlugin.java and Google behind it, answering as they do. Tests only. */
import { vi } from 'vitest';
import type { GoogleAccount } from './google';

export const ADA: GoogleAccount = { email: 'ada@example.com', name: 'Ada', picture: '' };

type Reply = object | { reject: string };

export function installPhone(
  replies: Record<string, Reply | ((options: { url?: string }) => Reply | Promise<Reply>)>,
  youtube?: (url: URL) => object,
) {
  const calls: { method: string; options: unknown }[] = [];
  const nativePromise = vi.fn(async (_plugin: string, method: string, options: { url?: string }) => {
    calls.push({ method, options });
    if (method === 'get' && youtube && !replies.get) {
      const answer = youtube(new URL(options.url!)) as { status?: number; body?: unknown };
      return 'status' in answer ? { status: answer.status, body: JSON.stringify(answer.body) } : { status: 200, body: JSON.stringify(answer) };
    }
    const reply = replies[method];
    if (reply === undefined) throw new Error(`"GoogleAccount.${method}()" is not implemented on android`);
    const answer = typeof reply === 'function' ? await reply(options) : reply;
    if ('reject' in answer) throw Object.assign(new Error(answer.reject), { code: answer.reject });
    return answer;
  });
  Object.assign(window, { dechordNative: true, Capacitor: { nativePromise } });
  return calls;
}

export function removePhone() {
  Reflect.deleteProperty(window, 'dechordNative');
  Reflect.deleteProperty(window, 'Capacitor');
}
