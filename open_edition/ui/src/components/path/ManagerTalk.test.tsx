import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ControllerApi, type ControllerSettings, type ControllerView, type Decision, type Holder, type Question,
  type Request, type Requirement, type Talk, type Task,
} from "../../controller";
import { Api } from "../../api";
import { forgetManager } from "../../managerView";
import { useStore } from "../../store";
import { CHECKS_NOTICE, CHECKS_RISK_LINE, PROTECTED_WORDS, SIGNED_GOAL_WORDS } from "../ControllerPanel";
import {
  ATTACH_LINE, entriesOf, goalWhose, laneChecks, lanesOf, laneState, ManagerTalk, NOT_REACHED, OLD_IMAGE, REMOVE_LINE,
  SIGNED_GOAL_CUTS, SPOILED_WORDS, TALK_LINE,
} from "./ManagerTalk";
import { TALK_READ_MS, TALK_TIMED_OUT } from "./talkRead";

// The path's step 3, the Manager's conversation: what is typed goes as a goal by the goal box's route; the person's
// own words, the Manager's questions and what was observed stand in it by time; one line for each lane, the task in
// italics as a model's words; and what waits said by the one count.

// whether the page can sign with a passkey (passkey.ts's signsHere), as each case sets it
const sign = vi.hoisted(() => ({ here: false }));
vi.mock("../../passkey", async (original) => ({
  ...(await original<typeof import("../../passkey")>()), signsHere: () => sign.here,
  prepareSigned: vi.fn(async (_purpose: string, to: string, fields: { text?: string }) => ({
    payload: { to, text: fields.text }, challenge: new Uint8Array(1), rpId: "pp.example", words: "", allow: [] })),
  signPrepared: vi.fn(async (p: { payload: unknown }) => ({ payload: p.payload, credential: { id: "AQ" } })),
}));

const settings = (over: Partial<ControllerSettings> = {}): ControllerSettings => ({
  state: "on", account: "default", account_confirmed: true, cap: 4, models: ["opus"],
  efforts: ["high"], chat_model: "opus", chat_effort: "xhigh", confirm_plans: false, session: null, open_sessions: 0,
  version: 1, mirrored_version: 1, packet_error: null, packet_error_at: null, refused: 0, refused_at: null,
  read_error: null, read_error_at: null, mirror_error: null, mirror_error_at: null, managers_error: null,
  managers_error_at: null, ...over,
});
const request = (id: string, n: number, text: string, at: number, over: Partial<Request> = {}): Request => ({
  id, n, text, digest: "d", at, go_at: null, withdrawn_at: null, requirements: [], checks: null, unchosen: [], ...over,
});
const task = (id: string, state: Task["state"], over: Partial<Task> = {}): Task => ({
  id, requirement: "r1", session: "a".repeat(12), repo: "site", branch: `pp/${id}`, base: "main", account: "default",
  program: "claude", model: "opus", effort: "high", state, waits_until: null, started_at: 1_790_000_300,
  stopped_at: null, ended_at: null, continues: 0, flag: null, checks: null, why: null, checking: false,
  text: { text: "Draft the release notes\nfrom this week's merged pull requests.", cut: false, hidden_removed: 0,
    by: "manager" }, attempt: null, reported_by: null, ...over,
});
const requirement = (id: string, goal: string, n: number, title: string, over: Partial<Requirement> = {}): Requirement => ({
  id, request: { id: goal, n }, title: { text: title, cut: false, hidden_removed: 0, by: "controller" },
  words: "the owner's words", acceptance: null, repos: ["site"], state: "open", hold: false, confirm: false,
  go_at: null, waits_for_go: false, activity: "running", planned_at: 1_790_000_200, closed_at: null, tasks: [],
  more_tasks: 0, checks: [], protected: [], left_out: [], share: null, manager: null, ...over,
});
const question = (id: string, text: string, at: number, state: Question["state"] = "open"): Question => ({
  id, requirement: null, text, cut: false, hidden_removed: 0, state, asked_at: at,
  answered_at: state === "open" ? null : at + 10, decision: null,
});
const decision = (id: string, text: string, at: number, over: Partial<Decision> = {}): Decision => ({
  id, n: 1, question: null, text, at, requirement: null, ...over,
});
const message = (n: number, text: string | null, over: Partial<Talk> = {}): Talk => ({
  n, at: 1_790_000_000 + n * 10, text, removed_at: text === null ? 1_790_000_900 : null, held: false, spoiled: false,
  topics: [], ...over,
});
const view = (over: Partial<ControllerView> = {}): ControllerView => ({
  controller: settings(), requests: [], requirements: [], other_sessions: [], questions: [], decisions: [],
  holder: null, ...over,
});
const holder = (over: Partial<Holder> = {}): Holder => ({
  link: "L1", name: "MacBook Pro", kind: "local", since: 1_790_000_000, until: 1_790_604_800, live: true,
  silent: false, last_heard_at: 1_790_000_000, notice: null, ...over,
});
const passed = { round: 2, head: "abc", at: 1_790_000_500, passed: true, results: [{ id: 1, outcome: "passed" as const,
  exit: 0, protected: null, why: null }] };

const talk = () => screen.getByRole("region", { name: "The Manager's conversation" });
const box = () => within(talk()).getByRole("textbox", { name: /^Tell the Manager( a goal)?$/ }) as HTMLTextAreaElement;
const browser = (phone: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({
  matches: phone && query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
}));
const draw = (v: ControllerView, props: Partial<Parameters<typeof ManagerTalk>[0]> = {}) =>
  render(<ManagerTalk view={v} waiting={0} onApprovals={() => {}} {...props} />);

let read: ReturnType<typeof vi.spyOn>;
let heard: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sign.here = false;
  browser(false);
  forgetManager();
  useStore.setState({ ws: { enabled: true, allowed: true, provider: "local", running: true, made: true } });
  read = vi.spyOn(ControllerApi, "view").mockResolvedValue(view());
  heard = vi.spyOn(ControllerApi, "talk").mockResolvedValue({ talk: [], more: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useStore.setState(useStore.getInitialState());
});

describe("the lanes and the conversation's entries, from the Manager's view", () => {
  const open = requirement("r1", "g1", 1, "Draft the notes", {
    tasks: [task("t1", "working"), task("t2", "done", { ended_at: 1_790_000_600, checks: passed })] });
  const closed = requirement("r2", "g1", 1, "Run the tests", { state: "done", closed_at: 1_790_000_700,
    tasks: [task("t3", "done", { ended_at: 1_790_000_650 }), task("t4", "running")] });
  const v = view({
    requests: [request("g1", 1, "Ship the notes", 1_790_000_100)],
    requirements: [open, closed],
    other_sessions: [task("t5", "waiting", { requirement: null, text: null }), task("t6", "stopped", { requirement: null })],
    questions: [question("q1", "Main, or the release branch?", 1_790_000_400)],
    decisions: [decision("d1", "The release branch.", 1_790_000_450, { question: "q1" })],
  });

  it("makes a lane of each session not ended, and of the ended ones of a sub-goal still open", () => {
    // t3 ended under a closed sub-goal, and t6 ended under none: history, not lanes
    expect(lanesOf(v).map((l) => l.task.id)).toEqual(["t1", "t2", "t4", "t5"]);
    expect(lanesOf(v).map((l) => l.requirement?.id ?? null)).toEqual(["r1", "r1", "r2", null]);
  });

  it("says a lane's state as observed, and its checks in a few words", () => {
    expect(laneState(task("x", "working"))).toBe("Working");
    // "waiting" is the workspace's word for a session stopped at its account's limit, until the limit resets
    expect(laneState(task("x", "waiting"))).toBe("Waiting for its account's reset");
    expect(laneState(task("x", "waiting", { waits_until: 1_790_003_600 })))
      .toMatch(/^Waiting for its account's reset, .*\d\d:\d\d$/);
    // a session that waits for the person says so by its own record: the workspace's controller calls it idle
    expect(laneState(task("x", "idle"), true)).toBe("Waits for you");
    expect(laneState(task("x", "idle"))).toBe("Idle");
    expect(laneState(task("x", "done"), true)).toBe("Done");               // an ended lane waits for no one
    expect(laneChecks(task("x", "done", { checks: passed }))).toBe("its checks passed");
    expect(laneChecks(task("x", "done", { checks: { ...passed, passed: false } }))).toBe("its checks failed");
    expect(laneChecks(task("x", "working", { checking: true }))).toBe("its checks are queued or running");
    expect(laneChecks(task("x", "working"))).toBeNull();
  });

  it("orders the conversation by the app's own times, a goal before what was planned from it", () => {
    expect(entriesOf(v).map((e) => `${e.kind}:${e.at - 1_790_000_000}`)).toEqual([
      "goal:100", "planned:200", "question:400", "decision:450", "ended:600", "ended:650", "closed:700",
    ]);
    // nothing of a session still open is an outcome yet
    expect(entriesOf(v).filter((e) => e.kind === "ended").map((e) => (e.kind === "ended" ? e.task.id : ""))).toEqual(["t2", "t3"]);
  });
});

describe("the path's step 3, the Manager's conversation", () => {
  it("sends what is typed as talk, with Enter on a computer, clears it once taken, and reads the talk again", async () => {
    const post = vi.spyOn(ControllerApi, "sendTalk").mockResolvedValue(message(1, "Draft the release notes."));
    const goal = vi.spyOn(ControllerApi, "postRequest");
    draw(view());
    expect(within(talk()).getByText(/Tell the Manager what you want done/)).toBeTruthy();
    // what a message is, in one short line by the box, the rest behind its i
    expect(within(talk()).getByText(TALK_LINE)).toBeTruthy();
    expect(within(talk()).getByRole("button", { name: "More about your messages" })).toBeTruthy();
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));               // read as the conversation mounts
    const send = within(talk()).getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);                                         // nothing typed
    fireEvent.change(box(), { target: { value: "  Draft the release notes.  " } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });               // a line break, not a send
    expect(post).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(post).toHaveBeenCalledWith("Draft the release notes."));
    await waitFor(() => expect(box().value).toBe(""));
    expect(read).toHaveBeenCalledTimes(1);                                    // the view read again at once
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(2));               // and the talk, after the send
    expect(goal).not.toHaveBeenCalled();                                      // talk, never a goal
    // the button sends too
    fireEvent.change(box(), { target: { value: "Run the tests." } });
    fireEvent.click(send);
    await waitFor(() => expect(post).toHaveBeenLastCalledWith("Run the tests."));
  });

  it("keeps the words where the app refuses the message, and says why", async () => {
    vi.spyOn(ControllerApi, "sendTalk").mockRejectedValue(new Error("Your message is at most 4,000 characters."));
    draw(view());
    fireEvent.change(box(), { target: { value: "Too much." } });
    fireEvent.click(within(talk()).getByRole("button", { name: "Send" }));
    expect((await within(talk()).findByRole("alert")).textContent).toBe("Your message is at most 4,000 characters.");
    expect(box().value).toBe("Too much.");
  });

  it("on a phone, Enter breaks the line and the button sends", async () => {
    browser(true);
    const post = vi.spyOn(ControllerApi, "sendTalk").mockResolvedValue(message(1, "Draft the notes."));
    draw(view());
    fireEvent.change(box(), { target: { value: "Draft the notes." } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(talk()).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("Draft the notes."));
  });

  it("shows the person's own words, the Manager's question and what was observed, each marked as whose it is", () => {
    draw(view({
      requests: [request("g1", 1, "Ship the notes", 1_790_000_100)],
      requirements: [requirement("r1", "g1", 1, "Draft the notes", {
        tasks: [task("t2", "done", { ended_at: 1_790_000_600, checks: passed })] }),
        requirement("r2", "g1", 1, "Run the tests", { state: "done", closed_at: 1_790_000_700 })],
      questions: [question("q1", "Main, or the release branch?", 1_790_000_400)],
      decisions: [decision("d1", "Keep the branch names.", 1_790_000_450)],
    }));
    const items = within(within(talk()).getByRole("list", { name: "The conversation" })).getAllByRole("listitem")
      .filter((li) => li.parentElement?.getAttribute("aria-label") === "The conversation");
    const said = items.map((li) => li.textContent ?? "");
    expect(said).toHaveLength(6);
    expect(said[0]).toMatch(/^your words \(goal 1\), .*Ship the notes$/);
    // what was planned is observed, in one sentence; the titles are a model's, behind a press, marked, in italics
    expect(said[1]).toMatch(/^observed, .*Goal 1 is planned into 2 sub-goals\. Show them$/);
    expect(within(items[1]).queryByText("Draft the notes")).toBeNull();
    fireEvent.click(within(items[1]).getByRole("button", { name: "Show them" }));
    expect(items[1].textContent).toContain("a model's words (the titles)");
    expect(within(items[1]).getByText("Draft the notes").tagName).toBe("I");
    fireEvent.click(within(items[1]).getByRole("button", { name: "Hide them" }));
    expect(within(items[1]).queryByText("Draft the notes")).toBeNull();
    expect(said[2]).toMatch(/^the Manager asks, .*a model's words \(a question\)Main, or the release branch\?/);
    expect(said[3]).toMatch(/^your words \(a decision\), .*Keep the branch names\.$/);
    expect(said[4]).toMatch(/^observed, .*A lane ended: Done, its checks passed\.Draft the release notes$/);
    expect(said[5]).toMatch(/^observed, .*A sub-goal of goal 1 is closed as done: Run the tests$/);
  });

  it("answers a question, and gives the go, where each stands in the conversation", async () => {
    const answer = vi.spyOn(ControllerApi, "answer").mockResolvedValue(undefined as never);
    const go = vi.spyOn(ControllerApi, "go").mockResolvedValue(undefined as never);
    draw(view({
      requests: [request("g1", 1, "Ship the notes", 1_790_000_100)],
      requirements: [requirement("r1", "g1", 1, "Draft the notes", { waits_for_go: true, activity: "planned" })],
      questions: [question("q1", "Main, or the release branch?", 1_790_000_400)],
    }));
    expect(within(talk()).getByText(/Goal 1 is planned into 1 sub-goal, waiting for your go\./)).toBeTruthy();
    // what the go covers stands in sight with it, marked a model's words: never behind a press
    expect(within(talk()).getByText("Draft the notes").tagName).toBe("I");
    expect(within(talk()).queryByRole("button", { name: /Show/ })).toBeNull();
    fireEvent.click(within(talk()).getByRole("button", { name: "Give the go" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("g1"));
    fireEvent.change(within(talk()).getByRole("textbox", { name: "Your decision on this question" }),
      { target: { value: "The release branch." } });
    fireEvent.click(within(talk()).getByRole("button", { name: "Record the decision" }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith("q1", "The release branch."));
  });

  it("draws one line for each lane: its state as observed, then the task in italics, never the lane's own words", () => {
    draw(view({
      requirements: [requirement("r1", "g1", 1, "Draft the notes", { tasks: [
        task("t1", "working"),
        task("t2", "done", { ended_at: 1_790_000_600, checks: passed, text: { text: "Run the tests", cut: false, hidden_removed: 0, by: "manager" } }),
        task("t3", "idle", { text: null, repo: "site", branch: "pp/release", session: "c".repeat(12) }),
        task("t4", "waiting", { text: null, repo: "site", branch: "pp/limit", session: "d".repeat(12) }),
        task("t5", "working", { reported_by: "L1", session: null }),
        task("t6", "working", { flag: "a model it may not take", session: "e".repeat(12) })] })],
    }), { waitingSessions: new Set(["c".repeat(12)]) });
    const lanes = within(within(talk()).getByRole("list", { name: "Lanes" })).getAllByRole("listitem");
    // the words of each line, beside its program's badge
    expect(lanes.map((li) => li.querySelector("[data-lane-words]")?.textContent)).toEqual([
      "Working \u00b7 Draft the release notes",                               // the task's first line alone
      "Done \u00b7 Run the tests \u00b7 its checks passed",
      "Waits for you \u00b7 site \u00b7 pp/release",                          // its session's own word; no task written
      "Waiting for its account's reset \u00b7 site \u00b7 pp/limit",          // the workspace's "waiting": never "for you"
      "Working (its own report) \u00b7 Draft the release notes",              // a linked Manager's own task
      "Working \u00b7 outside its bounds \u00b7 Draft the release notes",     // a start outside the bounds, said in the line
    ]);
    expect(within(lanes[0]).getByText("Draft the release notes").tagName).toBe("I");
    expect(within(lanes[2]).queryByText("site \u00b7 pp/release")?.tagName).toBe("SPAN");
    expect(within(talk()).getByText("6 lanes")).toBeTruthy();
    // a line's button is named for its state and its act, which stands in the place of its content for a screen
    // reader: the line is its description, so that a report's mark and a start outside the bounds are read out too
    const named = (description: RegExp) => within(talk()).getByRole("button", { name: "Working: open this lane",
      description });
    expect(named(/^Working . Draft the release notes$/)).toBe(lanes[0].querySelector("button"));
    expect(named(/\(its own report\)/)).toBe(lanes[4].querySelector("button"));
    expect(named(/outside its bounds/)).toBe(lanes[5].querySelector("button"));
    expect(within(talk()).getByRole("button", { name: "Done: open this lane", description: /its checks passed$/ }))
      .toBe(lanes[1].querySelector("button"));
  });

  it("has, for each part of it that scrolls, the two classes the steps have: on a computer and on a phone", () => {
    for (const phone of [false, true]) {
      browser(phone);
      draw(view({ requirements: [requirement("r1", "g1", 1, "Draft the notes", { tasks: [task("t1", "working")] })] }));
      // the conversation and the lanes: each scrolls in itself and holds what is positioned in it (parts.tsx's
      // StepFrame says why; the layout sweep measures it in the built page)
      const scrollers = [...talk().querySelectorAll<HTMLElement>('[class~="overflow-y-auto"]')];
      expect(scrollers).toHaveLength(2);
      for (const part of scrollers) expect(part.classList.contains("relative")).toBe(true);
      cleanup();
    }
  });

  it("opens a lane: the task whole under the app's own mark, what was observed, and the way into its session", () => {
    const onOpenSession = vi.fn();
    const t = task("t2", "done", { ended_at: 1_790_000_600, checks: passed });
    const v = view({ requirements: [requirement("r1", "g1", 1, "Draft the notes", { tasks: [t] })] });
    const { rerender } = draw(v, { onOpenSession, known: () => false });
    fireEvent.click(within(talk()).getByRole("button", { name: "Done: open this lane" }));
    const lane = within(talk()).getByRole("dialog", { name: "A lane" });
    expect(lane.textContent).toContain("a model's words (the task, as its manager wrote it)");
    expect(within(lane).getByText(/Draft the release notes\s+from this week's merged pull requests\./)).toBeTruthy();
    expect(within(lane).getByText("Passed at round 2")).toBeTruthy();
    expect(within(lane).getByText("check 1: passed")).toBeTruthy();
    expect(within(lane).getByText("To change it, tell the Manager.")).toBeTruthy();
    // a session the list does not hold has no way into it offered
    expect(within(lane).queryByRole("button", { name: /Open its session/ })).toBeNull();
    rerender(<ManagerTalk view={v} waiting={0} onApprovals={() => {}} onOpenSession={onOpenSession} known={() => true} />);
    fireEvent.click(within(within(talk()).getByRole("dialog", { name: "A lane" })).getByRole("button", { name: /Open its session/ }));
    expect(onOpenSession).toHaveBeenCalledWith("a".repeat(12));
    expect(within(talk()).queryByRole("dialog", { name: "A lane" })).toBeNull();     // and the lane closes behind it
  });

  it("says what waits by the one count, which opens the one list, and says nothing where none does", () => {
    const onApprovals = vi.fn();
    const { rerender } = draw(view(), { waiting: 0, onApprovals });
    expect(within(talk()).queryByRole("button", { name: /waiting for you/ })).toBeNull();
    rerender(<ManagerTalk view={view()} waiting={3} onApprovals={onApprovals} />);
    const needs = within(talk()).getByRole("button", { name: "3 waiting for you: open the list" });
    expect(needs.textContent).toContain("Waiting for you");
    fireEvent.click(needs);
    expect(onApprovals).toHaveBeenCalledTimes(1);
  });

  it("says where the Manager is off or stopped, with the way to its switches, and a message can still be sent", async () => {
    const onSwitches = vi.fn();
    const post = vi.spyOn(ControllerApi, "sendTalk").mockResolvedValue(message(1, "Draft the notes."));
    const { rerender } = draw(view({ controller: settings({ state: "off" }) }), { onSwitches });
    expect(within(talk()).getByText("The Manager is off: it starts nothing new until you turn it on.")).toBeTruthy();
    fireEvent.click(within(talk()).getByRole("button", { name: "Its switches" }));
    expect(onSwitches).toHaveBeenCalledTimes(1);
    fireEvent.change(box(), { target: { value: "Draft the notes." } });
    fireEvent.click(within(talk()).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    rerender(<ManagerTalk view={view({ controller: settings({ state: "stopped" }) })} waiting={0} onApprovals={() => {}} />);
    expect(within(talk()).getByText("The Manager is stopped: it starts and continues nothing until you turn it on."))
      .toBeTruthy();
  });

  it("asks for a repository where a lane first needs one, and for the workspace's start where it is stopped", () => {
    const onRepository = vi.fn();
    const start = vi.fn().mockResolvedValue(undefined);
    const { rerender } = draw(view(), { repository: true, onRepository });
    expect(within(talk()).getByText("A lane works in a repository, and your workspace has none yet.")).toBeTruthy();
    fireEvent.click(within(talk()).getByRole("button", { name: "Add a repository" }));
    expect(onRepository).toHaveBeenCalledTimes(1);
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    expect(within(talk()).queryByText(/works in a repository/)).toBeNull();          // not on the first run
    useStore.setState({ ws: { enabled: true, allowed: true, provider: "fly", running: false, made: true },
      startWorkspace: start } as never);
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    expect(within(talk()).getByText("Your workspace is stopped: the Manager's lanes run in it.")).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(within(talk()).getByRole("button", { name: "Start workspace" }));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("to a linked session that holds the role, says where a goal is signed where the page cannot sign, and sends none", () => {
    const post = vi.spyOn(ControllerApi, "postRequest");
    const talked = vi.spyOn(ControllerApi, "sendTalk");
    draw(view({ controller: settings({ account: null }), holder: holder() }));
    expect(within(talk()).getByText("A goal to a linked Manager is signed with one of your passkeys, which this "
      + "browser does not offer: send it from a browser that does, at localhost:3000.")).toBeTruthy();
    expect(box().disabled).toBe(true);
    expect((within(talk()).getByRole("button", { name: "Review the goal" }) as HTMLButtonElement).disabled).toBe(true);
    expect(post).not.toHaveBeenCalled();
    expect(talked).not.toHaveBeenCalled();
    expect(within(talk()).queryByText(TALK_LINE)).toBeNull();                 // a goal to it is no message
    // a workspace that is stopped is no matter to a linked Manager: its tasks run on its own machine
    expect(within(talk()).queryByText(/the Manager's lanes run in it/)).toBeNull();
  });

  it("reviews a goal to a linked Manager whole, then signs and sends it, where the page can sign", async () => {
    sign.here = true;
    const post = vi.spyOn(ControllerApi, "postRequest");
    const signed = vi.spyOn(ControllerApi, "postSignedGoal").mockResolvedValue(undefined as never);
    draw(view({ controller: settings({ account: null }), holder: holder() }));
    // by the box, its source's two sentences, each whole (the design's line 14): the second says what the signature
    // does not cover, and is never behind a press
    expect(SIGNED_GOAL_CUTS.join(" ")).toBe(SIGNED_GOAL_WORDS);
    expect(SIGNED_GOAL_CUTS).toEqual(["A linked session is the Manager: each goal you send it is signed with your "
      + "passkey, its words alone, so that no one but you can make one up.",
    "Checks and protected paths are no part of what you sign."]);
    for (const words of SIGNED_GOAL_CUTS) expect(within(talk()).getByText(words)).toBeTruthy();
    fireEvent.change(box(), { target: { value: "Make the README say hello." } });
    fireEvent.click(within(talk()).getByRole("button", { name: "Review the goal" }));
    const review = await within(talk()).findByRole("group", { name: "Sign the goal" });
    expect(review.textContent).toContain("You are sending the linked session MacBook Pro this goal, word for word, "
      + "as your own instruction to it. Sign with your passkey to send it.");
    for (const words of SIGNED_GOAL_CUTS) expect(within(talk()).getByText(words)).toBeTruthy();   // beside the review too
    expect(signed).not.toHaveBeenCalled();                                // reviewed, not signed yet
    // a change of the words drops the review: it was of the words reviewed
    fireEvent.change(box(), { target: { value: "Make the README say hello, twice." } });
    expect(within(talk()).queryByRole("group", { name: "Sign the goal" })).toBeNull();
    fireEvent.click(within(talk()).getByRole("button", { name: "Review the goal" }));
    await within(talk()).findByRole("group", { name: "Sign the goal" });
    fireEvent.click(within(talk()).getByRole("button", { name: /Sign and send/ }));
    await waitFor(() => expect(signed).toHaveBeenCalledTimes(1));
    expect(signed.mock.calls[0][0]).toMatchObject({ payload: { to: "L1", text: "Make the README say hello, twice." } });
    await waitFor(() => expect(box().value).toBe(""));
    expect(post).not.toHaveBeenCalled();                                  // never sent unsigned
  });

  it("leaves the keyboard where the person types while a lane stands open, and closes an i in it alone", () => {
    const v = view({ requirements: [requirement("r1", "g1", 1, "Draft the notes", { tasks: [task("t1", "working")] })] });
    const { rerender } = draw(v);
    fireEvent.click(within(talk()).getByRole("button", { name: "Working: open this lane" }));
    const lane = within(talk()).getByRole("dialog", { name: "A lane" });
    expect(document.activeElement).toBe(lane);                            // the keyboard goes to it once, as it opens
    box().focus();
    // the shell draws again at each read: the keyboard stays in the box
    rerender(<ManagerTalk view={{ ...v }} waiting={0} onApprovals={() => {}} />);
    rerender(<ManagerTalk view={{ ...v }} waiting={1} onApprovals={() => {}} />);
    expect(document.activeElement).toBe(box());
    // an i opened in the lane takes Escape for itself; the next Escape closes the lane
    fireEvent.click(within(lane).getByRole("button", { name: "More about changing a lane" }));
    expect(within(lane).getByRole("dialog", { name: "Changing a lane" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(within(talk()).queryByRole("dialog", { name: "Changing a lane" })).toBeNull();
    expect(within(talk()).getByRole("dialog", { name: "A lane" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(within(talk()).queryByRole("dialog", { name: "A lane" })).toBeNull();
  });

  it("says whose word a linked Manager's lane is, in its end and where it is opened", () => {
    const t = task("t9", "done", { reported_by: "L1", ended_at: 1_790_000_600, session: null });
    draw(view({ requirements: [requirement("r1", "g1", 1, "Draft the notes", { tasks: [t] })] }));
    expect(within(talk()).getByText(/^a linked session's own report, /)).toBeTruthy();
    expect(within(talk()).queryByText(/^observed, /)).toBeNull();
    fireEvent.click(within(talk()).getByRole("button", { name: "Done: open this lane" }));
    const lane = within(talk()).getByRole("dialog", { name: "A lane" });
    expect(within(lane).getByLabelText("What its session reported")).toBeTruthy();
    expect(within(lane).queryByLabelText("What the workspace observed")).toBeNull();
  });

  it("says where the older goals are once the view's window of them is full", () => {
    const many = Array.from({ length: 20 }, (_, i) => request(`g${i}`, i + 1, `Goal ${i + 1}`, 1_790_000_000 + i));
    const { rerender } = draw(view({ requests: many.slice(0, 19) }));
    expect(within(talk()).queryByText(/What is older is in the control view/)).toBeNull();
    rerender(<ManagerTalk view={view({ requests: many })} waiting={0} onApprovals={() => {}} />);
    expect(within(talk()).getByText("The newest are shown. What is older is in the control view, under the Manager's log."))
      .toBeTruthy();
  });

  it("says a hold that ended, and sends nothing until the person acts on it", () => {
    sign.here = true;
    draw(view({ controller: settings({ account: null }), holder: holder({ live: false }) }));
    expect(within(talk()).getByText(/^Its hold has ended: the linked session that was the Manager holds nothing now\./))
      .toBeTruthy();
    expect(box().disabled).toBe(true);
  });
});

describe("the person's talk in the conversation, and a topic's press (4.344)", () => {
  const items = () => within(within(talk()).getByRole("list", { name: "The conversation" })).getAllByRole("listitem")
    .filter((li) => li.parentElement?.getAttribute("aria-label") === "The conversation");
  // a call whose answer the case gives when it chooses
  const later = <T,>() => {
    let give!: (v: T) => void;
    let fail!: (e: unknown) => void;
    const p = new Promise<T>((res, rej) => { give = res; fail = rej; });
    return { p, give, fail };
  };

  it("shows each message as the person's words, in time among the entries: removed, held, and what it became", async () => {
    heard.mockResolvedValue({ talk: [
      message(4, "Changed words", { spoiled: true }), message(3, null),
      message(1, "Ship the notes.\n\nThen tag it.", { topics: [2], held: true }),
    ], more: false });
    draw(view({ requests: [request("g2", 2, "Ship the notes.", 1_790_000_015, { topic: { kind: "topic", by_press: false } })] }));
    await waitFor(() => expect(items()).toHaveLength(4));
    const said = items().map((li) => li.textContent ?? "");
    expect(said[0]).toMatch(/^your words \(message 1\), .*Ship the notes\.\s+Then tag it\.filed as goal 2 · Remove$/);
    expect(said[1]).toMatch(/^your words \(goal 2, filed by the Manager from your messages\), .*Ship the notes\./);
    expect(said[2]).toMatch(/^your words \(message 3\), .*Removed .*\.$/);
    expect(within(items()[2]).queryByRole("button", { name: /Remove/ })).toBeNull();      // nothing left to remove
    // a message whose words no longer give its digest: held, its words not shown, its one press Remove
    expect(said[3]).toMatch(new RegExp(`^your words \\(message 4\\), .*${SPOILED_WORDS.replace(".", "\\.")}Remove$`));
    expect(said[3]).not.toContain("Changed words");
  });

  it("a read that fails keeps what was shown, says so with Retry, and Retry reads again", async () => {
    heard.mockResolvedValueOnce({ talk: [message(1, "Draft the notes.")], more: false });
    const v = view();
    const { rerender } = draw(v);
    await within(talk()).findByText("Draft the notes.");
    heard.mockRejectedValueOnce(new Error("Bad gateway"));
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);   // a new view: the talk read again
    const line = await within(talk()).findByRole("status");
    expect(line.textContent).toBe("Your messages could not be read: Bad gatewayRetry");
    expect(within(talk()).getByText("Draft the notes.")).toBeTruthy();         // what was shown stays
    heard.mockResolvedValueOnce({ talk: [message(2, "Run the tests."), message(1, "Draft the notes.")], more: false });
    fireEvent.click(within(line).getByRole("button", { name: "Retry" }));
    await within(talk()).findByText("Run the tests.");
    expect(within(talk()).queryByRole("status")).toBeNull();
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("where nothing was shown, a failed read's line stands alone", async () => {
    heard.mockRejectedValue(new Error("Bad gateway"));
    draw(view());
    expect((await within(talk()).findByRole("status")).textContent).toContain("Your messages could not be read");
    expect(within(talk()).queryByText(/Tell the Manager what you want done/)).toBeNull();
  });

  it("a read that never answers ends at its time-out, says so, holds nothing else, and its late answer is dropped", async () => {
    vi.useFakeTimers();
    try {
      const slow = later<{ talk: Talk[]; more: boolean }>();
      heard.mockReturnValueOnce(slow.p);
      const post = vi.spyOn(ControllerApi, "sendTalk").mockResolvedValue(message(1, "Draft the notes."));
      draw(view());
      await act(async () => { await vi.advanceTimersByTimeAsync(TALK_READ_MS - 1); });
      expect(within(talk()).queryByRole("status")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(within(talk()).getByRole("status").textContent).toBe(`${TALK_TIMED_OUT}Retry`);
      expect((heard.mock.calls[0][1] as AbortSignal).aborted).toBe(true);    // its call is aborted too
      // the read that timed out answers at last, no other read having landed: dropped, it was ended
      await act(async () => { slow.give({ talk: [message(1, "Stale words.")], more: false }); await Promise.resolve(); });
      expect(within(talk()).queryByText("Stale words.")).toBeNull();
      expect(within(talk()).getByRole("status").textContent).toBe(`${TALK_TIMED_OUT}Retry`);
      // the box works meanwhile: the read held nothing of it
      heard.mockResolvedValueOnce({ talk: [message(1, "Draft the notes.")], more: false });
      fireEvent.change(box(), { target: { value: "Draft the notes." } });
      fireEvent.click(within(talk()).getByRole("button", { name: "Send" }));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(post).toHaveBeenCalledWith("Draft the notes.");
      expect(within(talk()).getByText("Draft the notes.")).toBeTruthy();
      expect(within(talk()).queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops an answer that lands after a later read's", async () => {
    const first = later<{ talk: Talk[]; more: boolean }>();
    const second = later<{ talk: Talk[]; more: boolean }>();
    heard.mockReturnValueOnce(first.p).mockReturnValueOnce(second.p);
    const { rerender } = draw(view());
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
    await act(async () => { second.give({ talk: [message(2, "Newer words.")], more: false }); });
    await within(talk()).findByText("Newer words.");
    await act(async () => { first.give({ talk: [message(1, "Older words.")], more: false }); });
    expect(within(talk()).queryByText("Older words.")).toBeNull();
    expect(within(talk()).getByText("Newer words.")).toBeTruthy();
    // a failure that lands late is dropped as well
    const third = later<{ talk: Talk[]; more: boolean }>();
    const fourth = later<{ talk: Talk[]; more: boolean }>();
    heard.mockReturnValueOnce(third.p).mockReturnValueOnce(fourth.p);
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(4));
    await act(async () => { fourth.give({ talk: [message(2, "Newer words.")], more: false }); });
    await act(async () => { third.fail(new Error("Bad gateway")); });
    expect(within(talk()).queryByRole("status")).toBeNull();
  });

  it("shows older messages on the person's press, read before the oldest shown", async () => {
    heard.mockResolvedValueOnce({ talk: [message(4, "Newest."), message(3, "Third.")], more: true });
    draw(view());
    await within(talk()).findByText("Newest.");
    heard.mockResolvedValueOnce({ talk: [message(2, "Second."), message(1, "First.")], more: false });
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("First.");
    expect(heard.mock.calls[1][0]).toBe(3);
    expect(within(talk()).queryByRole("button", { name: "Show older messages" })).toBeNull();
    expect(items().map((li) => li.textContent?.match(/message (\d+)/)?.[1])).toEqual(["1", "2", "3", "4"]);
  });

  it("removes a message after asking once, saying what a removal reaches, and reads the talk again", async () => {
    heard.mockResolvedValue({ talk: [message(1, "The deploy key is in the notes.")], more: false });
    const remove = vi.spyOn(ControllerApi, "removeTalk").mockResolvedValue(message(1, null));
    draw(view());
    fireEvent.click(await within(talk()).findByRole("button", { name: "Remove message 1" }));
    const ask = within(talk()).getByRole("group", { name: "Removing message 1" });
    expect(within(ask).getByText(REMOVE_LINE)).toBeTruthy();
    expect(within(ask).getByRole("button", { name: "More about removing a message" })).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    expect(within(talk()).queryByRole("group", { name: "Removing message 1" })).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(talk()).getByRole("button", { name: "Remove message 1" }));
    heard.mockResolvedValue({ talk: [message(1, null)], more: false });
    fireEvent.click(within(talk()).getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1));
    await waitFor(() => expect(within(talk()).queryByText("The deploy key is in the notes.")).toBeNull());
    expect(items()[0].textContent).toMatch(/^your words \(message 1\), .*Removed /);
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(2));               // read again after the removal
  });

  it("a refused removal is said by the box, and the message stays as it was", async () => {
    heard.mockResolvedValue({ talk: [message(1, "Keep me.")], more: false });
    vi.spyOn(ControllerApi, "removeTalk").mockRejectedValue(new Error("That message is removed already."));
    draw(view());
    fireEvent.click(await within(talk()).findByRole("button", { name: "Remove message 1" }));
    fireEvent.click(within(talk()).getByRole("button", { name: "Remove it" }));
    expect((await within(talk()).findByRole("alert")).textContent).toBe("That message is removed already.");
    expect(within(talk()).getByText("Keep me.")).toBeTruthy();
  });

  it("says in the box line's i that the Manager's chat is given a message once at the most, as its next paragraph does", () => {
    // the integrating session's entry of 14:31 UTC on 2026-12-01: the first paragraph agrees with the second and the
    // code (the workspace gives each message once at the most; where many wait, the older are only counted)
    draw(view());
    fireEvent.click(within(talk()).getByRole("button", { name: "More about your messages" }));
    const paras = [...screen.getByRole("dialog", { name: "Your messages" }).querySelectorAll("p")]
      .map((q) => (q.textContent ?? "").replace(/\s+/g, " ").trim());
    expect(paras[0]).toBe("What you send is kept word for word as a numbered message, and given to the Manager's chat "
      + "once at the most. The Manager files a goal from whole paragraphs of it, and the goal stands here as your words, "
      + "marked as filed by the Manager.");
    expect(paras[1]).toContain("the older only counted, never given later");
  });

  it("says how a goal came, in fixed words", () => {
    expect(goalWhose(request("g", 1, "x", 1))).toBe("your words (goal 1)");
    expect(goalWhose(request("g", 2, "x", 1, { topic: { kind: "topic", by_press: false } })))
      .toBe("your words (goal 2, filed by the Manager from your messages)");
    expect(goalWhose(request("g", 3, "x", 1, { topic: { kind: "pressed", by_press: true } })))
      .toBe("your words (goal 3, made by your press from another session)");
    // touched: filed by the Manager, its checks attached by his press (the fixed list's D15)
    expect(goalWhose(request("g", 4, "x", 1, { topic: { kind: "topic", by_press: true } })))
      .toBe("your words (goal 4, filed by the Manager, with checks your press attached)");
  });

  it("offers a topic not yet planned the press that attaches checks, in the goal box's form", async () => {
    vi.spyOn(Api, "repos").mockResolvedValue({ repos: [{ name: "demo" }] } as never);
    const attach = vi.spyOn(ControllerApi, "attachChecks").mockResolvedValue(undefined as never);
    const topic = { kind: "topic", by_press: false };
    const { rerender } = draw(view({ requests: [
      request("g1", 1, "A goal from the box.", 1_790_000_010),
      request("g2", 2, "Planned already.", 1_790_000_020, { topic, requirements: ["r1"] }),
      request("g3", 3, "Withdrawn.", 1_790_000_030, { topic, withdrawn_at: 1_790_000_040 }),
      request("g4", 4, "Ship the notes.", 1_790_000_050, { topic }),
    ] }));
    expect(within(talk()).getAllByRole("button", { name: "Attach checks" })).toHaveLength(1);   // g4's alone
    fireEvent.click(within(talk()).getByRole("button", { name: "Attach checks" }));
    const form = within(talk()).getByRole("group", { name: "Checks for goal 4" });
    expect(within(form).getByText(ATTACH_LINE)).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "More about attaching checks" }));
    expect(screen.getByRole("dialog", { name: "Attaching checks" }).textContent)
      .toContain("The Manager can neither withdraw a goal your press touched nor file another in its place.");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Attaching checks" })).getByRole("button", { name: "Close" }));
    // what a check can reach, in one short line with its i: the goal box's whole notice is not drawn here
    expect(within(form).getByText(CHECKS_RISK_LINE)).toBeTruthy();
    expect(within(form).getByRole("button", { name: "More about checks" })).toBeTruthy();
    expect(within(form).queryByText(CHECKS_NOTICE)).toBeNull();
    expect(within(form).queryByText(PROTECTED_WORDS)).toBeNull();
    await within(form).findByRole("option", { name: "demo" });
    fireEvent.change(within(form).getByRole("combobox", { name: "Check 1's repository" }), { target: { value: "demo" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Check 1's name" }), { target: { value: "tests" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Check 1's command" }), { target: { value: "pytest -q" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Protected paths in demo, one a line" }),
      { target: { value: "infra/\n\n" } });
    fireEvent.click(within(form).getByRole("button", { name: "Attach" }));
    await waitFor(() => expect(attach).toHaveBeenCalledWith("g4",
      [{ repo: "demo", name: "tests", command: "pytest -q" }], [{ repo: "demo", paths: ["infra/"] }]));
    await waitFor(() => expect(within(talk()).queryByRole("group", { name: "Checks for goal 4" })).toBeNull());
    expect(read).toHaveBeenCalledTimes(1);                                    // the view read again
    // refused: the server's words, and the form stays with what was typed
    attach.mockRejectedValue(new Error("The topic with these checks: too many."));
    rerender(<ManagerTalk view={view({ requests: [request("g4", 4, "Ship the notes.", 1_790_000_050, { topic })] })}
      waiting={0} onApprovals={() => {}} />);
    fireEvent.click(within(talk()).getByRole("button", { name: "Attach checks" }));
    fireEvent.click(within(talk()).getByRole("button", { name: "Attach" }));
    expect((await within(talk()).findByRole("alert")).textContent).toBe("The topic with these checks: too many.");
    expect(within(talk()).getByRole("group", { name: "Checks for goal 4" })).toBeTruthy();
  });

  // the app's talk route over `all` (talk_of), `size` at a time, newest first, with its mark (the talk's state: the
  // messages removed, those the workspace holds, the topics standing); messages `k` down to 1; what is shown
  const page = (all: Talk[], size: number, before: number | null) => {
    const below = all.filter((m) => before === null || m.n < before).sort((a, b) => b.n - a.n);
    const topics = [...new Set(all.flatMap((m) => m.topics))];
    const mark = JSON.stringify({ removed: all.filter((m) => m.text === null).length,
      held: all.filter((m) => m.held).length, topics: [topics.length, Math.max(0, ...topics)] });
    return { talk: below.slice(0, size), more: below.length > size, mark };
  };
  const calls = () => heard.mock.calls.map((c: unknown[]) => c[0]);
  const taken = (all: Talk[], n: number) => all.map((m) => (m.n === n ? { ...m, held: true } : m));
  const numbered = (k: number) => Array.from({ length: k }, (_, i) => message(k - i, `Message ${k - i}.`));
  const numbers = () => items().map((li) => li.textContent?.match(/message (\d+)/)?.[1]).filter(Boolean);
  const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i));
  const anew = (rerender: ReturnType<typeof render>["rerender"]) =>
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);

  it("reads the gap new messages leave, and the pages below the newest again only where the mark moved", async () => {
    let all = numbered(4);
    heard.mockImplementation(async (before: number | null) => page(all, 2, before));
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    all = numbered(8);                                                         // four new messages, none taken
    anew(rerender);
    await within(talk()).findByText("Message 6.");
    // 6 and 5 were the gap: read before 7; the pages below it not read again, the talk's mark standing
    await waitFor(() => expect(calls()).toEqual([null, 3, null, 7]), { timeout: 3000 });
    expect(numbers()).toEqual(range(1, 8));
    // a message the workspace took moves the mark: the pages below the newest read again, before 7, 5 and 3
    all = taken(all, 8);
    anew(rerender);
    await waitFor(() => expect(calls()).toEqual([null, 3, null, 7, null, 7, 5, 3]), { timeout: 3000 });
    expect(numbers()).toEqual(range(1, 8));
    expect(within(talk()).queryByRole("button", { name: "Show older messages" })).toBeNull();
  });

  it("keeps nothing a span's read gives below the oldest held, and reads no page again while the mark stands", async () => {
    // cold read 4's finding 2: Show older stays the one way down, and a new view with nothing changed below the newest
    // page reads that page alone
    let all = numbered(8);
    heard.mockImplementation(async (before: number | null) => page(all, 2, before));
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 8.");
    all = taken(numbered(9), 9);                                               // a new message, taken: the mark moves
    anew(rerender);
    await within(talk()).findByText("Message 9.");
    await waitFor(() => expect(calls()).toEqual([null, null, 8]), { timeout: 3000 });   // the span below it, before 8
    expect(numbers()).toEqual(["7", "8", "9"]);                                // 6, which that read gave, not kept
    expect(within(talk()).getByRole("button", { name: "Show older messages" })).toBeTruthy();
    anew(rerender);                                                            // a new view, nothing changed
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(4), { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });   // time for a read below to be asked
    expect(calls()).toEqual([null, null, 8, null]);
    expect(numbers()).toEqual(["7", "8", "9"]);
  });

  it("reads a gap and Show older's page each on its own, whichever lands first", async () => {
    let all = numbered(9);
    const gap = later<{ talk: Talk[]; more: boolean }>();
    heard.mockImplementation(async (before: number | null) => (before === 12 ? gap.p : page(all, 2, before)));
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 9.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 6.");
    all = numbered(13);
    anew(rerender);
    await within(talk()).findByText("Message 13.");
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(12), { timeout: 3000 });       // the gap's read, in flight
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 4.");                             // Show older's page lands first
    await act(async () => { gap.give(page(all, 2, 12)); });                   // then the gap's
    await waitFor(() => expect(numbers()).toEqual(range(4, 13)), { timeout: 3000 });
    expect(within(talk()).getByRole("button", { name: "Show older messages" })).toBeTruthy();
  });

  it("says a read that fails, of a gap or of Show older's page, and Retry reads that again", async () => {
    let all = numbered(4);
    let down: number | null = null;
    heard.mockImplementation(async (before: number | null) => {
      if (before !== null && before === down) throw new Error("Bad gateway");
      return page(all, 2, before);
    });
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    all = numbered(8);
    down = 7;                                                                  // the gap's read fails
    anew(rerender);
    const line = await within(talk()).findByRole("status");
    expect(line.textContent).toBe("Your messages could not be read: Bad gatewayRetry");
    expect(numbers()).toEqual(["1", "2", "3", "4", "7", "8"]);
    // a new view with nothing changed below the newest page reads no span again, so the gap's failure is still said
    anew(rerender);
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(null), { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(within(talk()).getByRole("status").textContent).toBe("Your messages could not be read: Bad gatewayRetry");
    down = null;
    fireEvent.click(within(within(talk()).getByRole("status")).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(numbers()).toEqual(range(1, 8)), { timeout: 3000 });
    expect(within(talk()).queryByRole("status")).toBeNull();
    // Show older's page: its failure said, and Retry reads the page before the oldest again
    cleanup();
    all = numbered(4);
    down = 3;
    draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    const again = await within(talk()).findByRole("status");
    down = null;
    fireEvent.click(within(again).getByRole("button", { name: "Retry" }));
    await within(talk()).findByText("Message 1.");
    expect(heard.mock.calls.at(-1)?.[0]).toBe(3);
    expect(within(talk()).queryByRole("status")).toBeNull();
  });

  it("lets go of a failure of a span's read asked before a newer newest page landed, whose spans are read again", async () => {
    let all = numbered(4);
    const gap = later<{ talk: Talk[]; more: boolean }>();
    const nine = later<{ talk: Talk[]; more: boolean }>();
    let first = true;
    heard.mockImplementation(async (before: number | null) => {
      if (before === 7 && first) { first = false; return gap.p; }
      if (before === 9) return nine.p;
      return page(all, 2, before);
    });
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    all = numbered(8);
    anew(rerender);
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(7), { timeout: 3000 });        // the gap's read, in flight
    all = taken(numbered(10), 10);
    anew(rerender);                                                            // a newer newest page, mark moved
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(9), { timeout: 3000 });        // the spans below it read again
    await act(async () => { gap.fail(new Error("Bad gateway")); });           // the older gap's read fails now
    expect(within(talk()).queryByRole("status")).toBeNull();
    await act(async () => { nine.give(page(all, 2, 9)); });
    await waitFor(() => expect(numbers()).toEqual(range(1, 10)), { timeout: 3000 });
    expect(within(talk()).queryByRole("status")).toBeNull();
  });

  it("offers Show older by what the read that gave the oldest message said, whatever is read above it", async () => {
    let all = numbered(4);
    heard.mockImplementation(async (before: number | null) => page(all, 2, before));
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    all = taken(numbered(5), 5);                                               // one new message, taken
    anew(rerender);
    await within(talk()).findByText("Message 5.");
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(5), { timeout: 3000 });               // below it again: before 4, before 2
    expect(numbers()).toEqual(range(1, 5));
    expect(within(talk()).queryByRole("button", { name: "Show older messages" })).toBeNull();
    // Show older never pressed: the reads below the newest page go no lower than the oldest message held, so Show
    // older stays offered by what the page that gave it said
    cleanup();
    all = numbered(3);
    const from = heard.mock.calls.length;
    const { rerender: again } = draw(view());
    await within(talk()).findByText("Message 2.");
    expect(within(talk()).getByRole("button", { name: "Show older messages" })).toBeTruthy();
    all = taken(numbered(6), 6);
    anew(again);
    await within(talk()).findByText("Message 4.");
    await waitFor(() => expect(numbers()).toEqual(range(2, 6)), { timeout: 3000 });
    expect(within(talk()).getByRole("button", { name: "Show older messages" })).toBeTruthy();
    expect(calls().slice(from)).not.toContain(2);
    // Show older's page landing before a read of the newest page asked earlier
    cleanup();
    all = numbered(4);
    const newest = later<{ talk: Talk[]; more: boolean }>();
    let wait = false;
    heard.mockImplementation(async (before: number | null) => (wait && before === null ? newest.p : page(all, 2, before)));
    const { rerender: third } = draw(view());
    await within(talk()).findByText("Message 4.");
    wait = true;
    anew(third);
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    await act(async () => { newest.give(page(all, 2, null)); });
    expect(numbers()).toEqual(range(1, 4));
    expect(within(talk()).queryByRole("button", { name: "Show older messages" })).toBeNull();
  });

  it("shows a removal made on another device on every page held, once the view is read anew", async () => {
    let all = numbered(4);
    heard.mockImplementation(async (before: number | null) => page(all, 2, before));
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    all = [...numbered(4).slice(0, 3), message(1, null)];                     // removed on another device
    anew(rerender);
    await waitFor(() => expect(within(talk()).queryByText("Message 1.")).toBeNull(), { timeout: 3000 });
    expect(items()[0].textContent).toMatch(/^your words \(message 1\), .*Removed /);
    expect(within(talk()).queryByRole("button", { name: "Remove message 1" })).toBeNull();
    // and again at the next view: the same page is read again, its read of the view before let go
    all = [...numbered(4).slice(0, 2), message(2, null), message(1, null)];
    anew(rerender);
    await waitFor(() => expect(within(talk()).queryByText("Message 2.")).toBeNull(), { timeout: 3000 });
    expect(within(talk()).queryByRole("button", { name: "Remove message 2" })).toBeNull();
  });

  it("keeps a removal's answer over a read asked before it that lands after it", async () => {
    let all = numbered(4);
    const stale = later<{ talk: Talk[]; more: boolean }>();
    const after = later<{ talk: Talk[]; more: boolean }>();
    let phase: "read" | "below" | "removing" = "read";
    heard.mockImplementation(async (before: number | null) => {
      if (phase === "below" && before === 3) return stale.p;
      if (phase === "removing" && before === null) return after.p;
      return page(all, 2, before);
    });
    vi.spyOn(ControllerApi, "removeTalk").mockImplementation(async () => {
      all = [...numbered(4).slice(0, 3), message(1, null)];
      return message(1, null);
    });
    const { rerender } = draw(view());
    await within(talk()).findByText("Message 4.");
    fireEvent.click(within(talk()).getByRole("button", { name: "Show older messages" }));
    await within(talk()).findByText("Message 1.");
    phase = "below";
    all = taken(all, 4);                                                       // a message taken: the mark moves
    anew(rerender);                                                            // the page before 3 read again: held
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(3), { timeout: 3000 });
    phase = "removing";
    fireEvent.click(within(talk()).getByRole("button", { name: "Remove message 1" }));
    fireEvent.click(within(talk()).getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(within(talk()).queryByText("Message 1.")).toBeNull(), { timeout: 3000 });
    await waitFor(() => expect(heard.mock.calls.at(-1)?.[0]).toBe(null), { timeout: 3000 });     // read again after the removal: held
    // the read asked before the removal lands now, with the words it read then
    await act(async () => { stale.give({ talk: [message(2, "Message 2."), message(1, "Message 1.")], more: false }); });
    expect(within(talk()).queryByText("Message 1.")).toBeNull();
    expect(within(talk()).queryByRole("button", { name: "Remove message 1" })).toBeNull();
    await act(async () => { after.give(page(all, 2, null)); });
    expect(within(talk()).queryByText("Message 1.")).toBeNull();
  });

  it("offers no attach press while a hold is kept, live or ended, which the app refuses then", () => {
    // the app's holder_kept refuses a topic's checks with a hold live or ended: the page reads the same state
    for (const live of [true, false]) {
      draw(view({ controller: settings({ account: null }), holder: holder({ live }),
        requests: [request("g4", 4, "Ship the notes.", 1_790_000_050, { topic: { kind: "topic", by_press: false } })] }));
      expect(within(talk()).queryByRole("button", { name: "Attach checks" })).toBeNull();
      cleanup();
    }
  });

  it("says each message's state and a talk round's failure, with words for a workspace from before talk", async () => {
    heard.mockResolvedValueOnce({ talk: [message(2, "Two."), message(1, "One.", { held: true })], more: false,
      delivery: { error: "the workspace runs an image from before talk", at: 1_790_000_100, no_route: true } });
    const { rerender } = draw(view());
    await within(talk()).findByText("Two.");
    const said = items().map((li) => li.textContent ?? "");
    expect(said[0]).not.toContain(NOT_REACHED);                                // held by the workspace
    expect(said[1]).toContain(`${NOT_REACHED} \u00b7 Remove`);                // not yet
    expect(within(talk()).getByText(OLD_IMAGE)).toBeTruthy();
    heard.mockResolvedValueOnce({ talk: [message(2, "Two."), message(1, "One.", { held: true })], more: false,
      delivery: { error: "The workspace answered 502.", at: 1_790_000_200, no_route: false } });     // the app's words
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    await within(talk()).findByText("Your messages have not reached the workspace yet: The workspace answered 502.");
    heard.mockResolvedValueOnce({ talk: [message(2, "Two.", { held: true }), message(1, "One.", { held: true })],
      more: false, delivery: null });
    rerender(<ManagerTalk view={view()} waiting={0} onApprovals={() => {}} />);
    await waitFor(() => expect(within(talk()).queryByText(/not reached the workspace/)).toBeNull());
    expect(within(talk()).queryByText(NOT_REACHED)).toBeNull();
  });
});
