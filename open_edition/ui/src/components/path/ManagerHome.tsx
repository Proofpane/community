// The Manager's home: the main view where no session is open. Until a Manager is set, the path's steps: step 1, the
// accounts, where the deployment gives the account a workspace, then step 2, the Manager; where it gives none, step
// 2 alone, since no account signs in without a workspace and a running session needs none (the design's question 17,
// as ruled). Once one is set, its conversation (the path's step 3, and every day after). Which of the two shows is
// read from the Manager's view (managerView.ts): a Manager is set once it has an account or a linked session holds
// its role. One thing beside the view keeps step 2 in the conversation's place: an act of the step under way, one
// that kept something before turning the Manager on was refused, or one that got no answer (`held`, below).
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { managerSet, readManager, useManager } from "../../managerView";
import { ManagerTalk } from "./ManagerTalk";
import { STEPS_NO_WORKSPACE } from "./parts";
import { StepAccounts } from "./StepAccounts";
import { StepManager, type Hold } from "./StepManager";

/** A read of the view failed after one landed: what the home shows is from before, and it says so, with Retry. */
export const FROM_BEFORE = "What is shown here may be from before. It could not be read just now:";

export function ManagerHome({
  offered, detail, waiting, repository, onApprovals, onOpenSession, known, waitingSessions, onControl, onLink,
  onSwitches, onRepository, again = 0,
}: {
  /** whether the deployment gives the account a workspace, and its own words where it gives none */
  offered: boolean;
  detail?: string;
  /** the one count of what waits (waits.ts), and the one list */
  waiting: number;
  onApprovals: () => void;
  /** a repository is needed, and the way to add one */
  repository?: boolean;
  onRepository?: () => void;
  onOpenSession?: (id: string) => void;
  known?: (id: string) => boolean;
  /** the sessions that wait for the person, by their own word (waits.ts) */
  waitingSessions?: Set<string>;
  /** to the control view */
  onControl?: () => void;
  /** Open Linked sessions on linking a session */
  onLink?: () => void;
  /** the Manager's switches, behind its name in the bar */
  onSwitches?: () => void;
  /** counts the presses that ask for the Manager's home (the list's The Manager, the palette's, a notice's link):
   *  each lets a kept step go, one kept by a refusal or by an act with no answer */
  again?: number;
}) {
  const view = useManager((s) => s.view);
  const ready = useManager((s) => s.ready);
  // the step the person is on, of the two before a Manager is set; a Manager set leaves the path
  const [step, setStep] = useState<1 | 2>(1);
  // whether step 1 was done on the way to step 2, or passed by its line for a running session
  const [passed, setPassed] = useState(false);
  const error = useManager((s) => s.error);
  const none = useManager((s) => s.none);
  // Step 2 is kept while an act of it is under way ("acting": the view may show a Manager set before the act has
  // ended, and the step's word of how it ended would go with the step), and after one that kept something (an
  // account, a holder) before turning the Manager on was refused ("kept"): the view then shows a Manager that is
  // set, and the conversation would say only that it is off. An act that got no answer keeps the step the same
  // way, for its word, whether or not anything is known to be kept. A kept step is let go by a press of it that goes
  // through, by its own way to the conversation, by a press that asks for the Manager's home (`again`: the list's
  // button, a notice's link), and by itself once the view shows the Manager on (turned on from its switches, its
  // panel or another device)
  const [held, setHeld] = useState<Hold>(null);
  const on = view?.controller?.state === "on";
  useEffect(() => { if (held === "kept" && on) setHeld(null); }, [held, on]);
  useEffect(() => { setHeld((h) => (h === "kept" ? null : h)); }, [again]);
  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Loader2 size={16} className="animate-spin" aria-label="Reading the Manager" />
      </div>
    );
  }
  // a read that failed with nothing read is said here, never left as an empty home: the next summary tries again by
  // itself, and Retry at once
  if (view === null && !none && error) return <Unread error={error} />;
  const body = view && managerSet(view) && !held ? (
    <ManagerTalk view={view} waiting={waiting} repository={repository} onRepository={onRepository}
      onApprovals={onApprovals} onOpenSession={onOpenSession} known={known} waitingSessions={waitingSessions}
      onControl={onControl}
      onSwitches={onSwitches} under={view !== null && error !== null} />
  ) : !offered ? (
    <StepManager at={1} steps={STEPS_NO_WORKSPACE} workspace={false} detail={detail} onLink={onLink}
      onHold={setHeld} onSet={() => setHeld(null)} onOpen={() => setHeld(null)} />
  ) : step === 1 ? (
    <StepAccounts onContinue={() => { setPassed(false); setStep(2); }}
      onRunning={() => { setPassed(true); setStep(2); }} />
  ) : (
    <StepManager at={2} passed={passed ? [1] : []} workspace onBack={() => { setHeld(null); setStep(1); }}
      onLink={onLink} onHold={setHeld} onSet={() => setHeld(null)} onOpen={() => setHeld(null)} />
  );
  // A read that failed after one landed leaves the view that was read: the home says that what it shows is from
  // before, with Retry, and the word goes as a newer view lands (each summary asks by itself meanwhile). The frame
  // around the body is the same with the word and without it, so that a step or a conversation under way is never
  // drawn anew, its own state lost, as the word comes or goes
  return (
    <div className="flex h-full flex-col">
      {view !== null && error !== null && <Before error={error} />}
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}

/** The word over a view from before: why it could not be read again, in the app's words, and Retry. */
function Before({ error }: { error: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div role="status" aria-label="What is shown may be from before"
      className="flex flex-none items-center gap-2.5 border-b border-wait/30 bg-wait/[0.07] px-4 py-1.5 text-[12.5px] text-fg">
      <span className="min-w-0 flex-1">{FROM_BEFORE} {error}</span>
      <button type="button" className="btn btn-sm flex-none" disabled={busy}
        onClick={() => { setBusy(true); void readManager().finally(() => setBusy(false)); }}>
        {busy ? <Loader2 size={12} className="animate-spin" /> : null} Retry
      </button>
    </div>
  );
}

/** The Manager's view could not be read, and none was read before: said, with what the app answered, and Retry. */
function Unread({ error }: { error: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="flex h-full items-center justify-center bg-bg px-6" aria-label="The Manager could not be read">
      <div className="max-w-[420px] space-y-3 text-center">
        <p role="alert" className="text-[13.5px] text-fg-dim">The Manager could not be read just now: {error}</p>
        <button type="button" className="btn btn-primary" disabled={busy}
          onClick={() => { setBusy(true); void readManager().finally(() => setBusy(false)); }}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null} Retry
        </button>
      </div>
    </section>
  );
}
