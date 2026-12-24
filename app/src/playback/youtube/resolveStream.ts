import type { Innertube } from 'youtubei.js/web';
import { trackLog } from '../trackLog';
import { renewInnertube } from './innertube';
import { BotCheckError, CLIENT_ORDER, resolvePlayer, usesWebPo, type PlayerClientName, type ResolvedPlayer } from './resolver';

/** How many more new visitors one load may draw. Shared by everything that load asks for. */
export interface VisitorDraws {
  left: number;
}

/**
 * New visitors drawn for one load. The capped group was reported at 10–20% of
 * visitors, so three draws leave well under one load in a hundred capped. A
 * track being picked up again gets fewer, as it may be picked up several times.
 */
export const visitorDraws = (resuming = false): VisitorDraws => ({ left: resuming ? 2 : 3 });

/** A new visitor in place of [yt]'s, or null when this load has had its share or YouTube won't give one. */
export async function freshVisitor(yt: Innertube, videoId: string, why: string, draws: VisitorDraws): Promise<Innertube | null> {
  if (draws.left <= 0) return null;
  draws.left--;
  trackLog.i(`asking YouTube for a new visitor: ${why}`, videoId);
  return renewInnertube(yt).catch((error: unknown) => {
    trackLog.w(`no new visitor: ${String(error)}`, videoId);
    return null;
  });
}

/**
 * [resolvePlayer], without settling for URLs that stop after about a minute:
 * those are asked for again as another visitor, and so is a track refused to
 * a visitor YouTube takes for a bot. What comes back can still be
 * `capped` when the luck runs out or no new session can be made; the caller
 * decides whether a minute is better than nothing. Signed-in requests are left
 * alone: who they act as isn't ours to change.
 */
export async function resolveStream(
  yt: Innertube,
  videoId: string,
  skip: ReadonlySet<PlayerClientName>,
  signed: boolean,
  draws: VisitorDraws = visitorDraws(),
): Promise<ResolvedPlayer> {
  let resolved: ResolvedPlayer;
  try {
    resolved = await resolvePlayer(yt, videoId, skip, signed);
  } catch (error) {
    // The visitor is part of what YouTube judges by. One more is worth asking for; past that it's the address.
    if (!(error instanceof BotCheckError) || signed) throw error;
    const fresh = await freshVisitor(yt, videoId, 'this one was taken for a bot', draws);
    if (!fresh) throw error;
    resolved = await resolvePlayer(fresh, videoId, skip, signed);
  }
  while (resolved.capped && !signed) {
    const fresh = await freshVisitor(resolved.yt, videoId, `${resolved.client}'s URLs stop after about a minute`, draws);
    if (!fresh) break;
    try {
      resolved = await resolvePlayer(fresh, videoId, skip, signed);
    } catch (error) {
      trackLog.w(`the new visitor got no stream (${String(error)}); staying with the first`, videoId);
      break;
    }
  }
  // Every visitor we drew is still in the capped experiment. Rather than
  // start a track we already know will stop after ~1 MB (about 30 s of a
  // music video's sound, 60 s of a quieter song), ask the tokenless TV
  // client, whose direct URLs don't carry the cap. The WebPO clients are
  // skipped here because their tokens aren't accepted on a page request;
  // they remain available to the normal client walk if TV won't play it.
  if (resolved.capped && !signed && !usesWebPo(resolved.client)) {
    const onlyTv = new Set<PlayerClientName>([resolved.client, ...skip]);
    for (const client of CLIENT_ORDER) if (usesWebPo(client)) onlyTv.add(client);
    const tv = await resolvePlayer(resolved.yt, videoId, onlyTv, signed).catch((error: unknown) => {
      trackLog.w(`the TV client got no stream (${String(error)}); keeping the capped one`, videoId);
      return null;
    });
    if (tv && !tv.capped) return tv;
  }
  return resolved;
}
