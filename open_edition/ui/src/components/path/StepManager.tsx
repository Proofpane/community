// The path's step 2: pick the one session the person talks to. Two kinds of choice and one filled action. "A new
// session" runs on a Claude Code account the person has confirmed as their own (step 1): the action sets the
// Manager's account and turns it on. "A running session" is one linked to the ADE, offered where the page can sign
// (a browser at the server's own address): the choice is a payload the person signs with a passkey, reviewed whole
// first, and the action then turns the Manager on. Elsewhere one line says where the choice is made; how an app signs
// is no part of this (the later list's 575). The action turns the Manager on, so risk point 7's cut, work while
// nobody watches, stands at that press, its text behind its i.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Cloud, ExternalLink, EyeOff, Fingerprint, Globe, Laptop, Loader2, Terminal } from "lucide-react";
import { Api, ApiError, APP, DESKTOP, server, type AccountOwnerView } from "../../api";
import { ControllerApi, type ControllerView, type HolderLink, type HolderOffer } from "../../controller";
import {
  aborted, actOnManager, ANSWER_WITHIN_MS, errorWords, managerSet, readManager, useManager,
} from "../../managerView";
import { signsHere } from "../../passkey";
import { activeId, LOCAL } from "../../places";
import { useVisibleEvery } from "../../sessionMap";
import { dayTime } from "../../when";
import { AgentBadge } from "../bits";
import {
  CHOICE_SIGNED_ELSEWHERE, holderReviewWords, HOW_LINKED_WORDS, LINKED_WORDS, OWN_MACHINE_WORDS,
  useHolderChoice,
} from "../ControllerPanel";
import { RiskCut } from "../RiskTerms";
import { InfoButton, Line, StepFrame, type PathStep } from "./parts";

export const STEP2_LINE = "Pick the one session you will talk to.";
/** The panel's words on a linked session as the Manager (LINKED_WORDS), cut to their second sentence, whole: what
 *  the signature does, and what ends the hold. */
export const SIGNED_CHOICE = "You sign the choice with a passkey; it holds the role for a week at most, under the "
  + "settings it is made with, and a change of those settings ends its hold.";
/** Where a running session is chosen, in the apps, which sign nothing: one line each. */
export const NOT_ON_THIS_MAC = "Not on this Mac: the choice is signed with a passkey.";
export const IN_A_BROWSER = "Chosen in a browser: the choice is signed with a passkey.";
export const NO_ACCOUNT_YET = "No Claude Code account is yours yet.";
/** A step kept by a refusal: an act of it kept something, and turning the Manager on was then refused. What stands
 *  is said, with the ways on: the act again, or the conversation of a Manager that is set and off. */
export const ACCOUNT_KEPT = "The Manager's account is set, and it is off.";
export const SET_AND_OFF = "The Manager is set, and it is off.";
export const HOLDS_AND_OFF = (name: string) => `${name} holds the Manager's role, and it is off.`;
export const NOTHING_TO_SIGN = "Your signature was taken: nothing is left to sign.";
export const OPEN_CONVERSATION = "Open its conversation";
/** An act of the step whose request was not answered within the bound: said, with the ways on. The action is lit
 *  again; Back stands beside the word where a step is before this one and nothing is known to be kept (a Manager
 *  known to be set has its conversation for a home, and Back would not stay at step 1). Nothing is said of on or
 *  off, nor of anything no answer said, until a view read since lands; where that view shows no Manager set, the
 *  last of these says so. */
const NO_ANSWER_CAME = "No answer has come from the server.";
const PRESS_AGAIN = "Press again.";
const PRESS_AGAIN_OR_BACK = "Press again, or go back.";
export const NO_ANSWER = `${NO_ANSWER_CAME} ${PRESS_AGAIN}`;
export const NO_ANSWER_BACK = `${NO_ANSWER_CAME} ${PRESS_AGAIN_OR_BACK}`;
/** An answer that was not the app's own (a proxy's in its place, a bare 500): the page's own sentence for it. */
export const NOT_THE_APPS = (status: number) => `The server's answer was not the app's (${status}).`;
/** The words once a view read since lands are of the app, which gave no answer, whatever came in one's place. */
export const NOT_SET_AFTER = "The app gave no answer, and no Manager is set. Press again.";
/** A session whose signature is known to have landed, while whether the Manager is on is not known. */
export const SET_ONLY = "The Manager is set.";
/** The account that is set, by its name: alone while nothing is known of on or off; with "off" where a view read
 *  since shows an account that is not the one chosen in the step. */
export const ACCOUNT_IS = (name: string) => `The Manager's account is ${name}.`;
export const ACCOUNT_IS_OFF = (name: string) => `The Manager's account is ${name}, and it is off.`;
/** A view read since shows what the step knew to be set as the act began. */
export const AS_IT_WAS = "The app gave no answer. The Manager is as it was.";
/** A view read since shows neither that nor what the act asked for: the word claims only the read. */
export const AS_READ = "The app gave no answer. The Manager is shown as last read.";
/** A request that got no answer in the app's own shape: let go at the bound, not finished by the browser, or
 *  answered by another than the app. No refusal, and no answer. */
class Unanswered extends Error {}
const KEPT_LINE = "flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-fg";
/** What an act of the step kept before turning the Manager on was refused. */
type Kept = { what: "account"; account?: string } | { what: "holder"; link: string; name: string };
/** What a view shows set: a session's hold, live or ended, or an account; null where no Manager is set. */
const shows = (v: ControllerView | null): string | null => (!v || !managerSet(v) ? null
  : v.holder ? `session ${v.holder.link} ${v.holder.live ? "live" : "ended"}` : `account ${v.controller?.account}`);
/** What an act asks for, or what the step keeps, as a view would show it. */
const wanted = (q: Kept): string => (q.what === "account" ? `account ${q.account}` : `session ${q.link} live`);
/** Whether the home keeps the step: while an act of it is under way, and after one that kept something or that got
 *  no answer (kept then for its word, and let go as a step kept by a refusal is). */
export type Hold = "acting" | "kept" | null;

function More() {
  return (
    <>
      <p>
        The Manager is the one session you talk to. What you type goes to it as a goal: it plans the goal into
        sub-goals and starts a session for each task, and you read one line for each.
      </p>
      <p>
        A new session runs on an account of yours, inside your workspace. A running session is one linked to the
        ADE: it keeps running where it is, and holds the role for a week at most.
      </p>
      <p>You can change the Manager, or turn it off, from its button in the bar.</p>
    </>
  );
}

const ROW = "flex min-h-[48px] w-full items-center gap-3 rounded-lg border px-3.5 py-1.5 text-left";
// a line of a row under its radio, in line with the radio's words (past its dot and the gap)
const NOTE = "basis-full pl-[30px] text-[12px] text-muted";
const Dot = ({ on }: { on: boolean }) => (
  <span aria-hidden className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full border ${on ? "border-accent" : "border-line-strong"}`}>
    {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
  </span>
);
const Group = ({ children }: { children: ReactNode }) => <h3 className="label px-1 pt-1">{children}</h3>;

type Choice = { kind: "account"; account: string } | { kind: "link"; link: string };

export const NO_WORKSPACE = "No workspace on this deployment";

/** Where the page is drawn, for the line that says where a running session is chosen: a browser, the desktop app
 *  on this Mac's own workspace, or an app at a hosted place (the phone app, the desktop app's hosted place). */
export type Place = "browser" | "mac" | "app";
export const placeNow = (): Place => (!APP ? "browser" : DESKTOP && activeId() === LOCAL ? "mac" : "app");

export function StepManager({
  at, steps, passed, workspace, detail, onBack, onLink, onSet, onHold, onOpen, place = placeNow(),
  answerWithin = ANSWER_WITHIN_MS,
}: {
  at: number; steps?: PathStep[];
  /** the steps before this one that were passed without being done (parts.tsx's Stepper) */
  passed?: number[];
  /** where the page is drawn; the place it is drawn in, unless a test says another */
  place?: Place;
  /** whether the deployment gives the account a workspace: none, and no account can be signed in or chosen */
  workspace: boolean;
  /** the deployment's own words for giving this account no workspace, where it has some */
  detail?: string;
  /** back to step 1, where there is one */
  onBack?: () => void;
  /** Open Linked sessions on linking a session (the main page's) */
  onLink?: () => void;
  /** the Manager was set and turned on */
  onSet?: () => void;
  /** whether the home keeps this step: "acting" while an act that sets the Manager is under way (the view may show
   *  a Manager set before the act has ended); "kept" once an act kept something and turning the Manager on was then
   *  refused, and once an act got no answer, whatever is known to be kept; null where the app refused an act that
   *  kept nothing (unless an earlier act kept something, or how one ended is still not known), and once a view
   *  read since shows no Manager set */
  onHold?: (hold: Hold) => void;
  /** to the conversation of a Manager that is set and off, from a step kept by a refusal */
  onOpen?: () => void;
  /** how long each request of an act is waited for: the page's bound, unless a test says another */
  answerWithin?: number;
}) {
  const here = signsHere();
  const [accounts, setAccounts] = useState<AccountOwnerView[] | null>(null);
  const [offer, setOffer] = useState<HolderOffer | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [accountsUnread, setAccountsUnread] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // what an act of this step kept before turning the Manager on was refused: the Manager is then set, and off
  const [kept, setKept] = useState<Kept | null>(null);
  // The Manager's view, and the one the page held as this step's act landed. What the step says of what it kept is
  // the act's own landing (the account set; the signature taken) until a view read after the act lands, and what
  // that view shows from then: the read made at the refusal may fail with the turning on, the server away for a
  // moment, and the view the page holds is then from before the act
  const view = useManager((s) => s.view);
  const [asOf, setAsOf] = useState<ControllerView | null>(null);
  // An act of this step ended with a request not answered: nothing is known of how it ended. That lasts until a
  // view read since that act's end is there with no act under way, or the app answers a later turning on
  const [open, setOpen] = useState(false);
  const openNow = useRef(false);                 // the same, for an act's end, which is not drawn again meanwhile
  const mark = (v: boolean) => { openNow.current = v; setOpen(v); };
  // the view the page held as the last such act ended: a view read since is another one
  const [openAsOf, setOpenAsOf] = useState<ControllerView | null>(null);
  // why no answer came, in the page's words (set as nothing becomes known, and drawn only while it is not); what
  // the act with no answer asked for; and what the step knew to be set as that act began, which a view read since
  // is set beside
  const [noAnswer, setNoAnswer] = useState<string | null>(null);
  const [asked, setAsked] = useState<Kept | "on" | null>(null);
  const [stood, setStood] = useState<string | null>(null);
  // whether what is kept is still known to be what is set: not once an act with no answer asked for another
  const [sure, setSure] = useState(true);
  // an act of the step is under way, from its press to its end: no view read meanwhile says how an act ended
  const [under, setUnder] = useState(false);
  // What a view read since said of an act with no answer: the step's own word, which stands beside a refusal the
  // app gave meanwhile and never in its place, with what that view showed set: it goes once a later view shows other
  const [after, setAfter] = useState<{ word: string; got: string | null } | null>(null);
  const settledWord = useRef<HTMLParagraphElement>(null);
  const gone = useRef<HTMLParagraphElement>(null);
  // a view was read since what is kept landed
  const readSince = kept !== null && view !== asOf;
  // no answer came, and no view read since the act ended says how: nothing is claimed of the Manager
  const notKnown = open && (under || view === openAsOf);
  // what the step knows to be set, as a view would show it: what a view read since shows, else what was kept
  const known = readSince ? shows(view) : kept ? wanted(kept) : null;
  const holder = view?.holder ?? null;
  const refusal = useRef<HTMLParagraphElement>(null);

  // the accounts the person has confirmed as their own, read as the Manager's account list reads them
  useVisibleEvery(workspace, 60000, async (signal) => {
    try {
      const got = await Api.taskAccounts();
      if (signal.aborted) return true;
      setAccounts(got.accounts.filter((a) => a.state === "confirmed"));
      setAccountsUnread(null);
      return true;
    } catch (e) {
      if (aborted(e)) return true;
      setAccountsUnread(errorWords(e));                 // said in the group: a spinner without end says nothing
      return false;
    }
  });
  // the linked sessions, read where the page can sign the choice of one, and only once the person asked for them:
  // that read makes the Manager's row in the app (off, with no account), which no opening of a page should
  const [listing, setListing] = useState(false);
  useVisibleEvery(here && listing, 15000, async (signal) => {
    try {
      const got = await ControllerApi.holders(signal);
      if (signal.aborted) return true;
      setOffer(got);
      setUnread(null);
      return true;
    } catch (e) {
      if (aborted(e)) return true;
      setUnread(errorWords(e));
      return false;
    }
  });
  // a new session on the first account that is theirs, until they choose
  useEffect(() => {
    if (choice === null && accounts && accounts.length > 0) {
      setChoice({ kind: "account", account: accounts[0].account });
    }
  }, [accounts, choice]);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { return await actOnManager(fn, setSaid); } finally { setBusy(false); }
  };
  // the review of a linked session's choice and its signature are the panel's own (one place signs a holder);
  // signed here, the same act turns the Manager on
  const signing = useHolderChoice(run, offer?.settings);
  // a review is of one session: it stands only while that session is the one chosen, and still offered
  const reviewed = signing.review;
  const review = reviewed && choice?.kind === "link" && reviewed.link === choice.link
    && offer?.links.some((l) => l.id === reviewed.link && l.offered) ? reviewed : null;
  useEffect(() => { if (reviewed && !review) signing.drop(); });
  // a choice that is no longer offered (an account no longer confirmed, a session gone or silent) is let go
  useEffect(() => {
    if (choice?.kind === "account" && accounts && !accounts.some((a) => a.account === choice.account)) setChoice(null);
    if (choice?.kind === "link" && offer && !offer.links.some((l) => l.id === choice.link && l.offered)) setChoice(null);
  }, [choice, accounts, offer]);
  // a review is of the session chosen as it was reviewed: another choice drops it
  const choose = (c: Choice) => { setChoice(c); signing.drop(); setSaid(null); setAfter(null); };
  // how an act that sets the Manager ended. Done: the home opens the conversation. Something kept and turning on
  // refused: the home keeps the step, which says at once what the act landed, and the view is read at once (where
  // that read fails, each summary asks again). No answer: below. Nothing kept (the app refused the save, or the
  // signature): the step is as it was, held by what an earlier act kept or by what is still not known
  const ended = (
    end: "done" | "kept" | "open" | null, what: Kept, landed: boolean,
    act: { word: string; q: Kept | "on"; before: string | null; other: boolean },
  ) => {
    setUnder(false);
    // turned on: the app's answer, and the conversation
    if (end === "done") { setKept(null); mark(false); onSet?.(); return; }
    const now = useManager.getState().view;
    // No answer: only what an answer said landed is kept, the home keeps the step for its word, and the view is
    // read at once; the page sends nothing again by itself. The view held as this act ends is the one a view read
    // since must be other than; what the step knew to be set as the act began is what that view is set beside
    if (end === "open") {
      setOpenAsOf(now);
      setStood(act.before);
      setNoAnswer(act.word);
      setAsked(act.q);
      setSaid(null);
      // What an answer said landed is kept, and known. What was kept before is no longer known to be what is set
      // once the act asked for another (an account's save, a signature): one or the other is
      if (landed) { setKept(what); setAsOf(now); setSure(true); } else if (act.other) setSure(false);
      mark(true);
      onHold?.("kept");
      void readManager();
      return;
    }
    // the app refused the turning on: that is its answer, and what stands is said with it
    if (end === "kept") {
      mark(false);
      setAsOf(now);
      setKept(what);
      setSure(true);
      onHold?.("kept");
      void readManager();
      return;
    }
    // nothing new is kept (the app refused the save, or the signature): what stood, stands, what is not known too
    onHold?.(kept || openNow.current ? "kept" : null);
  };
  // One act's requests. Each is waited for `answerWithin` from its own sending, then let go, and the act ends with
  // no answer (`out`), which is no refusal. The passkey's prompt waits for the person, and is never among them
  const begin = (q: Kept | "on") => {
    const act = {
      out: false,
      word: NO_ANSWER_CAME,
      q,
      // what the step knows to be set as the act begins, and whether the act asks for other than that
      before: known,
      other: q !== "on" && known !== null && known !== wanted(q),
      ask: async <T,>(ask: (signal: AbortSignal) => Promise<T>): Promise<T> => {
        const stop = new AbortController();
        const timer = setTimeout(() => { act.out = true; stop.abort(); }, answerWithin);
        try {
          return await ask(stop.signal);
        } catch (e) {
          if (act.out) throw new Unanswered(act.word);
          // An act's outcome is known only from an answer in the app's own shape, of any status, said as it
          // is. A request the browser could not finish, and an answer that is not the app's own (a proxy's 502,
          // 503 or 504 in its place, the framework's bare 500), tell no more than no answer: the page's word for it
          if (!(e instanceof ApiError && e.fromApp && e.status !== 0)) {
            act.out = true;
            // the request function's own line for an answer that is not the app's is a status and a phrase,
            // or over HTTP/2 the status alone: the step says it in a sentence of its own
            act.word = e instanceof ApiError && e.status !== 0 ? NOT_THE_APPS(e.status) : errorWords(e);
            throw new Unanswered(act.word);
          }
          throw e;
        } finally {
          clearTimeout(timer);
        }
      },
    };
    setAfter(null);
    setUnder(true);
    return act;
  };
  const start = (account: string) => {
    const saved = { yes: false };
    const q: Kept = { what: "account", account };
    onHold?.("acting");
    const act = begin(q);
    void run(async () => {
      await act.ask((signal) => ControllerApi.save({ account }, signal));
      saved.yes = true;
      await act.ask((signal) => ControllerApi.on(signal));
    }).then((ok) => ended(ok ? "done" : act.out ? "open" : saved.yes ? "kept" : null, q, saved.yes, act));
  };
  const link = choice?.kind === "link" ? offer?.links.find((l) => l.id === choice.link) ?? null : null;
  const reviewIt = (l: HolderLink) => { setSaid(null); setAfter(null); return signing.choose(l); };
  const sign = () => {
    const signed: Kept = { what: "holder", link: link?.id ?? "", name: link?.name ?? "" };
    setSaid(null);                       // an earlier refusal, so that it never stands in the place of this act's word
    onHold?.("acting");
    const act = begin(signed);
    void signing.sign(() => act.ask((signal) => ControllerApi.on(signal)), act.ask)
      .then((end) => ended(act.out ? "open" : end, signed, end === "kept", act));
  };
  // a holder kept, and off: the one act left. It lands nothing new: with no answer, what is kept stays as it is
  // known, a view read since it was kept with it
  const turnOn = () => {
    onHold?.("acting");
    const act = begin("on");
    void run(() => act.ask((signal) => ControllerApi.on(signal)))
      .then((ok) => ended(ok ? "done" : act.out ? "open" : "kept", kept ?? { what: "account" }, false, act));
  };
  // A session this step kept as the Manager. Shown holding the role by a view read since the act, it is said to
  // hold it, by its name. Until such a view is read, what the act landed is said (the signature was taken), with no
  // word on the hold. In both its panel stands in the place of the choice: nothing is left to sign. Where a view
  // read since shows its hold ended (the app's own refusal of turning it on says so), or another session, nothing
  // is claimed of it and the choice stands, to make again
  const session = kept?.what === "holder" ? kept : null;
  const holding = session && readSince && holder?.live === true && holder.link === session.link ? holder : null;
  const panel = session !== null && (!readSince || holding !== null);
  // a review made of the choice does not stand beside the panel
  const reviewedNow = signing.review !== null;
  useEffect(() => { if (panel && reviewedNow) signing.drop(); });
  // what the step kept is let go once a view read since shows no Manager set (the role taken back from its
  // switches, or in another window): the step is then as it was, its way back to step 1 with it
  // Not in the middle of an act: the home's hold would go, and the step could be taken away with its act under
  // way. Until then the kept line is not drawn from what the view no longer shows
  const taken = kept !== null && readSince && !managerSet(view);
  const unset = taken && !under;
  useEffect(() => { if (unset) { setKept(null); onHold?.(null); } });
  // The view read after an act that got no answer shows how it ended, and the step says that as after a refusal:
  // on, the conversation; set and off, what stands, taken from the view since no answer said it; none set, the step
  // as it was, with a word that says so. A view that lands while an act is under way waits for that act's end: the
  // step is not left, nor its words changed, in the middle of one
  const settled = open && !under && view !== openAsOf;
  useEffect(() => {
    if (!settled) return;
    mark(false);
    if (managerSet(view) && view?.controller?.state === "on") {
      setKept(null); setSaid(null); setAfter(null); onSet?.(); return;
    }
    if (!managerSet(view)) { setKept(null); setAfter({ word: NOT_SET_AFTER, got: null }); onHold?.(null); return; }
    const h = view?.holder ?? null;
    const account = view?.controller?.account ?? undefined;
    setKept(h ? { what: "holder", link: h.link, name: h.name ?? "" } : { what: "account", account });
    setSure(true);
    // What the step knew to be set as the act began: a word says that no answer came, and that it is as it was.
    // What the act asked for, which was not known set then: the view says how the act ended, and no word is left.
    // Neither: the word claims only the read
    const got = shows(view);
    const was = stood !== null && stood === got;
    const word = was ? AS_IT_WAS : asked !== null && asked !== "on" && wanted(asked) === got ? null : AS_READ;
    setAfter(word ? { word, got } : null);
  });
  // The settle's word is of the view it read: it goes once a later view shows other than that one did (a request
  // the page let go may land late; the Manager may be changed from elsewhere)
  const outdated = after !== null && shows(view) !== after.got;
  useEffect(() => { if (outdated) setAfter(null); });
  // A refusal is said at the step's foot, which a tall step holds below what shows (the choice of a session, on a
  // phone). The step may grow under it: the choice comes back in the place of a session's panel once a view shows
  // its hold ended. So the refusal is brought into sight as it is said, and again when the panel comes or goes
  useEffect(() => {
    if (said || after || (notKnown && noAnswer)) {
      (refusal.current ?? settledWord.current ?? gone.current)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [said, after, panel, noAnswer, notKnown]);

  // a linked session's radio is named by the session's name alone, which stands in the place of its content for a
  // screen reader: the rest of its row is handed to it as its description, by these ids
  const rowId = useId();
  const nameOf = (a: AccountOwnerView) => a.report?.email || a.name
    || (a.account === "default" ? "its own sign-in" : a.account);
  const accountName = (id: string | undefined) => {
    const a = accounts?.find((x) => x.account === id);
    return a ? nameOf(a) : null;                 // one the list does not hold is not named: never by its id
  };
  const keptAccount = kept?.what === "account" ? kept.account : undefined;
  // What the kept line says is the act's own landing until a view read since lands, and what that view shows from
  // then, as a session's hold is drawn: a request the page let go may land late, or the Manager be changed from
  // elsewhere. The account is named where it is not the one chosen in the step
  const lineAccount = readSince ? (holder ? undefined : view?.controller?.account ?? undefined) : keptAccount;
  const lineIsAccount = readSince ? !holder : kept?.what === "account";
  const other = lineAccount !== undefined && choice?.kind === "account" && choice.account !== lineAccount
    ? accountName(lineAccount) : null;
  // The account to name while nothing else is known: the one kept, unless an act with no answer asked for another,
  // or a view read since it was kept shows another
  const named = kept?.what === "account" && sure && !(readSince && shows(view) !== wanted(kept))
    ? accountName(keptAccount) ?? "set" : null;
  // the way to the conversation is offered where the view held shows a Manager set: the home draws it from that
  const openable = !!onOpen && managerSet(view);

  const action = panel ? (
    <button className="btn btn-primary h-11 w-full justify-center text-[14px]" disabled={busy} onClick={turnOn}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : null} Turn it on
    </button>
  ) : choice?.kind === "link" && link ? (
    review ? (
      <button className="btn btn-primary h-11 w-full justify-center text-[14px]" disabled={busy} onClick={sign}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Fingerprint size={16} />} Sign
      </button>
    ) : (
      <button className="btn btn-primary h-11 w-full justify-center text-[14px]" disabled={busy || !link.offered}
        onClick={() => void reviewIt(link)}>
        Review the choice
      </button>
    )
  ) : (
    <button className="btn btn-primary h-11 w-full justify-center text-[14px]"
      disabled={busy || choice?.kind !== "account"}
      onClick={() => { if (choice?.kind === "account") start(choice.account); }}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : null} Start the Manager
    </button>
  );

  return (
    <StepFrame at={at} steps={steps} passed={passed} label={`Step ${at}: the Manager`}
      line={<Line label="More about the Manager" title="The Manager" more={<More />}>{STEP2_LINE}</Line>}
      foot={(
        <>
          {!panel && choice?.kind === "link" && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-fg">
              <Fingerprint size={15} className="flex-none text-muted" aria-hidden />
              <span className="min-w-0 flex-1">{SIGNED_CHOICE}</span>
              <InfoButton label="More about a linked session as the Manager" title="A linked session as the Manager">
                <p>{LINKED_WORDS}</p>
                <p>{OWN_MACHINE_WORDS}</p>
              </InfoButton>
            </div>
          )}
          {/* what the passkey signs, whole: never cut */}
          {review && !panel && (
            <div className="rounded-lg border border-accent/40 bg-accent/[0.04] px-3.5 py-3 text-[13px] leading-relaxed text-fg"
              role="group" aria-label="Sign the Manager's holder">
              {holderReviewWords(review)}
            </div>
          )}
          <RiskCut point={7} names={["whole"]} icon={<EyeOff size={15} />} flow />
          {/* nothing is known of on or off, and something is known to be set: an account by its name where it is
              known to be the one, else only that the Manager is set. The one way on is the action */}
          {notKnown && kept && !panel && (
            <div className={KEPT_LINE} role="group"
              aria-label={named ? "The Manager's account is set" : "The Manager is set"}>
              {/* an address has no place to break: it breaks where the line ends, never under what stands beside it */}
              <span className="min-w-0 flex-1 break-words">{named ? ACCOUNT_IS(named) : SET_ONLY}</span>
            </div>
          )}
          {/* something was kept and turning it on refused: the Manager is set, its conversation one press away.
              (A session shown holding the role has the step's body to say so, in the place of the choice.) */}
          {kept && !panel && !notKnown && !taken && (
            <div className={KEPT_LINE} role="group" aria-label="The Manager is set, and off">
              <span className="min-w-0 flex-1 break-words">
                {!lineIsAccount ? SET_AND_OFF : other ? ACCOUNT_IS_OFF(other) : ACCOUNT_KEPT}
              </span>
              {/* not while an act is under way: the step that made it says how it ended */}
              {openable && (
                <button type="button" className="btn btn-sm flex-none" disabled={busy} onClick={onOpen}>
                  {OPEN_CONVERSATION}
                </button>
              )}
            </div>
          )}
          {/* each on its own: a refusal never stands in the place of the review's own word */}
          {said && <p ref={refusal} role="alert" className="text-[12.5px] text-fail">{said}</p>}
          {/* what a view read since said of an act with no answer: beside a refusal, never in its place */}
          {after && <p ref={settledWord} role="alert" className="text-[12.5px] text-fail">{after.word}</p>}
          {/* Nothing is known of how an act ended: why, with the ways on. It is of the step's state, not of a
              choice, so a press on a row leaves it; it gives way to an act under way. Back stands beside it where
              a step is before this one and nothing is known to be kept */}
          {notKnown && noAnswer && !busy && (
            <div className="flex items-center gap-2">
              <p ref={gone} role="alert" className="min-w-0 flex-1 text-[12.5px] text-fail">
                {noAnswer} {onBack && !kept ? PRESS_AGAIN_OR_BACK : PRESS_AGAIN}
              </p>
              {onBack && !kept && (
                <button type="button" className="btn btn-sm flex-none" onClick={onBack}>Back</button>
              )}
            </div>
          )}
          {signing.error && <p role="alert" className="text-[12.5px] text-fail">{signing.error}</p>}
        </>
      )}
      action={action}>
      {/* a linked session kept as the Manager, and turning it on refused: what stands, in the place of the choice */}
      {panel && session && (
        <div className="rounded-lg border border-line bg-panel px-3.5 py-3" role="group"
          aria-label={notKnown ? "The Manager is set" : "The Manager is set, and off"}>
          {/* turned on with no answer, and no view read since: that it is off is not said */}
          <h2 className="text-[13.5px] font-medium">
            {notKnown ? SET_ONLY : holding ? HOLDS_AND_OFF(holding.name ?? session.name) : SET_AND_OFF}
          </h2>
          <p className="text-[12px] text-muted">{NOTHING_TO_SIGN}</p>
          {openable && (
            <button type="button" className="btn btn-sm mt-2" disabled={busy} onClick={onOpen}>
              {OPEN_CONVERSATION}
            </button>
          )}
        </div>
      )}
      {/* why the path has no step for accounts here: an account signs in inside a workspace */}
      {!panel && !workspace && (
        <div className="rounded-lg border border-line bg-panel px-3.5 py-3">
          <h2 className="text-[13.5px] font-medium">{NO_WORKSPACE}</h2>
          <p className="text-[12px] text-muted">
            {detail || "This deployment does not offer a workspace to this account."} Linked sessions work without
            one.
          </p>
        </div>
      )}
      {!panel && workspace && (
        <>
          <Group>A new session</Group>
          {accounts === null && (accountsUnread ? (
            <p role="alert" className="px-1 text-[12px] text-muted">
              Your accounts could not be read just now: {accountsUnread}
            </p>
          ) : (
            <div className="flex justify-center py-3 text-muted">
              <Loader2 size={14} className="animate-spin" aria-label="Reading your accounts" />
            </div>
          ))}
          {accounts?.map((a) => {
            const on = choice?.kind === "account" && choice.account === a.account;
            return (
              <button key={a.account} type="button" role="radio" aria-checked={on}
                className={`${ROW} ${on ? "border-accent/50 bg-accent/[0.05]" : "border-line bg-panel hover:bg-hover"}`}
                onClick={() => choose({ kind: "account", account: a.account })}>
                <Dot on={on} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">Start one now</span>
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <AgentBadge kind="claude" size={14} /> <span className="truncate">Claude Code &middot; <bdi>{nameOf(a)}</bdi></span>
                  </span>
                </span>
              </button>
            );
          })}
          {accounts !== null && accounts.length === 0 && (
            <div className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3.5 py-3 text-[12.5px] text-fg-dim">
              <span className="min-w-0 flex-1">{NO_ACCOUNT_YET}</span>
              {/* not while an act of this step is under way: the step that made it says how it ended. Nor once
                  the step has kept something: the Manager is set then, and that press would open its conversation,
                  not step 1 */}
              {onBack && !kept && (
                <button className="btn btn-sm flex-none" disabled={busy} onClick={onBack}>Sign one in</button>
              )}
            </div>
          )}
        </>
      )}
      {!panel && <Group>A running session</Group>}
      {panel ? null : here && !listing ? (
        <button type="button" className={`${ROW} border-line bg-panel hover:bg-hover`} onClick={() => setListing(true)}>
          <span className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-raised text-fg-dim">
            <Laptop size={15} aria-hidden />
          </span>
          <span className="min-w-0 flex-1 text-[13.5px] font-medium">Choose a linked session</span>
          <ChevronRight size={16} className="flex-none text-muted" aria-hidden />
        </button>
      ) : here ? (
        <>
          {unread && <p className="px-1 text-[12px] text-muted">The linked sessions could not be read just now: {unread}</p>}
          {offer?.links.map((l) => {
            const on = choice?.kind === "link" && choice.link === l.id;
            const heard = l.last_heard_at ? `heard ${dayTime(l.last_heard_at)}` : "not heard from yet";
            const how = `${rowId}how-${l.id}`;
            const note = `${rowId}note-${l.id}`;
            const tone = on ? "border-accent/50 bg-accent/[0.05]" : "border-line bg-panel";
            return (
              <div key={l.id} className={`${ROW} flex-wrap gap-y-0.5 ${tone}`}>
                <button type="button" role="radio" aria-checked={on} disabled={!l.offered} aria-label={l.name}
                  aria-describedby={l.notice ? `${how} ${note}` : how}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60"
                  onClick={() => choose({ kind: "link", link: l.id })}>
                  <Dot on={on} />
                  <span className="min-w-0 flex-1">
                    <bdi className="block truncate text-[13.5px] font-medium">{l.name}</bdi>
                    <span id={how} className="flex items-start gap-1.5 text-[12px] text-muted">
                      {l.kind === "cloud" ? <Cloud size={13} className="mt-0.5 flex-none" aria-hidden />
                        : <Laptop size={13} className="mt-0.5 flex-none" aria-hidden />}
                      <span>
                        {l.kind} &middot; {heard}{l.silent ? " \u00b7 silent: not offered" : ""}
                      </span>
                    </span>
                  </span>
                </button>
                {/* the session's own notice, whole: the app serves it with no cut, and the page makes none. A line of
                    the row beside the radio, and the radio's description: inside a control named by a label of its
                    own it would be in sight and yet handed to no screen reader.
                    A press on it chooses its session, as a press anywhere on the row's card does */}
                {l.notice && (
                  <p id={note} className={`${NOTE} ${l.offered ? "cursor-pointer" : "opacity-60"}`}
                    onClick={l.offered ? () => choose({ kind: "link", link: l.id }) : undefined}>
                    {l.notice}
                  </p>
                )}
              </div>
            );
          })}
          {offer && offer.links.length === 0 && (
            <p className="px-1 text-[12.5px] text-muted">No session is linked to the ADE yet.</p>
          )}
          {onLink && (
            <div className={`${ROW} border-line bg-panel`}>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onLink}>
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-raised text-fg-dim">
                  <Terminal size={15} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-[13.5px] font-medium">Link another session</span>
                <ChevronRight size={16} className="flex-none text-muted" aria-hidden />
              </button>
              <InfoButton label="More about linking a session" title="Linking a session">
                <p>{HOW_LINKED_WORDS}</p>
              </InfoButton>
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3.5 py-3">
          <span className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-raised text-fg-dim">
            <Globe size={15} aria-hidden />
          </span>
          <span className="min-w-0 flex-1 text-[12.5px] text-fg-dim">
            {place === "browser" ? CHOICE_SIGNED_ELSEWHERE() : place === "mac" ? NOT_ON_THIS_MAC : IN_A_BROWSER}
          </span>
          <InfoButton label="More about a running session" title="A running session as the Manager">
            <p>{LINKED_WORDS}</p>
            <p>{HOW_LINKED_WORDS}</p>
          </InfoButton>
          {place === "app" && (
            <a className="btn btn-sm flex-none" href={`${server()}/app/`} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={12} /> Open
            </a>
          )}
        </div>
      )}
    </StepFrame>
  );
}
