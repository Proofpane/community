// The owner's talk to the Manager as its conversation reads it (ControllerApi.talk, the app's talk route, newest
// first, a page at a time). Talk is not in the Manager's view, so the conversation reads it itself: the newest page when
// it mounts, after each send and each removal, and again each time the view is read anew (the summary's stamp for it
// moved, or an act on the Manager); the page before the oldest message shown, on the person's press (Show older), the
// one way down; and a span between two messages shown (a gap), and, once a newest page lands whose `mark` moved (the
// talk's state, talk_of's: a removal, a message the workspace took, a topic filed or withdrawn; or an app that gives
// none), each span below it that no read has given since, one page at a time from the top, so that a removal made on
// another device reaches every page held. A span's read keeps nothing below the oldest message held (cold read 4's
// finding 2). Each read has its own abort and a time-out of TALK_READ_MS, so that one that never answers holds nothing
// else. An answer is dropped where a later read of the same page landed first, and a message's copy is replaced only by
// one from a read asked later. A read that fails or times out leaves the talk already shown and says so, with Retry,
// which asks each failed read again.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ControllerApi, type Talk, type TalkDelivery } from "../../controller";
import { aborted, errorWords } from "../../managerView";

export const TALK_READ_MS = 15_000;
export const TALK_TIMED_OUT = "Your messages could not be read: no answer in 15 seconds.";
export const talkFailed = (e: unknown) => `Your messages could not be read: ${errorWords(e)}`;

/** what a read reads: the newest page, or the page before a message's number */
type Key = number | "newest";
/** a message held: its copy; `at`, the read that gave it, reads counted in the order they are asked (an act's answer
 * counts as one asked when it came); and `below`, whether that read said older messages than it are kept */
interface Held { m: Talk; at: number; below: boolean }
/** a read that failed: its words, when it was asked, and whether it read a span below the newest page */
interface Failure { words: string; at: number; span: boolean }

export interface TalkRead {
  /** the messages read, newest first */
  talk: Talk[];
  /** whether older messages than the oldest shown are kept, as the read that gave the oldest said */
  more: boolean;
  /** why a read failed or timed out, the one asked last of those that did; null while none has */
  failed: string | null;
  /** read the newest page again, and then the spans below it */
  read: () => void;
  /** read the page before the oldest message shown */
  older: () => void;
  /** ask each read that failed again */
  retry: () => void;
  /** a message as an act's answer gave it (a removal's), put in its place at once */
  put: (m: Talk) => void;
  /** the last talk round's failure, as the newest read gave it: null where talk reaches the workspace */
  delivery: TalkDelivery | null;
}

const byNewest = (a: Talk, b: Talk) => b.n - a.n;

/** A page taken into what is held: each message where none is held or the copy held is from a read asked earlier; a
 *  span's read (`span`) none below the oldest message held, which Show older alone reads. */
function taken(held: Map<number, Held>, key: Key, page: Talk[], more: boolean, at: number,
  span: boolean): Map<number, Held> {
  const out = new Map(held);
  const floor = span && held.size ? Math.min(...held.keys()) : -Infinity;
  page.forEach((m, i) => {
    if (m.n < floor) return;
    const had = out.get(m.n);
    if (!had || had.at < at) out.set(m.n, { m, at, below: i + 1 < page.length || more });
  });
  // nothing before that message: no older one is kept (the app never deletes a message, only its words)
  const had = key !== "newest" && page.length === 0 ? out.get(key) : undefined;
  if (had) out.set(had.m.n, { ...had, below: false });
  return out;
}

/** The conversation's read of talk; `stamp` is what moves when the view is read anew (the view itself). */
export function useTalk(stamp: unknown): TalkRead {
  const [held, setHeld] = useState(() => new Map<number, Held>());
  const [failures, setFailures] = useState(() => new Map<Key, Failure>());
  const [delivery, setDelivery] = useState<TalkDelivery | null>(null);
  const reads = useRef(new Set<() => void>());
  // reads counted as they are asked; for each page, the last of its reads that landed; the newest page that landed with
  // its mark moved, a copy from a read asked before it being read again; and that mark
  const order = useRef({ asked: 0, landed: new Map<Key, number>(), newest: 0, mark: undefined as string | undefined });
  const shown = useRef<Talk[]>([]);
  // the span below the newest page being read, by the message it is read before; let go when a newest page lands
  const filling = useRef(new Set<number>());

  const ask = useCallback((key: Key, span = false) => {
    const o = order.current;
    const mine = ++o.asked;
    const ctl = new AbortController();
    let done = false;
    const end = () => { done = true; clearTimeout(timer); reads.current.delete(stop); };
    const stop = () => { if (!done) { end(); ctl.abort(); } };
    // a failure is said unless a later read of its page landed first, or, for a span, a newest page asked after it
    // landed with its mark moved, below which every span is read again
    const fail = (words: string) => {
      if (mine < (o.landed.get(key) ?? 0) || (span && mine < o.newest)) return;
      o.landed.set(key, mine);
      setFailures((f) => new Map(f).set(key, { words, at: mine, span }));
    };
    // the time-out ends the read here whether or not the call honours its abort: a late answer is then dropped
    const timer = setTimeout(() => { if (!done) { end(); ctl.abort(); fail(TALK_TIMED_OUT); } }, TALK_READ_MS);
    reads.current.add(stop);
    ControllerApi.talk(key === "newest" ? null : key, ctl.signal).then((page) => {
      if (done) return;
      end();
      if (mine < (o.landed.get(key) ?? 0)) return;
      o.landed.set(key, mine);
      setHeld((h) => taken(h, key, page.talk, page.more, mine, span));
      if (key === "newest") {
        // where its mark moved, the spans below it are read again, and the failures of spans asked before it are let go
        // with them; where it stands, nothing below the newest page changed
        const moved = page.mark === undefined || page.mark !== o.mark;
        o.mark = page.mark;
        if (moved) {
          o.newest = mine;
          filling.current.clear();
        }
        setDelivery(page.delivery ?? null);
        setFailures((f) => new Map([...f].filter(([k, v]) => k !== "newest" && !(v.span && v.at < o.newest))));
      } else {
        setFailures((f) => { if (!f.has(key)) return f; const out = new Map(f); out.delete(key); return out; });
      }
    }, (e) => {
      if (done) return;
      end();
      if (!aborted(e)) fail(talkFailed(e));
    });
  }, []);

  // when the conversation mounts, and each time the view is read anew
  useEffect(() => { ask("newest"); }, [stamp, ask]);
  // nothing read lands once the conversation is gone
  useEffect(() => () => { for (const stop of [...reads.current]) stop(); }, []);

  const talk = useMemo(() => [...held.values()].map((h) => h.m).sort(byNewest), [held]);
  shown.current = talk;
  // below the newest page, the first span from the top is read, one at a time: a gap between two messages shown (older
  // pages read before new messages came, or an older page landing after a newer read), or messages no read has given
  // since the newest page whose mark moved landed (cold read 2's finding 11, cold read 3's findings 6 and 7, cold read
  // 4's finding 2)
  useEffect(() => {
    for (let i = 0; i + 1 < talk.length; i += 1) {
      const [above, below] = [talk[i].n, talk[i + 1].n];
      if (above - below > 1 || (held.get(below)?.at ?? 0) < order.current.newest) {
        if (!filling.current.has(above)) { filling.current.add(above); ask(above, true); }
        return;
      }
    }
  }, [talk, held, ask]);
  const put = useCallback((m: Talk) => {
    const at = ++order.current.asked;
    setHeld((h) => {
      const had = h.get(m.n);
      return had ? new Map(h).set(m.n, { m, at, below: had.below }) : h;
    });
  }, []);
  const read = useCallback(() => ask("newest"), [ask]);
  const older = useCallback(() => {
    const oldest = shown.current[shown.current.length - 1];
    if (oldest) ask(oldest.n);
  }, [ask]);
  const retry = useCallback(() => { for (const [k, v] of failures) ask(k, v.span); }, [failures, ask]);
  const last = [...failures.values()].reduce<Failure | null>((a, v) => (!a || v.at > a.at ? v : a), null);
  const oldest = talk.length ? held.get(talk[talk.length - 1].n) : undefined;
  return { talk, more: oldest?.below ?? false, failed: last?.words ?? null, read, older, retry, put, delivery };
}
