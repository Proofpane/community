// The path's step 3, and the app's main view from then on: the Manager's conversation. What the person types goes
// to the Manager as talk (ControllerApi.sendTalk, 4.343's design, section 3.2): kept word for word, read by the
// Manager, which files goals from whole paragraphs of it as topics, and never an instruction until it is a goal; to
// a linked session that holds the role, a goal the person signs, as before (the app refuses talk then). In it, by
// time: the person's own messages, goals and decisions, the Manager's questions (a model's words, marked, answered
// where they stand), and what was observed of the Manager's work in the app's own words (a goal planned into
// sub-goals, a go it waits for, a task ended with its checks, a sub-goal closed). Talk is not in the view: the
// conversation reads it itself (talkRead.ts). Beside it on a computer, above it on a phone: one line for each lane, a lane being a session
// the Manager started for a task. A lane's line is its state as observed, then the task as the Manager wrote it,
// which is a model's words and drawn in italics, or its repository and branch where it has none; opened, the task
// stands whole under the app's own mark. Nothing of a lane's own words is in the list. What waits for the person is
// counted once, in the bar (waits.ts), and said here by that count, which opens the one list.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Bell, Bot, ChevronRight, Fingerprint, Loader2, Terminal, X } from "lucide-react";
import {
  ControllerApi, type ControllerView, type Decision, type Protected, type Question, type Request, type Requirement,
  type Talk, type Task,
} from "../../controller";
import { EFFORT_NAMES, MODEL_NAMES } from "../../chatSettings";
import { actOnManager, type Run } from "../../managerView";
import { signsHere } from "../../passkey";
import { agentOfProgram, useOffline, useStore, workspaceRuns } from "../../store";
import { workspaceWords } from "../../workspaceWords";
import { useMedia } from "../../useMedia";
import { dayTime, full, near } from "../../when";
import { AgentBadge } from "../bits";
import {
  ACTIVITY_WORDS, ChecksForm, Cleaned, GOAL_SIGNED_ELSEWHERE, goalReviewWords, HOLD_ENDED_GOAL_WORDS, outcomeWords,
  QuestionRow, REQUEST_CHARS, SIGNED_GOAL_WORDS, TASK_STATE_WORDS, useSignedGoal, type CheckDraft,
} from "../ControllerPanel";
import { InfoButton } from "./parts";
import { useTalk } from "./talkRead";

// a blank text shows as a dash, so that its row is not read as missing (as the panel shows it)
const DASH = "\u2014";
const ENDED: Task["state"][] = ["done", "failed", "stopped"];
// how many goals, and how many decisions, the Manager's view holds at most (the app's LISTED, ade/controller.py)
const WINDOW = 20;
const firstLine = (text: string) => text.trim().split("\n")[0].trim();

// ---- the lanes --------------------------------------------------------------------------------------------------

export interface Lane { task: Task; requirement: Requirement | null }

/** The lanes the list shows: each session the Manager started that has not ended, and the ended ones of a sub-goal
 *  still open (its checks' outcome is then what the person reads); those under no sub-goal last. A sub-goal that is
 *  closed keeps its ended tasks in the conversation, not here. */
export function lanesOf(view: ControllerView): Lane[] {
  const out: Lane[] = [];
  for (const r of view.requirements) {
    for (const t of r.tasks) if (!ENDED.includes(t.state) || r.state === "open") out.push({ task: t, requirement: r });
  }
  for (const t of view.other_sessions) if (!ENDED.includes(t.state)) out.push({ task: t, requirement: null });
  return out;
}

/** A lane's state in the list's words. A task's own states are the workspace's (the panel's words for them), where
 *  "waiting" is a session stopped at its account's limit until the limit resets, never one that waits for the
 *  person: a session that waits on its owner is "idle" to the workspace's controller, and says that it waits by its
 *  own hooks, on its own record. So `waits` (its session is among those that wait for the person: waits.ts's
 *  sessionsWaiting, what the one count takes) is what makes a lane "Waits for you". Observed, never a model's word. */
export function laneState(t: Task, waits = false): string {
  if (waits && !ENDED.includes(t.state)) return "Waits for you";
  if (t.state === "waiting") {
    return t.waits_until ? `Waiting for its account's reset, ${near(t.waits_until)}` : "Waiting for its account's reset";
  }
  return TASK_STATE_WORDS[t.state];
}
/** What was observed of a lane's checks, in a few words; null where none ran. */
export function laneChecks(t: Task): string | null {
  if (t.checks) return t.checks.passed ? "its checks passed" : "its checks failed";
  return t.checking ? "its checks are queued or running" : null;
}

const DOT: Record<Task["state"], string> = {
  starting: "bg-run animate-pulse-dot", working: "bg-run animate-pulse-dot", running: "bg-run animate-pulse-dot",
  waiting: "bg-line-strong", idle: "bg-line-strong", done: "bg-done", failed: "bg-fail", stopped: "bg-line-strong",
};

function LaneLine({ lane, waits, onOpen }: { lane: Lane; waits: boolean; onOpen: () => void }) {
  const t = lane.task;
  const state = laneState(t, waits);
  const checks = laneChecks(t);
  const where = [t.repo, t.branch].filter(Boolean).join(" \u00b7 ");
  // the button is named for its state and its act, and a control named by a label of its own hands its content to
  // no screen reader: the line (the task, a report's mark, "outside its bounds", its checks) is its description
  const words = useId();
  return (
    <li>
      <button type="button" onClick={onOpen} aria-label={`${state}: open this lane`} aria-describedby={words}
        className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:bg-hover ${waits ? "border border-wait/40 bg-wait/[0.07]" : ""}`}>
        <span aria-hidden className={`dot ${waits ? "bg-wait" : DOT[t.state]}`} />
        <AgentBadge kind={agentOfProgram(t.program || "claude")} size={18} />
        <span id={words} data-lane-words
          className={`min-w-0 flex-1 truncate text-[12.5px] ${waits ? "text-fg" : "text-muted"}`}>
          <span className="font-medium text-fg">{state}</span>
          {/* a linked Manager's own task: its state is that session's report, not the workspace's view */}
          {t.reported_by ? " (its own report)" : ""}
          {/* a start outside the bounds the person set */}
          {t.flag ? <span className="text-wait">{" \u00b7 outside its bounds"}</span> : null}
          {" \u00b7 "}
          {/* the task as the Manager wrote it: a model's words, in italics; where it wrote none, what was observed */}
          {t.text ? <i>{firstLine(t.text.text) || DASH}</i> : <span className="font-mono text-[11.5px]">{where || DASH}</span>}
          {checks ? ` \u00b7 ${checks}` : ""}
        </span>
        <ChevronRight size={14} className="flex-none text-faint" aria-hidden />
      </button>
    </li>
  );
}

/** A lane opened from its line: the task as the Manager wrote it, whole, under the app's own mark; what the
 *  workspace observed of it; and the way into its session. Nothing here is asked of the person. */
function LaneOpen({ lane, waits, phone, onClose, onOpenSession }: {
  lane: Lane; waits: boolean; phone: boolean; onClose: () => void; onOpenSession?: (id: string) => void;
}) {
  const t = lane.task;
  const box = useRef<HTMLDivElement>(null);
  // the keyboard goes to the lane once, as it opens, never again at a later drawing (the shell draws again at each
  // read): what the person types beside an open lane stays where they type it. Escape closes the lane only where
  // it is on top: under a dialog opened since, or an i opened in it (which takes the key itself), it stays
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const layers = document.querySelectorAll('[role="dialog"][aria-modal="true"], [cmdk-root]');
      const top = layers[layers.length - 1];
      if (!top || top.contains(box.current)) close.current();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const made = [t.model ? MODEL_NAMES[t.model] || t.model : null, t.effort ? EFFORT_NAMES[t.effort] || t.effort : null]
    .filter(Boolean).join(" \u00b7 ");
  const row = (name: string, value: ReactNode) => (
    <div className="flex items-start gap-3 border-t border-line px-3.5 py-2 first:border-t-0">
      <span className="w-[76px] flex-none text-[11.5px] text-faint">{name}</span>
      <span className="min-w-0 flex-1 break-words">{value}</span>
    </div>
  );
  const body = (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="false" aria-label="A lane"
      className={phone ? "safe-margin mb-0 max-h-[88%] w-full space-y-3 overflow-y-auto rounded-t-2xl border-t border-line-strong bg-panel px-5 pt-3 pb-[max(1.25rem,var(--safe-bottom))] outline-none"
        : "absolute bottom-0 right-0 top-0 z-30 w-[360px] space-y-3 overflow-y-auto border-l border-line-strong bg-panel p-4 shadow-2xl shadow-black/60 outline-none"}>
      <div className="flex items-center gap-2.5">
        <span aria-hidden className={`dot ${DOT[t.state]}`} />
        <AgentBadge kind={agentOfProgram(t.program || "claude")} size={20} />
        <span className="min-w-0 flex-1 text-[14px] font-semibold">{laneState(t, waits)}</span>
        <button type="button" className="icon-btn flex-none" aria-label="Close the lane" onClick={onClose}><X size={16} /></button>
      </div>
      {t.text ? (
        <div>
          <div className="text-[10.5px] text-faint">
            a model's words (the task, as its manager wrote it)
            <Cleaned cut={t.text.cut} removed={t.text.hidden_removed} />
          </div>
          <p className="whitespace-pre-wrap break-words text-[13px] italic text-fg-dim">{t.text.text.trim() || DASH}</p>
        </div>
      ) : lane.requirement ? (
        <div>
          <div className="text-[10.5px] text-faint">
            a model's words (its sub-goal's title)
            <Cleaned cut={lane.requirement.title.cut} removed={lane.requirement.title.hidden_removed} />
          </div>
          <p className="whitespace-pre-wrap break-words text-[13px] italic text-fg-dim">
            {lane.requirement.title.text.trim() || DASH}
          </p>
        </div>
      ) : null}
      <div className="rounded-lg border border-line bg-bg text-[12.5px]"
        aria-label={t.reported_by ? "What its session reported" : "What the workspace observed"}>
        {row("Started", <span title={full(t.started_at)}>{near(t.started_at)}</span>)}
        {t.repo && row("Repository", <span className="font-mono text-[12px]">{t.repo}</span>)}
        {t.branch && row("Branch", <span className="font-mono text-[12px]">{t.branch}</span>)}
        {made && row("Runs on", made)}
        {row("Checks", t.checks ? (
          <span>
            {t.checks.passed ? "Passed" : "Failed"} at round {t.checks.round}
            <span className="block text-[11.5px] text-muted">
              {t.checks.results.map((r) => `check ${r.id}: ${outcomeWords(r)}`).join("; ")}
            </span>
          </span>
        ) : <span className="text-muted">{t.checking ? "queued or running" : "none run yet"}</span>)}
        {t.why && row("Ended", <span className="text-fail">{t.why}</span>)}
        {t.flag && row("Bounds", <span className="text-wait">Outside its bounds: {t.flag}</span>)}
        {t.reported_by && row("Report", "A linked session's own report, from its own machine: not the workspace's.")}
      </div>
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <span className="min-w-0 flex-1">To change it, tell the Manager.</span>
        <InfoButton label="More about changing a lane" title="Changing a lane">
          <p>
            A lane is a session the Manager started for a task. The Manager starts, continues and stops it; what
            you type goes to the Manager.
          </p>
          <p>
            Its session is yours to open and read. Hold, Close and its checks' output are in the control view,
            under its sub-goal.
          </p>
        </InfoButton>
      </div>
      {t.session && onOpenSession && (
        <button className="btn h-10 w-full justify-center" onClick={() => { onOpenSession(t.session!); onClose(); }}>
          <Terminal size={14} /> Open its session
        </button>
      )}
    </div>
  );
  if (!phone) return body;
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/55" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {body}
    </div>
  );
}

// ---- the conversation -------------------------------------------------------------------------------------------

type Entry =
  | { kind: "talk"; at: number; key: string; talk: Talk }
  | { kind: "goal"; at: number; key: string; request: Request }
  | { kind: "planned"; at: number; key: string; request: Request; planned: Requirement[] }
  | { kind: "question"; at: number; key: string; question: Question }
  | { kind: "decision"; at: number; key: string; decision: Decision }
  | { kind: "ended"; at: number; key: string; task: Task }
  | { kind: "closed"; at: number; key: string; requirement: Requirement };

/** The conversation's entries, oldest first: each with the time the app gives it. Two at one time keep this order:
 *  a message of the person's talk, a goal, what was planned from it, a question, a decision, a task's end, a
 *  sub-goal's close. */
export function entriesOf(view: ControllerView, talk: Talk[] = []): Entry[] {
  const out: Entry[] = [];
  for (const m of talk) out.push({ kind: "talk", at: m.at, key: `m-${m.n}`, talk: m });
  for (const request of view.requests) {
    out.push({ kind: "goal", at: request.at, key: `g-${request.id}`, request });
    const planned = view.requirements.filter((r) => r.request.id === request.id);
    if (planned.length > 0) {
      out.push({ kind: "planned", at: Math.min(...planned.map((r) => r.planned_at)), key: `p-${request.id}`, request,
        planned });
    }
  }
  for (const question of view.questions) {
    out.push({ kind: "question", at: question.asked_at, key: `q-${question.id}`, question });
  }
  for (const decision of view.decisions) {
    out.push({ kind: "decision", at: decision.at, key: `d-${decision.id}`, decision });
  }
  for (const r of view.requirements) {
    for (const t of r.tasks) {
      if (ENDED.includes(t.state) && t.ended_at) out.push({ kind: "ended", at: t.ended_at, key: `t-${t.id}`, task: t });
    }
    if (r.state !== "open" && r.closed_at) {
      out.push({ kind: "closed", at: r.closed_at, key: `c-${r.id}`, requirement: r });
    }
  }
  for (const t of view.other_sessions) {
    if (ENDED.includes(t.state) && t.ended_at) out.push({ kind: "ended", at: t.ended_at, key: `t-${t.id}`, task: t });
  }
  const order = ["talk", "goal", "planned", "question", "decision", "ended", "closed"];
  return out.sort((a, b) => a.at - b.at || order.indexOf(a.kind) - order.indexOf(b.kind) || a.key.localeCompare(b.key));
}

const Mine = ({ whose, at, children, after }: { whose: string; at: number; children: ReactNode; after?: ReactNode }) => (
  <li className="ml-auto max-w-[85%]">
    <div className="mb-0.5 text-right text-[10.5px] text-faint" title={full(at)}>{whose}, {near(at)}</div>
    <div className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-[13.5px] leading-relaxed text-primary-ink">
      {children}
    </div>
    {after}
  </li>
);
/** What stands on the Manager's side: `whose` says whether it is a model's words or what the app observed. */
const Theirs = ({ whose, at, children }: { whose: string; at: number; children: ReactNode }) => (
  <li className="flex max-w-[92%] gap-2.5">
    <span aria-hidden className="mt-4 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-accent/10 text-accent">
      <Bot size={15} />
    </span>
    <div className="min-w-0 flex-1">
      <div className="mb-0.5 text-[10.5px] text-faint" title={full(at)}>{whose}, {near(at)}</div>
      <div className="rounded-2xl rounded-tl-md border border-line bg-panel px-3.5 py-2.5 text-[13px] leading-relaxed text-fg">
        {children}
      </div>
    </div>
  </li>
);
const OBSERVED = "observed";
// a linked Manager's task: its state and its end are that session's own word, from its own machine
const REPORTED = "a linked session's own report";

/** What was observed of a goal's plan, in one sentence: how many sub-goals, and that they wait for the go where
 *  they do, with the go. Their titles, which are a model's words, wait behind "Show them", marked as such. */
function Planned({ e, busy, run }: { e: Extract<Entry, { kind: "planned" }>; busy: boolean; run: Run }) {
  const [shown, setShown] = useState(false);
  const n = e.planned.length;
  const waiting = e.planned.filter((r) => r.waits_for_go);
  const rest = e.planned.filter((r) => !r.waits_for_go);
  const title = (r: Requirement) => (
    <li key={r.id} className="break-words">
      <i>{r.title.text.trim() || DASH}</i><Cleaned cut={r.title.cut} removed={r.title.hidden_removed} />
      <span className="text-muted">
        {" \u00b7 "}{r.waits_for_go ? "waiting for your go" : ACTIVITY_WORDS[r.activity] || r.activity}
      </span>
    </li>
  );
  const MARK = <div className="mt-1 text-[10.5px] text-faint">a model's words (the titles)</div>;
  return (
    <Theirs whose={OBSERVED} at={e.at}>
      Goal {e.request.n} is planned into {n} {n === 1 ? "sub-goal" : "sub-goals"}
      {waiting.length > 0 ? (waiting.length === n ? ", waiting for your go." : `, ${waiting.length} of them waiting for your go.`) : "."}
      {/* what a go covers is never behind a press: the sub-goals that wait stand with the go */}
      {waiting.length > 0 && <>{MARK}<ul className="space-y-0.5">{waiting.map(title)}</ul></>}
      {rest.length > 0 && (
        <>
          {" "}
          <button type="button" className="text-muted underline underline-offset-2 hover:text-fg" aria-expanded={shown}
            onClick={() => setShown(!shown)}>
            {shown ? "Hide them" : waiting.length > 0 ? "Show the others" : "Show them"}
          </button>
          {shown && <>{MARK}<ul className="space-y-0.5">{rest.map(title)}</ul></>}
        </>
      )}
      {waiting.length > 0 && (
        <div className="mt-2">
          <button className="btn btn-sm btn-primary" disabled={busy}
            onClick={() => void run(() => ControllerApi.go(e.request.id))}>
            Give the go
          </button>
        </div>
      )}
    </Theirs>
  );
}

// a removal's reach, said at its press in one short line (4.343's design, section 3.2); the rest behind its i
export const REMOVE_LINE = "Its words leave the app and the workspace's talk; the workspace's record of the Manager's acts, "
  + "a chat that read it and a goal filed from it keep them.";
export const SPOILED_WORDS = "Held: its words no longer match what was sent.";
export const NOT_REACHED = "not yet with the workspace";
// a talk round's failure, said once above the box (cold read 2's finding 3): a workspace that answers with no talk route
// is asked again at a later sync, up to TALK_NO_ROUTE_FOR (600 s) after, a wait the app's process holds, so an app
// started again asks at its next sync (cold read 4's finding 8); any other failure in the app's words
export const OLD_IMAGE = "Your messages wait in the app: the workspace answered with no talk route, as an image from "
  + "before talk does. The app asks it again at a later sync, waiting up to ten minutes.";
export const notReached = (why: string) => `Your messages have not reached the workspace yet: ${why.replace(/\.$/, "")}.`;

/** A message of the person's talk, as their words: removed, its number and that it was; spoiled (its words no longer
 *  give its digest), held, its one press Remove; else its words, the goals filed from it, and Remove, which asks
 *  once, saying what a removal reaches. */
function TalkRow({ m, busy, remove }: { m: Talk; busy: boolean; remove: (n: number) => void }) {
  const [asking, setAsking] = useState(false);
  const whose = `your words (message ${m.n})`;
  if (m.text === null) {
    return (
      <Mine whose={whose} at={m.at}>
        <span className="opacity-80">Removed{m.removed_at ? ` ${dayTime(m.removed_at)}` : ""}.</span>
      </Mine>
    );
  }
  const filed = m.topics.length === 0 ? null
    : `filed as ${m.topics.length === 1 ? "goal" : "goals"} ${m.topics.join(", ")}`;
  // the message's state as the app knows it: the workspace said it holds it, or it has not reached it yet
  const state = m.held || m.spoiled ? null : NOT_REACHED;
  const after = (
    <div className="mt-1 space-y-1 text-right text-[11.5px] text-muted">
      {(filed || state || !asking) && (
        <div>
          {state}{state && (filed || !asking) ? " · " : ""}
          {filed}{filed && !asking ? " · " : ""}
          {!asking && (
            <button type="button" className="underline underline-offset-2 hover:text-fg disabled:opacity-50"
              disabled={busy} aria-label={`Remove message ${m.n}`} onClick={() => setAsking(true)}>
              Remove
            </button>
          )}
        </div>
      )}
      {asking && (
        <div role="group" aria-label={`Removing message ${m.n}`}
          className="space-y-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-left text-[12px] text-fg-dim">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">{REMOVE_LINE}</span>
            <InfoButton label="More about removing a message" title="Removing a message">
              <p>
                Its number and the digest of its words stay, so that the record of the removal names what went.
              </p>
              <p>
                The workspace lets go of it once the app's talk next reaches it. A chat of the Manager's that read it
                keeps it in its conversation, which the workspace keeps after that chat ends.
              </p>
              <p>A goal filed from it keeps its words, as every goal's are kept, until the account is deleted.</p>
              <p>
                The workspace's record of the Manager's acts keeps the words of each topic it filed from the message,
                kept or refused, among the 2,500 acts it holds past what the app has read, and the paragraphs each plan
                from such a topic took, for as long as the record stands. A record the workspace set aside keeps them
                too, and the message itself where it was set aside before the removal reached the workspace.
              </p>
            </InfoButton>
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn btn-sm" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
            <button className="btn btn-sm btn-primary" disabled={busy}
              onClick={() => { setAsking(false); remove(m.n); }}>
              Remove it
            </button>
          </div>
        </div>
      )}
    </div>
  );
  return (
    <Mine whose={whose} at={m.at} after={after}>
      {m.spoiled ? <span className="opacity-80">{SPOILED_WORDS}</span> : m.text.trim() || DASH}
    </Mine>
  );
}

/** Whose a goal's words are, in fixed words: a goal the Manager filed from the person's talk (a topic), or one their
 *  press made of words they typed in another session, is still their words, and says how it came. */
export function goalWhose(r: Request): string {
  if (!r.topic) return `your words (goal ${r.n})`;
  if (r.topic.kind === "pressed") return `your words (goal ${r.n}, made by your press from another session)`;
  // a topic the Manager filed whose checks the owner's press attached: his press touched it (the fixed list's D15)
  return r.topic.by_press ? `your words (goal ${r.n}, filed by the Manager, with checks your press attached)`
    : `your words (goal ${r.n}, filed by the Manager from your messages)`;
}

const draftsOf = (checks: CheckDraft[], paths: Record<string, string>) => {
  // as the goal box sends them: a row left wholly empty is not sent, and protected paths go one a line for a
  // repository a check names
  const given = checks.filter((c) => c.repo || c.name || c.command);
  const named = new Set(given.map((c) => c.repo));
  const groups: Protected[] = Object.entries(paths).filter(([repo]) => named.has(repo))
    .map(([repo, v]) => ({ repo, paths: v.split("\n").map((x) => x.trim()).filter(Boolean) }))
    .filter((g) => g.paths.length > 0);
  return { given, groups };
};
export const ATTACH_LINE = "The goal is filed again with these checks, after those your page keeps.";

/** A topic not yet planned takes checks by the person's press, in the goal box's form: the app files a new goal of
 *  the same words with them in its place (attach_checks), and the view is read again. */
function AttachChecks({ request, busy, run }: { request: Request; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false);
  const [checks, setChecks] = useState<CheckDraft[]>([{ repo: "", name: "", command: "" }]);
  const [paths, setPaths] = useState<Record<string, string>>({});
  if (!open) {
    return (
      <div className="mt-1 text-right text-[11.5px] text-muted">
        <button type="button" className="underline underline-offset-2 hover:text-fg disabled:opacity-50" disabled={busy}
          onClick={() => setOpen(true)}>
          Attach checks
        </button>
      </div>
    );
  }
  const attach = () => {
    const { given, groups } = draftsOf(checks, paths);
    void run(() => ControllerApi.attachChecks(request.id, given, groups)).then((ok) => { if (ok) setOpen(false); });
  };
  return (
    <div role="group" aria-label={`Checks for goal ${request.n}`}
      className="mt-1 space-y-2 rounded-lg border border-line bg-panel p-2.5 text-left text-[12px] text-fg-dim">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">{ATTACH_LINE}</span>
        <InfoButton label="More about attaching checks" title="Attaching checks">
          <p>
            A goal's words never change, so attaching checks files a new goal of the same words in this one's place,
            and this one is withdrawn.
          </p>
          <p>
            The checks your page keeps for each repository come first, then those you attach. The Manager can
            neither withdraw a goal your press touched nor file another in its place.
          </p>
        </InfoButton>
      </div>
      <ChecksForm checks={checks} setChecks={setChecks} paths={paths} setPaths={setPaths} busy={busy}
        label="Its checks" opened brief />
      <div className="flex justify-end gap-2">
        <button className="btn btn-sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={attach}>Attach</button>
      </div>
    </div>
  );
}

function EntryRow({ e, busy, run, remove, held }: {
  e: Entry; busy: boolean; run: Run; remove: (n: number) => void;
  /** a linked session's hold is kept, live or ended (the app's holder_kept): the app refuses talk and a topic's checks */
  held: boolean;
}) {
  if (e.kind === "talk") return <TalkRow m={e.talk} busy={busy} remove={remove} />;
  if (e.kind === "goal") {
    const r = e.request;
    // a topic waits for checks by the person's press until the Manager plans from it
    const attachable = !!r.topic && !r.withdrawn_at && r.requirements.length === 0 && !held;
    return (
      <Mine whose={goalWhose(r)} at={e.at}
        after={attachable ? <AttachChecks request={r} busy={busy} run={run} /> : undefined}>
        {r.text.trim() || DASH}
        {r.withdrawn_at ? <span className="mt-1 block text-[11.5px] opacity-80">Withdrawn {dayTime(r.withdrawn_at)}</span> : null}
      </Mine>
    );
  }
  if (e.kind === "decision") {
    const d = e.decision;
    const what = d.question ? "answering a question" : d.requirement ? "to a sub-goal's manager alone" : "a decision";
    return <Mine whose={`your words (${what})`} at={e.at}>{d.text.trim() || DASH}</Mine>;
  }
  if (e.kind === "question") {
    return (
      <Theirs whose="the Manager asks" at={e.at}>
        <ul><QuestionRow q={e.question} busy={busy} run={run} bare /></ul>
      </Theirs>
    );
  }
  if (e.kind === "planned") return <Planned e={e} busy={busy} run={run} />;
  if (e.kind === "ended") {
    const t = e.task;
    const checks = laneChecks(t);
    return (
      <Theirs whose={t.reported_by ? REPORTED : OBSERVED} at={e.at}>
        A lane ended: {TASK_STATE_WORDS[t.state]}{checks ? `, ${checks}` : ""}.
        {t.text && <span className="block text-[12.5px] text-muted"><i>{firstLine(t.text.text)}</i></span>}
        {t.why && <span className="block text-[12.5px] text-fail">{t.why}</span>}
      </Theirs>
    );
  }
  const r = e.requirement;
  return (
    <Theirs whose={OBSERVED} at={e.at}>
      A sub-goal of goal {r.request.n} is closed as {r.state}: <i>{r.title.text.trim() || DASH}</i>
    </Theirs>
  );
}

/** The panel's words on a goal to a linked Manager (SIGNED_GOAL_WORDS) as the conversation keeps them in sight: its
 *  two sentences, each whole. The second says what the signature does not cover, which is never behind a press. */
const GOAL_SPLIT = SIGNED_GOAL_WORDS.indexOf(". ") + 1;
export const SIGNED_GOAL_CUTS = [SIGNED_GOAL_WORDS.slice(0, GOAL_SPLIT), SIGNED_GOAL_WORDS.slice(GOAL_SPLIT + 1)];

// what a message is, said at the box in one short line (4.343's design, section 3.2); the rest behind its i
export const TALK_LINE = "What you send goes to the Manager's chat, the newest first as room allows; it files goals "
  + "from it.";

/** The box the person types in: what is sent is talk, a message the Manager reads and files goals from. To a linked
 *  session that holds the role it is a goal, signed with a passkey, reviewed first, as before (the app refuses talk
 *  then); where the page cannot sign, it says where. */
function GoalBox({ view, phone, run, busy, said, onSent }: {
  view: ControllerView; phone: boolean; run: Run; busy: boolean;
  /** why the app refused the last act (a message, a go, an answer): said here, by the box, which is always in sight */
  said: string | null;
  /** a message was taken: the conversation reads its talk again */
  onSent: () => void;
}) {
  const [text, setText] = useState("");
  const holder = view.holder?.live ? view.holder : null;
  // a goal to a linked Manager is reviewed and signed in the panel's own way (one place signs a goal)
  const signed = useSignedGoal(run, holder, () => setText(""));
  const { prepared, signError } = signed;
  const ended = view.holder && !view.holder.live ? view.holder : null;
  const here = signsHere();
  const chars = [...text.trim()].length;
  const off = busy || !text.trim() || chars > REQUEST_CHARS;
  const send = () => {
    if (off || holder || ended) return;
    void run(() => ControllerApi.sendTalk(text.trim())).then((ok) => { if (ok) { setText(""); onSent(); } });
  };
  const review = async () => { if (holder && !off) await signed.review(text); };
  const cannot = ended ? HOLD_ENDED_GOAL_WORDS : holder && !here ? GOAL_SIGNED_ELSEWHERE() : null;
  return (
    <div className="flex-none border-t border-line bg-panel px-3 pt-2.5" style={{ paddingBottom: phone ? "max(0.75rem, var(--safe-bottom))" : "0.75rem" }}>
      {cannot && <p className="mb-2 text-[12px] text-wait">{cannot}</p>}
      {!holder && !ended && (
        <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-muted">
          <span className="min-w-0 flex-1">{TALK_LINE}</span>
          <InfoButton label="More about your messages" title="Your messages">
            <p>
              What you send is kept word for word as a numbered message, and given to the Manager's chat once at the
              most. The Manager files a goal from whole paragraphs of it, and the goal stands here as your words, marked
              as filed by the Manager.
            </p>
            <p>
              A chat that takes its place later (after a restart, or when it starts fresh) is not given again the
              messages an earlier chat was given; when many wait at once, the newest are given and the older only
              counted, never given later.
            </p>
            <p>A goal from the goal box in the control view goes as a goal at once, with its checks.</p>
            <p>
              Each message has its Remove: its words leave the app and the workspace's talk; a chat that read it, a
              goal filed from it and the workspace's record of the Manager's acts keep them.
            </p>
          </InfoButton>
        </div>
      )}
      {holder && here && (
        // before the review and beside it: what the signature covers, and what it does not, is never behind a press
        <div className="mb-2 space-y-0.5 text-[11.5px] text-muted">
          {SIGNED_GOAL_CUTS.map((words) => <p key={words}>{words}</p>)}
        </div>
      )}
      {holder && prepared && (
        // what the passkey signs, whole: never cut
        <div className="mb-2 space-y-2 rounded-lg border border-accent/40 bg-accent/[0.04] px-3 py-2.5" role="group" aria-label="Sign the goal">
          <p className="text-[12.5px]">{goalReviewWords(holder, prepared.p.allow.length > 0)}</p>
          <div className="flex gap-2">
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={signed.signAndSend}>
              <Fingerprint size={13} /> Sign and send
            </button>
            <button className="btn btn-sm" disabled={busy} onClick={signed.drop}>Cancel</button>
          </div>
        </div>
      )}
      {(signError || said) && <p role="alert" className="mb-2 text-[12px] text-fail">{signError || said}</p>}
      <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-bg px-3.5 py-2">
        <textarea rows={1} aria-label={holder ? "Tell the Manager a goal" : "Tell the Manager"}
          placeholder={"Tell the Manager\u2026"} value={text}
          disabled={!!cannot}
          className="max-h-40 min-h-[24px] min-w-0 flex-1 resize-none border-0 bg-transparent py-0.5 text-[14px] outline-none placeholder:text-faint"
          onChange={(e) => { setText(e.target.value); signed.drop(); }}
          onKeyDown={(e) => {
            // Enter sends on a computer, Shift+Enter breaks the line; on a phone the key breaks it and the button sends
            // (keyCode 229 too: in WebKit the Enter that ends a composition says isComposing false)
            if (e.key !== "Enter" || e.shiftKey || phone || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            if (holder) void review(); else send();
          }} />
        <button type="button" aria-label={holder ? "Review the goal" : "Send"}
          title={holder ? "Review the goal" : "Send"} disabled={off || !!cannot || (!!holder && !!prepared)}
          onClick={() => { if (holder) void review(); else send(); }}
          className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-primary text-primary-ink disabled:opacity-40">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowUp size={16} />}
        </button>
      </div>
      {chars > REQUEST_CHARS && <p className="mt-1 text-[11.5px] text-fail">Too long by {chars - REQUEST_CHARS} characters.</p>}
    </div>
  );
}

export function ManagerTalk({
  view, waiting, repository, onApprovals, onOpenSession, known, waitingSessions, onControl, onSwitches, onRepository,
  under,
}: {
  /** whether the home's line stands over the conversation (a read of the view failed after one landed): it takes
   *  its rows from the conversation, whose end is brought back into sight as it comes and as it goes */
  under?: boolean;
  view: ControllerView;
  /** the one count of what waits (waits.ts), and the one list it opens */
  waiting: number;
  onApprovals: () => void;
  /** a repository is needed (waits.ts): said here too, with the way to add one */
  repository?: boolean;
  onRepository?: () => void;
  onOpenSession?: (id: string) => void;
  /** whether the list of sessions holds this session, so that its lane offers the way into it */
  known?: (id: string) => boolean;
  /** the sessions that wait for the person, by their own word (waits.ts's sessionsWaiting) */
  waitingSessions?: Set<string>;
  /** to the control view: every session and its agents */
  onControl?: () => void;
  /** the Manager's switches, behind its name in the bar */
  onSwitches?: () => void;
}) {
  const phone = useMedia("(max-width: 767px)");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const run: Run = async (fn) => {
    setBusy(true);
    try { return await actOnManager(fn, setSaid); } finally { setBusy(false); }
  };
  // the person's talk, which the view does not carry: read when the conversation mounts, at each new view, and after
  // each send and removal (talkRead.ts)
  const messages = useTalk(view);
  const remove = (n: number) => {
    void run(async () => { messages.put(await ControllerApi.removeTalk(n)); }).then((ok) => { if (ok) messages.read(); });
  };
  const lanes = useMemo(() => lanesOf(view), [view]);
  const entries = useMemo(() => entriesOf(view, messages.talk), [view, messages.talk]);
  const lane = opened ? lanes.find((l) => l.task.id === opened) ?? null : null;
  const waits = (t: Task) => !!t.session && !!waitingSessions?.has(t.session);
  // the newest entry in sight as one arrives, as a conversation keeps it
  const end = useRef<HTMLDivElement>(null);
  const count = entries.length;
  // whether the end is in sight, noted as the conversation scrolls: the home's line over it takes a little of its
  // height as it comes and gives it back as it goes, and the end is brought back only where it was in sight
  const atEnd = useRef(true);
  const scrolled = (e: { currentTarget: HTMLElement }) => {
    const el = e.currentTarget;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); atEnd.current = true; }, [count]);
  useEffect(() => { if (atEnd.current) end.current?.scrollIntoView?.({ block: "end" }); }, [under]);
  const c = view.controller;
  const state = c?.state ?? "off";
  // the Manager on an account runs its lanes in the workspace: where that is given and does not run, the conversation
  // says so, with its start, which is the person's press (a linked session that holds the role needs none)
  const ws = useStore((s) => s.ws);
  const offline = useOffline();
  const stopped = !!ws && !!ws.enabled && ws.allowed !== false && !workspaceRuns(ws) && !view.holder?.live;

  const lanesHead = (
    <div className="flex h-10 flex-none items-center gap-2 px-2.5 text-[12px] text-muted">
      <span className="label !text-[10.5px]">Lanes</span>
      <span>{lanes.length === 0 ? "none yet" : `${lanes.length} ${lanes.length === 1 ? "lane" : "lanes"}`}</span>
      <span className="ml-auto flex items-center gap-1.5">
        {waiting > 0 && (
          <button type="button" onClick={onApprovals} aria-label={`${waiting} waiting for you: open the list`}
            className="flex h-7 items-center gap-1.5 rounded-full border border-wait/45 bg-wait/10 px-2.5 text-[12px] font-medium text-wait">
            <Bell size={13} aria-hidden /> Waiting for you
            <span className="rounded-full bg-wait px-1.5 text-[11px] font-semibold text-bg">{waiting}</span>
          </button>
        )}
        <InfoButton label="More about lanes" title="Lanes">
          <p>
            A lane is a session the Manager started for a task. Its line is its state as the workspace observed
            it, then the task as the Manager wrote it, which is a model's words and stands in italics.
          </p>
          <p>A lane of a linked session that is the Manager is that session's own report, and its line says so.</p>
          <p>What waits for you, from a lane or from anywhere else, is counted once and opens in one list.</p>
        </InfoButton>
      </span>
    </div>
  );
  const lanesList = lanes.length > 0 && (
    <ul className="space-y-0.5" aria-label="Lanes">
      {lanes.map((l) => (
        <LaneLine key={l.task.id} lane={l} waits={waits(l.task)} onOpen={() => setOpened(l.task.id)} />
      ))}
    </ul>
  );
  const notices = (
    <>
      {state !== "on" && (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-fg-dim" role="status">
          <span className="min-w-0 flex-1">
            {state === "stopped" ? "The Manager is stopped: it starts and continues nothing until you turn it on."
              : "The Manager is off: it starts nothing new until you turn it on."}
          </span>
          {onSwitches && <button className="btn btn-sm flex-none" onClick={onSwitches}>Its switches</button>}
        </div>
      )}
      {stopped && ws && (
        <div className="flex items-center gap-2 rounded-lg border border-wait/35 bg-wait/[0.07] px-3 py-2 text-[12.5px] text-fg" role="status">
          <span className="min-w-0 flex-1">
            {ws.starting ? workspaceWords(ws).title : `${workspaceWords(ws).title}: the Manager's lanes run in it.`}
          </span>
          <button className="btn btn-sm btn-primary flex-none" disabled={!!ws.starting || offline}
            onClick={() => void useStore.getState().startWorkspace()}>
            {ws.starting ? "Starting" : "Start workspace"}
          </button>
        </div>
      )}
      {c?.account && !c.account_confirmed && (
        <p className="rounded-lg border border-wait/35 bg-wait/[0.07] px-3 py-2 text-[12.5px] text-wait" role="status">
          The Manager's account is no longer confirmed as your own: confirm it in Connections, or it cannot start
          sessions.
        </p>
      )}
      {repository && (
        <div className="flex items-center gap-2 rounded-lg border border-wait/35 bg-wait/[0.07] px-3 py-2 text-[12.5px] text-fg" role="status">
          <span className="min-w-0 flex-1">A lane works in a repository, and your workspace has none yet.</span>
          {onRepository && <button className="btn btn-sm btn-primary flex-none" onClick={onRepository}>Add a repository</button>}
        </div>
      )}
    </>
  );
  // the view holds the newest goals and decisions (twenty of each), not all: where either is full, the head says
  // where the older ones are
  // each part that scrolls below is `relative`: it holds what it scrolls, an absolutely positioned line among it (one
  // read out for a screen reader), which would else be held by the page's body and make the document itself scroll
  const full = view.requests.length >= WINDOW || view.decisions.length >= WINDOW;
  const talk = (
    <ol className="space-y-3" aria-label="The conversation">
      {full && (
        <li className="text-center text-[11.5px] text-faint">
          The newest are shown. What is older is in the control view, under the Manager's log.
        </li>
      )}
      {messages.more && (
        <li className="text-center text-[11.5px]">
          <button type="button" className="text-muted underline underline-offset-2 hover:text-fg" onClick={messages.older}>
            Show older messages
          </button>
        </li>
      )}
      {entries.length === 0 && !messages.failed && (
        <li className="py-8 text-center text-[13px] text-muted">
          Tell the Manager what you want done. It plans it and runs it in lanes.
        </li>
      )}
      {/* a hold kept, live or ended, as the app's holder_kept reads it: the app refuses a topic's checks then */}
      {entries.map((e) => <EntryRow key={e.key} e={e} busy={busy} run={run} remove={remove} held={!!view.holder} />)}
      {messages.delivery && (
        <li role="status" className="flex items-start justify-center gap-2 text-[12px] text-wait">
          <span className="min-w-0">
            {messages.delivery.no_route ? OLD_IMAGE : notReached(messages.delivery.error)}
          </span>
          <InfoButton label="More about your messages' delivery" title="Your messages' delivery">
            <p>
              The app keeps each message and sends it again at later syncs until the workspace says it holds it, as
              many at a time as fit in one round; after a workspace answers that it has no talk route, it waits up to
              ten minutes before it tries again. A message held for your press is not sent.
            </p>
            <p>A hosted workspace takes a new image only when it next starts.</p>
          </InfoButton>
        </li>
      )}
      {messages.failed && (
        // what was shown stays; where nothing was, this line stands alone
        <li role="status" className="flex items-center justify-center gap-2 text-[12px] text-wait">
          <span className="min-w-0">{messages.failed}</span>
          <button type="button" className="btn btn-sm flex-none" onClick={messages.retry}>Retry</button>
        </li>
      )}
    </ol>
  );
  const opener = lane && (
    <LaneOpen lane={lane} waits={waits(lane.task)} phone={phone} onClose={() => setOpened(null)}
      onOpenSession={lane.task.session && known?.(lane.task.session) ? onOpenSession : undefined} />
  );

  if (phone) {
    return (
      <section className="flex h-full flex-col bg-bg" aria-label="The Manager's conversation">
        <div className="flex-none border-b border-line bg-panel/60 px-2 py-1">
          {lanesHead}
          {lanesList && <div className="relative max-h-[34vh] overflow-y-auto pb-1">{lanesList}</div>}
        </div>
        <div className="relative min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4" onScroll={scrolled}>
          {notices}{talk}<div ref={end} />
        </div>
        <GoalBox view={view} phone run={run} busy={busy} said={said} onSent={messages.read} />
        {opener}
      </section>
    );
  }
  return (
    <section className="relative flex h-full bg-bg" aria-label="The Manager's conversation">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 overflow-y-auto" onScroll={scrolled}>
          <div className="mx-auto max-w-[720px] space-y-3 px-6 py-6">{notices}{talk}<div ref={end} /></div>
        </div>
        <div className="mx-auto w-full max-w-[720px]"><GoalBox view={view} phone={false} run={run} busy={busy} said={said} onSent={messages.read} /></div>
      </div>
      <aside className="flex w-[320px] flex-none flex-col border-l border-line bg-panel/60" aria-label="The lanes">
        <div className="border-b border-line px-1.5">{lanesHead}</div>
        <div className="relative min-h-0 flex-1 overflow-y-auto p-2">{lanesList}</div>
        {onControl && (
          <button type="button" onClick={onControl}
            className="flex items-center gap-1 border-t border-line px-4 py-2.5 text-left text-[12px] text-muted hover:text-fg">
            Every session and its agents <ChevronRight size={12} aria-hidden />
          </button>
        )}
      </aside>
      {opener}
    </section>
  );
}
