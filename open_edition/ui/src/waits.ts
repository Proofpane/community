// What waits for the person, counted once. Approvals' count as it was (what a session asks, a command a hook held,
// a session an agent asks for, an ask for more in a task's grant, what connected apps proposed, and the linked
// sessions' prompts, questions and proposals), and with it the terms that stood elsewhere on the page: the Manager's
// open questions, a goal whose plan waits for the person's go, a sub-goal's own manager that needs the person, a
// linked session's waiting, and the agents' runs that wait. One function gives the count and the lists it is made
// of, so that the title bar's badge, the Manager's conversation and Approvals, the one list, say the same number.
//
// Each term beside the notifier's kind for it (the server's ade/push.py, items_for and WORDS), which tells a device
// of the same things in fixed words:
//   a chat's tool ask, a terminal that waits       workspace
//   a session an agent asks for                    workspace-ask
//   a command a hook held                          approval
//   what a connected app proposed                  proposal
//   a linked session's prompt or question          link-question
//   a linked session's proposal                    link-proposal
//   a linked session's waiting                     link-waiting
//   an agent's run that waits                      agent-waits
//   the Manager's open question                    controller-question
//   a sub-goal's manager that needs the person     controller-manager
//   a go the Manager waits for                     none: the notifier tells no device of it
//   a repository a lane needs                      none: the page's own, from what the workspace lists
// An ask for more in a task's grant has no kind of its own there either. What the notifier tells besides is no
// decision that waits (a session or an agent to look at, a schedule missed, a manager waiting for a place) and is
// not counted here, as Approvals did not count it.
import { linkWaiting, proposalAlerts, type GrantWideningView, type HookRequest, type LinkEvent, type LinkSessions,
  type Proposal, type SessionAsk, type SessionRecord } from "./api";
import type { ControllerView, Question, Request, Requirement } from "./controller";

/** What the count is made from: the shell's lists (store.ts) and the Manager's view (managerView.ts). */
export interface WaitsFrom {
  records: SessionRecord[];
  approvals: HookRequest[];
  sessionAsks: SessionAsk[];
  grantWidenings: GrantWideningView[];
  proposals: Proposal[];
  links: LinkSessions | null;
  agentsWaiting: number;
  /** how many repositories the workspace lists, while it runs; null where it does not run, or is not read yet */
  repos?: number | null;
}

export interface Waits {
  /** Approvals' own count, as before this one */
  approvals: number;
  /** the Manager's open questions, oldest first as the view gives them */
  questions: Question[];
  /** the goals a sub-goal of which waits for the person's go, and those sub-goals by their goal's id */
  goes: Request[];
  waitingFor: Record<string, Requirement[]>;
  /** the open sub-goals whose own manager needs the person, as the notifier takes them: not running, `for_owner` set */
  managers: Requirement[];
  /** the linked sessions' open waitings to the person that refer to no command */
  linked: (LinkEvent & { link_id: string })[];
  /** the agents' runs that wait for the person */
  agents: number;
  /** a repository is needed: the Manager runs on an account, a goal of the person's stands, and the workspace,
   *  running, lists none; a lane works in one. Asked for when it is first needed, not on the first run */
  repository: boolean;
  /** the Manager's own: its questions, the goes, the managers, and a repository where one is needed */
  manager: number;
  /** all of it: the one count */
  total: number;
}

/** How many repositories the workspace lists, for the count: null until the list was read once while it runs (the
 *  page's copy is empty before that, and where the read fails), so that an empty copy is never taken for a
 *  workspace with none. `read` is the stamp the page noted for the list (the store's read.repos). */
export function reposKnown(running: boolean, read: string | null | undefined, count: number): number | null {
  return running && typeof read === "string" ? count : null;
}

/** The sessions that wait for the person, by their own word: a chat that asks about a tool call, and a terminal
 *  whose own hooks say it waits. What the count takes of a session, by its id. */
export function sessionsWaiting(records: SessionRecord[]): Set<string> {
  return new Set(records.filter((r) => (r.chat?.asks?.length || 0) > 0
    || (r.running && r.activity?.state === "waiting")).map((r) => r.id));
}

/** A session's own asks: each tool call a chat asks about, and a terminal that waits for the person. */
export function sessionAsks(records: SessionRecord[]): number {
  return records.reduce((n, r) => n + (r.chat?.asks?.length || 0)
    + (r.running && r.activity?.state === "waiting" ? 1 : 0), 0);
}

/** Approvals' count as it stood before the Manager's terms joined it. */
export function approvalsCount(from: WaitsFrom): number {
  return sessionAsks(from.records) + from.approvals.length + from.sessionAsks.length + from.grantWidenings.length
    + proposalAlerts(from.proposals) + linkWaiting(from.links);
}

/** The one count, and what it is made of. `view` is the Manager's view as the page last read it, null where it has
 *  read none (no Manager's routes, or not yet): its terms are then none. */
export function waits(from: WaitsFrom, view: ControllerView | null): Waits {
  const approvals = approvalsCount(from);
  const questions = (view?.questions ?? []).filter((q) => q.state === "open");
  const requirements = view?.requirements ?? [];
  const waitingFor: Record<string, Requirement[]> = {};
  for (const q of requirements) if (q.waits_for_go) (waitingFor[q.request.id] ??= []).push(q);
  const goes = (view?.requests ?? []).filter((r) => !r.withdrawn_at && !!waitingFor[r.id]);
  const managers = requirements.filter((r) => r.state === "open" && !!r.manager && r.manager.for_owner !== null
    && r.manager.state !== "running");
  const linked = from.links?.waitings ?? [];
  const agents = from.agentsWaiting;
  // a linked session that holds the role runs its tasks on its own machine: it needs no repository here
  const repository = from.repos === 0 && !!view?.controller && view.controller.account !== null
    && !view.holder?.live && (view.requests ?? []).some((r) => !r.withdrawn_at);
  const manager = questions.length + goes.length + managers.length + (repository ? 1 : 0);
  return { approvals, questions, goes, waitingFor, managers, linked, agents, repository, manager,
    total: approvals + manager + linked.length + agents };
}
