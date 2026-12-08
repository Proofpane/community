import { describe, expect, it } from "vitest";
import type { GrantWideningView, HookRequest, LinkSessions, Proposal, SessionAsk, SessionRecord } from "./api";
import type { ControllerView, Manager, Question, Request, Requirement } from "./controller";
import { approvalsCount, reposKnown, sessionAsks, sessionsWaiting, waits, type WaitsFrom } from "./waits";

// The one count of what waits for the person: Approvals' own terms, and the Manager's, a linked session's waiting
// and the agents' runs beside them, each counted once.

const nothing: WaitsFrom = {
  records: [], approvals: [], sessionAsks: [], grantWidenings: [], proposals: [], links: null, agentsWaiting: 0,
};
const from = (over: Partial<WaitsFrom> = {}): WaitsFrom => ({ ...nothing, ...over });
const record = (over: Partial<SessionRecord>) => ({ id: "a".repeat(12), running: true, ...over }) as SessionRecord;
const links = (over: Partial<LinkSessions> = {}): LinkSessions => ({
  links: [], questions: [], public_url: "https://pp.example", asks: [], ...over,
});
const event = (seq: number, to = "owner") => ({ seq, to, link_id: "L1" }) as LinkSessions["questions"][number];

const request = (id: string, over: Partial<Request> = {}): Request => ({
  id, n: 1, text: "Ship the notes", digest: "d", at: 100, go_at: null, withdrawn_at: null, requirements: [],
  checks: null, unchosen: [], ...over,
});
const manager = (over: Partial<Manager> = {}): Manager => ({
  state: "needs_owner", waits: null, waits_until: null, attempts: 1, failures: 0, for_owner: "asked", last: null,
  note: null, ...over,
});
const requirement = (id: string, goal: string, over: Partial<Requirement> = {}): Requirement => ({
  id, request: { id: goal, n: 1 }, title: { text: "Notes", cut: false, hidden_removed: 0, by: "controller" },
  words: "the notes", acceptance: null, repos: [], state: "open", hold: false, confirm: false, go_at: null,
  waits_for_go: false, activity: "running", planned_at: 110, closed_at: null, tasks: [], more_tasks: 0, checks: [],
  protected: [], left_out: [], share: null, manager: null, ...over,
});
const question = (id: string, state: Question["state"] = "open"): Question => ({
  id, requirement: null, text: "Which branch?", cut: false, hidden_removed: 0, state, asked_at: 120,
  answered_at: state === "open" ? null : 130, decision: null,
});
const view = (over: Partial<ControllerView> = {}): ControllerView => ({
  controller: null, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder: null,
  ...over,
});

describe("the one count of what waits", () => {
  it("is nothing where nothing waits, with a Manager's view or without one", () => {
    expect(waits(nothing, null).total).toBe(0);
    expect(waits(nothing, view()).total).toBe(0);
    expect(waits(nothing, null)).toMatchObject({ approvals: 0, manager: 0, agents: 0, questions: [], goes: [],
      managers: [], linked: [] });
  });

  it("keeps Approvals' own count as it was: a session's asks, held commands, asks, grants, proposals, linked", () => {
    const given = from({
      // two tool asks of a chat, a terminal that waits, and one that runs and waits for nothing
      records: [
        record({ chat: { asks: [{ id: "1" }, { id: "2" }] } as SessionRecord["chat"] }),
        record({ activity: { state: "waiting" } as SessionRecord["activity"] }),
        record({ activity: { state: "working" } as SessionRecord["activity"] }),
        record({ running: false, activity: { state: "waiting" } as SessionRecord["activity"] }),
      ],
      approvals: [{ id: "r1" }, { id: "r2" }] as HookRequest[],
      sessionAsks: [{ id: "s1" }] as SessionAsk[],
      grantWidenings: [{ id: "g1" }] as GrantWideningView[],
      // a proposal on a held command is counted as that command; one decided is not counted
      proposals: [{ id: "p1", state: "proposed", kind: "message" }, { id: "p2", state: "proposed", kind: "approval" },
        { id: "p3", state: "approved", kind: "message" }] as Proposal[],
      // a prompt, a proposal and a question to the owner; a question to another session is that session's
      links: links({ prompts: [{ seq: 1, link_id: "L1" }] as LinkSessions["prompts"],
        proposals: [{ seq: 2, link_id: "L1" }] as LinkSessions["proposals"],
        questions: [event(3), event(4, "all"), event(5, "L2")] }),
    });
    expect(sessionAsks(given.records)).toBe(3);
    expect(approvalsCount(given)).toBe(3 + 2 + 1 + 1 + 1 + 4);
    const w = waits(given, null);
    expect(w.approvals).toBe(12);
    expect(w.total).toBe(12);
  });

  it("adds the Manager's own: each open question, each goal that waits for a go, each manager that needs them", () => {
    const v = view({
      requests: [request("g1"), request("g2"), request("g3", { withdrawn_at: 150 }), request("g4")],
      requirements: [
        // goal 1: two of its sub-goals wait for the go, which is given once for the goal
        requirement("q1", "g1", { waits_for_go: true }), requirement("q2", "g1", { waits_for_go: true }),
        // goal 2: planned, and nothing of it waits for a go; its manager needs the person
        requirement("q3", "g2", { manager: manager() }),
        // a goal withdrawn waits for none
        requirement("q4", "g3", { waits_for_go: true }),
        // a manager that ended done waits for the person's Resume; one running, or of a closed sub-goal, does not
        requirement("q5", "g4", { manager: manager({ state: "done", for_owner: "done" }) }),
        requirement("q6", "g4", { manager: manager({ state: "running", for_owner: "asked" }) }),
        requirement("q7", "g4", { state: "done", manager: manager() }),
        requirement("q8", "g4", { manager: manager({ state: "waiting", for_owner: null }) }),
      ],
      questions: [question("a"), question("b", "answered"), question("c")],
    });
    const w = waits(nothing, v);
    expect(w.questions.map((q) => q.id)).toEqual(["a", "c"]);
    expect(w.goes.map((r) => r.id)).toEqual(["g1"]);
    expect(w.managers.map((r) => r.id)).toEqual(["q3", "q5"]);
    expect(w.manager).toBe(5);
    expect(w.total).toBe(5);
  });

  it("counts a repository once a lane needs one: a goal sent, the Manager on an account, a running workspace with none", () => {
    const set = { controller: { account: "default" } as ControllerView["controller"], requests: [request("g1")] };
    expect(waits(from({ repos: 0 }), view(set))).toMatchObject({ repository: true, manager: 1, total: 1 });
    // not on the first run: no goal yet, or a goal withdrawn
    expect(waits(from({ repos: 0 }), view({ ...set, requests: [] })).repository).toBe(false);
    expect(waits(from({ repos: 0 }), view({ ...set, requests: [request("g1", { withdrawn_at: 5 })] })).repository)
      .toBe(false);
    // nor where the workspace has one, or does not run (its repositories are then not known)
    expect(waits(from({ repos: 1 }), view(set)).repository).toBe(false);
    expect(waits(from({ repos: null }), view(set)).repository).toBe(false);
    expect(waits(nothing, view(set)).repository).toBe(false);
    // nor for a linked session that holds the role, whose tasks run on its own machine
    const held = { ...set, holder: { link: "L1", live: true } as ControllerView["holder"] };
    expect(waits(from({ repos: 0 }), view(held)).repository).toBe(false);
    expect(waits(from({ repos: 0 }), view({ ...set, controller: { account: null } as ControllerView["controller"] }))
      .repository).toBe(false);
  });

  it("takes the repositories as known only once their list was read while the workspace runs", () => {
    expect(reposKnown(true, undefined, 0)).toBeNull();                    // not read yet: an empty copy says nothing
    expect(reposKnown(true, null, 0)).toBeNull();                         // could not be read
    expect(reposKnown(false, "stamp", 0)).toBeNull();                     // the workspace does not run
    expect(reposKnown(true, "stamp", 0)).toBe(0);
    expect(reposKnown(true, "stamp", 2)).toBe(2);
  });

  it("names the sessions that wait for the person by their own word", () => {
    const ids = sessionsWaiting([
      record({ id: "a".repeat(12), chat: { asks: [{ id: "1" }] } as SessionRecord["chat"] }),
      record({ id: "b".repeat(12), activity: { state: "waiting" } as SessionRecord["activity"] }),
      record({ id: "c".repeat(12), activity: { state: "working" } as SessionRecord["activity"] }),
      record({ id: "d".repeat(12), running: false, activity: { state: "waiting" } as SessionRecord["activity"] }),
    ]);
    expect([...ids].sort()).toEqual(["a".repeat(12), "b".repeat(12)]);
  });

  it("adds a linked session's waiting and the agents' runs, each once, and sums every term into one number", () => {
    const given = from({
      approvals: [{ id: "r1" }] as HookRequest[],
      links: links({ waitings: [event(7), event(8)], questions: [event(9)] }),
      agentsWaiting: 3,
    });
    const w = waits(given, view({ questions: [question("a")] }));
    expect(w.linked.map((x) => x.seq)).toEqual([7, 8]);
    expect(w.agents).toBe(3);
    // a held command, a linked question, the Manager's question, two waitings, three runs
    expect(w).toMatchObject({ approvals: 2, manager: 1, total: 2 + 1 + 2 + 3 });
  });
});
