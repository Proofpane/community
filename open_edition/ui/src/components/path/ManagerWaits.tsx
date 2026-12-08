// What waits for the person besides what Approvals held before, in the one list (Approvals.tsx): the Manager's own
// (its open questions, a goal whose plan waits for the go, a sub-goal's manager that needs the person), each decided
// where it stands, with the control the Manager's panel has for it; a linked session's waiting, and the agents' runs
// that wait, each a line that opens its own place. What is counted here is what waits.ts counts, item for item. A
// question's words and a sub-goal's title are a model's, marked as such, as the panel marks them: this list is in the
// app, behind the sign-in; a notification says none of them (the server's push.py tells each in fixed words).
import { useState } from "react";
import { Bot, Radio } from "lucide-react";
import { ControllerApi, type Request, type Requirement } from "../../controller";
import { actOnManager, type Run } from "../../managerView";
import { useStore } from "../../store";
import type { Waits } from "../../waits";
import { near } from "../../when";
import { Cleaned, ManagerBlock, QuestionRow } from "../ControllerPanel";

const CARD = "rounded-lg border border-wait/50 bg-wait/[0.05] p-3";
const HEAD = "mb-1 flex items-center gap-1.5 text-[11.5px] text-muted";
// a text that is blank shows as a dash, so that its row is not read as missing (as the panel shows it)
const DASH = "\u2014";

/** A goal whose plan waits for the go: the person's own words, the sub-goals that wait (their titles a model's), and
 *  the go, which covers those that wait when it is given. */
function Go({ request, waiting, busy, run }: { request: Request; waiting: Requirement[]; busy: boolean; run: Run }) {
  return (
    <div className={CARD} role="group" aria-label={`Goal ${request.n} waits for your go`}>
      <div className={HEAD}><Bot size={13} aria-hidden /> The Manager waits for your go on goal {request.n}</div>
      <div className="text-[10.5px] text-faint">the owner's words, {near(request.at)}</div>
      <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-[12.5px]">
        {request.text.trim() || DASH}
      </p>
      <div className="mt-1.5 text-[10.5px] text-faint">
        a model's words ({waiting.length === 1 ? "the sub-goal that waits" : "the sub-goals that wait"})
      </div>
      <ul className="text-[12px] italic text-fg-dim">
        {waiting.map((q) => (
          <li key={q.id} className="break-words">
            {q.title.text.trim() || DASH}<Cleaned cut={q.title.cut} removed={q.title.hidden_removed} />
          </li>
        ))}
      </ul>
      <button className="btn btn-sm btn-primary mt-2" disabled={busy}
        onClick={() => void run(() => ControllerApi.go(request.id))}>
        Give the go
      </button>
    </div>
  );
}

export function ManagerWaits({ w, onChannel, onAgents, onRepository }: {
  w: Waits;
  /** Add a repository, where a lane needs one and the workspace has none */
  onRepository?: () => void;
  /** Open Linked sessions, where a linked session's waiting is read. */
  onChannel?: () => void;
  /** Open Agents, where a run that waits is answered. */
  onAgents?: () => void;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const links = useStore((s) => s.links);
  const run: Run = async (fn) => {
    setBusy(true);
    try { return await actOnManager(fn, setSaid); } finally { setBusy(false); }
  };
  if (w.manager + w.linked.length + w.agents === 0) return null;
  const nameOf = (id: string) => links?.links.find((l) => l.id === id)?.name;
  return (
    <>
      {said && <p role="alert" className="px-1 text-[12px] text-fail">{said}</p>}
      {w.questions.map((q) => (
        <div key={`q-${q.id}`} className={CARD} role="group" aria-label="The Manager asks you something">
          <div className={HEAD}><Bot size={13} aria-hidden /> The Manager asks you, {near(q.asked_at)}</div>
          <ul><QuestionRow q={q} busy={busy} run={run} bare /></ul>
        </div>
      ))}
      {w.goes.map((r) => (
        <Go key={`go-${r.id}`} request={r} busy={busy} run={run} waiting={w.waitingFor[r.id] ?? []} />
      ))}
      {w.repository && (
        <div className={CARD} role="group" aria-label="The Manager's lanes need a repository">
          <div className={HEAD}><Bot size={13} aria-hidden /> The Manager</div>
          <div className="mb-2 text-[12.5px]">A lane works in a repository, and your workspace has none yet.</div>
          {onRepository && <button className="btn btn-sm btn-primary" onClick={onRepository}>Add a repository</button>}
        </div>
      )}
      {w.managers.map((r) => (
        <div key={`m-${r.id}`} className={CARD} role="group" aria-label="A sub-goal's manager needs you">
          <div className={HEAD}>
            <Bot size={13} aria-hidden /> A sub-goal's manager needs you, from goal {r.request.n}
          </div>
          <div className="text-[10.5px] text-faint">
            a model's words (the title)<Cleaned cut={r.title.cut} removed={r.title.hidden_removed} />
          </div>
          <p className="mb-1.5 whitespace-pre-wrap break-words text-[12.5px] italic">{r.title.text.trim() || DASH}</p>
          {r.manager && <ManagerBlock r={r} m={r.manager} busy={busy} run={run} bare />}
        </div>
      ))}
      {w.linked.map((x) => (
        <div key={`w-${x.seq}`} className={CARD} role="group" aria-label="A linked session waits for you">
          <div className={HEAD}><Radio size={13} aria-hidden /> A linked session waits for you</div>
          <div className="mb-2 break-words text-[12.5px]">
            {nameOf(x.link_id) ? <><bdi className="font-medium">{nameOf(x.link_id)}</bdi> waits for you: </> : null}
            what it waits for is read in Linked sessions.
          </div>
          {onChannel && <button className="btn btn-sm btn-primary" onClick={onChannel}>Open Linked sessions</button>}
        </div>
      ))}
      {w.agents > 0 && (
        <div className={CARD} role="group" aria-label="Your agents' runs that wait for you">
          <div className={HEAD}><Bot size={13} aria-hidden /> Agents</div>
          <div className="mb-2 text-[12.5px]">
            {w.agents === 1 ? "A run of one of your agents waits for you."
              : `${w.agents} of your agents' runs wait for you.`}
          </div>
          {onAgents && <button className="btn btn-sm btn-primary" onClick={onAgents}>Open Agents</button>}
        </div>
      )}
    </>
  );
}
