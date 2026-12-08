// The path's step 1: sign in the accounts the work may use. The person's own program accounts as Connections has
// them (Claude Code's and Codex's: its own rows, short, with the same stops), nothing else: no key and no teammate
// (the design's questions 8 and 14, as ruled). An account is the person's own only after four stops, each drawn by
// its row: who it is, read (in a hosted workspace by the page itself, once risk point 16's text was closed; on the
// person's own machine at a press); "Yes, it is mine"; a proof that it is the person; and a wait. "Continue" lights
// once one Claude Code account is theirs. An account signs in inside the workspace, so where it is stopped the step
// carries its start, as a press: a page that opens starts no machine. A running session needs no account: the line
// under the rows goes to step 2 without one (question 17).
import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Power, UserRound } from "lucide-react";
import { Api, type AccountOwnerView, type WorkspaceState } from "../../api";
import { useOffline, useStore, workspaceRuns } from "../../store";
import { workspaceWords } from "../../workspaceWords";
import { AgentBadge } from "../bits";
import { AccountRows, ClaudeAccounts } from "../Connections";
import { RiskCut } from "../RiskTerms";
import { InfoButton, Line, StepFrame } from "./parts";

export const STEP1_LINE = "Sign in the accounts your work may use.";
export const OR_RUNNING = "Or choose a running session";

/** What step 1's i opens: where a sign-in runs, what makes an account the person's own, and where the rest is. */
function More() {
  return (
    <>
      <p>
        The sign-ins run inside your workspace, and their credentials stay on its volume: this app never keeps them.
      </p>
      <p>
        An account counts as yours once who it is has been read, you have said it is yours and confirmed that it is
        you, and its wait has ended. The Manager runs on such an account.
      </p>
      <p>
        Each account's plan, its usage and the order your tasks use them in are in Connections. An account is
        signed out, or removed, there too.
      </p>
    </>
  );
}

/** A program's card on the step: its mark and name, then its accounts as Connections lists them, short. */
function Program({ kind, name, children }: { kind: "claude" | "codex"; name: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-panel px-3.5 py-2.5" aria-label={name}>
      <div className="mb-2 flex items-center gap-3">
        <AgentBadge kind={kind} size={26} />
        <h3 className="text-[13.5px] font-medium">{name}</h3>
      </div>
      {children}
    </section>
  );
}

/** How often the step looks at the accounts' sign-ins while one signs in, and for how long after one ended; and
 *  how often while none does (milliseconds). */
export const SIGNING_EVERY = 4000;
export const SIGNING_AFTER = 30000;
export const IDLE_EVERY = 60000;
const SIGN_INS = ["claude-sign-in", "codex-sign-in"];

/** What step 1 reads while it shows and the workspace runs: Claude Code's sign-in and each account's, at once;
 *  then both each SIGNING_EVERY while a sign-in runs and for SIGNING_AFTER after one ended (the person is at it, and
 *  its account's sign-in is what changes). Otherwise each account's sign-in alone, each IDLE_EVERY: the look the
 *  rows draw their words and their Sign in from (the shell's own look at the accounts, once a minute for the usage
 *  windows, asks no program and so carries no sign-in). A page left on the step then asks 14 times a minute.
 *  Nothing while the page is hidden; both at once as it is shown again, since a sign-in may have ended meanwhile.
 *  The workspace's own lists, a running sign-in among them, are the shell's to keep (its summary's stamps); a press
 *  on a row reads at once, as in Connections. */
function useStepReads() {
  useEffect(() => {
    const st = useStore.getState;
    void st().refreshClaude();
    void st().refreshAccounts();
    let fastUntil = 0;
    let last = Date.now();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (st().signIns.some((r) => r.running && SIGN_INS.includes(r.program))) fastUntil = now + SIGNING_AFTER;
      if (now >= fastUntil && now - last < IDLE_EVERY) return;
      last = now;
      // the rows draw from each account's sign-in, which this look alone carries (the shell's own look once a minute
      // is the plain one, store.refreshQuota: it knows no sign-in); Claude Code's own is read while a sign-in runs
      void st().refreshAccounts();
      if (now < fastUntil) void st().refreshClaude();
    }, SIGNING_EVERY);
    // shown again: both at once, since a sign-in may have ended while the page was hidden and nothing read it
    const shown = () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      void st().refreshClaude();
      void st().refreshAccounts();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", shown);
      // Claude Code's own sign-in once more as the step is left: the shell's strip draws from it once a Manager is
      // set, and the idle step reads only what its rows draw from
      if (st().user && workspaceRuns(st().ws)) void st().refreshClaude();
    };
  }, []);
}

/** The accounts while the workspace runs: the step's reads while it shows, and Connections' own rows, short. */
function Accounts({ onOwners }: { onOwners: (owners: AccountOwnerView[]) => void }) {
  useStepReads();
  const claude = useStore((s) => s.claude);
  const codex = useStore((s) => s.accounts?.codex);
  // Codex's card as Connections shows it: never where Codex is known not to be here (the workspace's programs, or
  // its own account's status)
  const noCodex = useStore((s) => s.programs?.codex === false
    || (s.accounts?.codex.accounts.find((a) => a.id === "default")?.status as { installed?: boolean } | null
      | undefined)?.installed === false);
  return (
    <>
      {claude?.installed === false ? (
        <p className="rounded-lg border border-line bg-panel px-3.5 py-3 text-[12.5px] text-muted">
          Claude Code is not installed where this workspace runs: npm install -g @anthropic-ai/claude-code, then
          reload this page.
        </p>
      ) : (
        <Program kind="claude" name="Claude Code"><ClaudeAccounts short onOwners={onOwners} /></Program>
      )}
      {codex && !noCodex && <Program kind="codex" name="Codex"><AccountRows kind="codex" short /></Program>}
    </>
  );
}

/** The workspace not running: its own words for it, and its start, which is the person's press. */
function Workspace({ ws }: { ws: WorkspaceState }) {
  const offline = useOffline();
  const said = workspaceWords(ws);
  const starting = !!ws.starting;
  const error = ws.start_error || ws.error;
  return (
    <section className="rounded-lg border border-line bg-panel px-3.5 py-3" aria-label="Your workspace">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[13.5px] font-medium">{said.title}</h3>
            <InfoButton label="More about your workspace" title="Your workspace" side="left">
              <p>{said.body}</p>
              <p>A program's sign-in runs inside it, so it is started before an account signs in.</p>
            </InfoButton>
          </div>
          <p className="text-[12px] text-muted">An account signs in inside it.</p>
        </div>
        <button className="btn btn-primary touch-target flex-none" disabled={starting || offline}
          onClick={() => void useStore.getState().startWorkspace()}>
          {starting ? <Loader2 size={14} className="animate-spin" /> : <Power size={14} />}
          {starting ? "Starting" : "Start workspace"}
        </button>
      </div>
      {error && !starting && <p role="alert" className="mt-2 text-[12.5px] text-fail">{error}</p>}
    </section>
  );
}

export function StepAccounts({ onContinue, onRunning }: {
  /** to step 2, with an account that is the person's own */
  onContinue: () => void;
  /** to step 2 with no account: a running session needs none */
  onRunning: () => void;
}) {
  const ws = useStore((s) => s.ws);
  const running = workspaceRuns(ws);
  const [owners, setOwners] = useState<AccountOwnerView[] | null>(null);
  // which accounts are the person's own is the app's to say, whether or not the workspace runs: while it does,
  // the rows read it; while it does not, the step reads it once, so that an account that is theirs already
  // lights Continue without a start of the workspace
  const offered = !!ws && !!ws.enabled && ws.allowed !== false;
  useEffect(() => {
    if (running || !offered) return;
    let live = true;
    Api.taskAccounts().then((got) => { if (live) setOwners(got.accounts); }, () => {});
    return () => { live = false; };
  }, [running, offered]);
  const yours = !!owners?.some((o) => o.state === "confirmed");
  return (
    <StepFrame at={1} label="Step 1: your accounts"
      line={<Line label="More about signing in your accounts" title="Your accounts" more={<More />}>{STEP1_LINE}</Line>}
      foot={(
        <>
          <RiskCut point={6} names={["own"]} icon={<UserRound size={15} />} flow />
          <button type="button" className="mx-auto block text-[12.5px] text-muted underline-offset-2 hover:text-fg hover:underline"
            onClick={onRunning}>
            {OR_RUNNING}
          </button>
        </>
      )}
      action={(
        <button className="btn btn-primary h-11 w-full justify-center text-[14px]" disabled={!yours} onClick={onContinue}
          title={yours ? undefined : "Lights once one Claude Code account is yours"}>
          Continue
        </button>
      )}>
      {running ? <Accounts onOwners={setOwners} /> : ws ? <Workspace ws={ws} />
        : <div className="flex justify-center py-6 text-muted"><Loader2 size={15} className="animate-spin" aria-label="Reading your workspace" /></div>}
    </StepFrame>
  );
}
