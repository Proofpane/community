// The Manager's view, read once for the page (the app's controller routes, controller.ts). The shell reads it as it
// reads a list: again when the summary's stamp for it moved (store.readSummary), at once after an act on the
// Manager, and with each summary while its last read failed; never on a timer of its own, so an idle page still
// reads the summary alone. Three places draw from that
// one read: the one count of what waits (waits.ts), the Manager's home (the path's steps until a Manager is set, its
// conversation after) and the Manager's own items in Approvals. The control view's panel keeps its own read
// (ControllerPanel.tsx), as before: it stands in a pop-out too, where the shell is not. A read starts no machine:
// the routes read the app's store alone.
import { create } from "zustand";
import { ApiError, OLD_SIGN_IN } from "./api";
import { ControllerApi, type ControllerView } from "./controller";

/** What a failed read of the Manager says: the server's own words, or, where the server is older than the Manager's
 *  routes (its framework answering only "Not Found"), that it has none yet; a page not signed in says to sign in. */
export function failedWords(e: unknown): string {
  if (e instanceof ApiError && e.status === 404 && e.message === "Not Found") {
    return "This server does not have the Manager yet: it comes with a later version of Proofpane Community.";
  }
  if (e instanceof ApiError && e.status === 401) return "This page is not signed in: sign in again, then reload it.";
  return e instanceof Error ? e.message : String(e);
}
export const aborted = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
// a 401 answered to the sign-in the page had before it signed in again ("Sign out everywhere" mints a new one): no
// sign-out, and the next read carries the new one
export const staleSignIn = (e: unknown) => e instanceof ApiError && e.status === 401 && e.message === OLD_SIGN_IN;
export const signedOut = (e: unknown) => e instanceof ApiError && e.status === 401 && !staleSignIn(e);
export const errorWords = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

export interface ManagerRead {
  /** the view as last read; null before a read lands, and once a sign-in ended */
  view: ControllerView | null;
  /** whether a read has answered, with the view or with a refusal */
  ready: boolean;
  /** why the last read failed, as failedWords says it; null once one lands */
  error: string | null;
  /** the routes answer this account nothing: the deployment gives it no workspace and it has no linked session (the
   *  refusal's own 404), so no Manager can be read until a session is linked; never an older server's "Not Found" */
  none: boolean;
  /** the server has no Manager at all (one from before it: its route's "Not Found"): the main panel is then as it
   *  was before the Manager's home. A first read that failed for any other reason is said in the home, with Retry
   *  (view null, error set); a later one leaves the view that was read, and `error` says why to who shows it */
  absent: boolean;
}

/** Whether a Manager is set: an account chosen for it, or a linked session kept as its holder. The Manager's row
 *  alone is not that: the app makes it, off and with no account, as soon as its settings or the linked sessions
 *  to choose from are read (controller._ensure). Until one is set the page shows the path's steps; after, its
 *  conversation. */
export function managerSet(view: ControllerView | null): boolean {
  return !!view?.controller && (view.controller.account !== null || view.holder !== null);
}

/** How long a request on the Manager is waited for before the page gives it up: its view's read here, and each
 *  request of an act of the path's step 2 (StepManager). The page's request function sets no limit of its own
 *  (api.ts), so one that is never answered would hold whoever waits for it for as long as the browser does: the
 *  summary's read, and with it every read of the shell; an act, and with it its step. */
export const ANSWER_WITHIN_MS = 20000;
/** What a read of the view says where no answer came within the bound. */
export const NO_VIEW_ANSWER = "No answer has come from the server.";
/** One request, waited for as its caller says: given the signal that lets it go. */
export type Ask = <T>(ask: (signal: AbortSignal) => Promise<T>) => Promise<T>;

const EMPTY: ManagerRead = { view: null, ready: false, error: null, none: false, absent: false };
export const useManager = create<ManagerRead>(() => ({ ...EMPTY }));

// Each read takes a number as it is asked. An answer is kept only where no later read has landed and nothing was
// forgotten since it was asked: one account's Manager is never drawn for the next account to sign in on the page
// (a read under way across the change is dropped), and of two reads under way the older never lands last.
let asked = 0;
let landed = 0;
let forgotten = 0;
// a server from before the Manager answered its route "Not Found": it is not asked again by the summary's poll
let absent = false;
/** Whether the server was found to have no Manager's routes (an older server): nothing more is asked of them. */
export const managerAbsent = () => absent;

/** Read the view into the store. True where the read answered and was kept; null where it was only overtaken
 *  (aborted, a sign-in the page has replaced since, a later read landed first, or the account changed meanwhile):
 *  nothing was read, and nothing failed; false where it failed: the caller's next read then waits longer. A read
 *  not answered within `within` is given up and is one that failed, with a word of its own: whoever waits for it
 *  goes on, and the home says what it shows is from before. */
export async function readManager(signal?: AbortSignal, within = ANSWER_WITHIN_MS): Promise<boolean | null> {
  const mine = ++asked;
  const since = forgotten;
  const stale = () => since !== forgotten || mine < landed;
  // the request is the page's to let go: at its caller's word, and at the bound
  const stop = new AbortController();
  const letGo = () => stop.abort();
  if (signal?.aborted) stop.abort(); else signal?.addEventListener("abort", letGo);
  let unanswered = false;
  const timer = setTimeout(() => { unanswered = true; stop.abort(); }, within);
  try {
    const view = await ControllerApi.view(stop.signal);
    if (stale()) return null;
    landed = mine;
    absent = false;
    useManager.setState({ view, ready: true, error: null, none: false, absent: false });
    return true;
  } catch (e) {
    const gaveUp = unanswered && aborted(e);
    if ((aborted(e) && !gaveUp) || staleSignIn(e) || stale()) return null;
    landed = mine;
    if (e instanceof ApiError && e.status === 404 && e.message === "Not Found") absent = true;
    const none = e instanceof ApiError && e.status === 404 && e.message !== "Not Found";
    // a sign-in that ended, or an account the routes do not answer: nothing of what was read stays drawn
    const gone = signedOut(e) || none;
    const error = gaveUp ? NO_VIEW_ANSWER : failedWords(e);
    useManager.setState((s) => ({ view: gone ? null : s.view, ready: true, error, none, absent }));
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", letGo);
  }
}

/** The Manager's routes answer this account nothing, as the summary says it (its stamp for the view null): no view
 *  is read, and what was read is not left drawn. */
export function noManager(): void {
  const s = useManager.getState();
  if (s.ready && s.none && s.view === null) return;
  useManager.setState({ view: null, ready: true, error: null, none: true, absent: false });
}

/** What the page read of the Manager, forgotten: at a sign-out, and between tests. */
export function forgetManager(): void {
  forgotten += 1;
  absent = false;
  useManager.setState({ ...EMPTY });
}

export type Run = (fn: () => Promise<unknown>) => Promise<boolean>;

/** An act on the Manager from outside its panel: the app's call, then the view read again at once, so that the
 *  person sees it without waiting for the summary's next read. Returns whether it went through, so that a form clears its text
 *  only then; a refusal's own words are given to `said`, and the view is left as it was. */
export async function actOnManager(fn: () => Promise<unknown>, said: (why: string | null) => void): Promise<boolean> {
  said(null);
  try {
    await fn();
    await readManager();
    return true;
  } catch (e) {
    if (!aborted(e)) said(errorWords(e));
    return false;
  }
}
