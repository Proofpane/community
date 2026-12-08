import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkSessions } from "../../api";
import { ControllerApi, type ControllerView, type Manager, type Question, type Request, type Requirement }
  from "../../controller";
import { forgetManager } from "../../managerView";
import { useStore } from "../../store";
import { waits, type WaitsFrom } from "../../waits";
import { ManagerWaits } from "./ManagerWaits";

// The Manager's own items, a linked session's waiting and the agents' runs, as the one list (Approvals) shows them:
// each counted item is drawn, and each of the Manager's is decided where it stands.

const nothing: WaitsFrom = {
  records: [], approvals: [], sessionAsks: [], grantWidenings: [], proposals: [], links: null, agentsWaiting: 0,
};
const request = (id: string, n: number, text: string): Request => ({
  id, n, text, digest: "d", at: 1_790_000_000, go_at: null, withdrawn_at: null, requirements: [], checks: null,
  unchosen: [],
});
const manager = (over: Partial<Manager> = {}): Manager => ({
  state: "needs_owner", waits: null, waits_until: null, attempts: 2, failures: 0, for_owner: "asked", last: null,
  note: { text: "Which of the two branches?", cut: false, hidden_removed: 0, at: 1_790_000_100, by: "manager" },
  ...over,
});
const requirement = (id: string, goal: string, n: number, title: string,
  over: Partial<Requirement> = {}): Requirement => ({
  id, request: { id: goal, n }, title: { text: title, cut: false, hidden_removed: 0, by: "controller" },
  words: "the owner's words", acceptance: null, repos: [], state: "open", hold: false, confirm: true, go_at: null,
  waits_for_go: false, activity: "planned", planned_at: 1_790_000_050, closed_at: null, tasks: [], more_tasks: 0,
  checks: [], protected: [], left_out: [], share: 1, manager: null, ...over,
});
const question = (id: string, text: string): Question => ({
  id, requirement: null, text, cut: false, hidden_removed: 0, state: "open", asked_at: 1_790_000_200,
  answered_at: null, decision: null,
});
const view = (over: Partial<ControllerView> = {}): ControllerView => ({
  controller: null, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder: null,
  ...over,
});
const links: LinkSessions = {
  links: [{ id: "L1", name: "MacBook Pro" }] as LinkSessions["links"], questions: [], public_url: "https://pp.example",
  asks: [], waitings: [{ seq: 7, link_id: "L1", to: "owner" }, { seq: 8, link_id: "L9", to: "owner" }] as
    LinkSessions["waitings"],
};

let read: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  forgetManager();
  read = vi.spyOn(ControllerApi, "view").mockResolvedValue(view());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useStore.setState(useStore.getInitialState());
});

describe("what waits beside Approvals' own, in the one list", () => {
  it("draws nothing where none of it waits", () => {
    const { container } = render(<ManagerWaits w={waits(nothing, view())} />);
    expect(container.textContent).toBe("");
  });

  it("answers the Manager's question where it stands, a model's words marked as such", async () => {
    const answer = vi.spyOn(ControllerApi, "answer").mockResolvedValue(undefined as never);
    render(<ManagerWaits w={waits(nothing, view({ questions: [question("q1", "Main, or the release branch?")] }))} />);
    const card = screen.getByRole("group", { name: "The Manager asks you something" });
    expect(within(card).getByText("Main, or the release branch?")).toBeTruthy();
    expect(card.textContent).toContain("a model's words (a question)");
    const send = within(card).getByRole("button", { name: "Record the decision" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);                                     // nothing to send yet
    fireEvent.change(within(card).getByRole("textbox", { name: "Your decision on this question" }),
      { target: { value: "  The release branch.  " } });
    fireEvent.click(send);
    await waitFor(() => expect(answer).toHaveBeenCalledWith("q1", "The release branch."));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));           // the view read again at once
  });

  it("gives the go on a goal's plan, with the goal's own words and the sub-goals that wait", async () => {
    const go = vi.spyOn(ControllerApi, "go").mockResolvedValue(undefined as never);
    const v = view({
      requests: [request("g1", 3, "Ship the notes")],
      requirements: [requirement("r1", "g1", 3, "Draft the notes", { waits_for_go: true }),
        requirement("r2", "g1", 3, "Run the tests", { waits_for_go: true }),
        requirement("r3", "g1", 3, "Already going")],
    });
    render(<ManagerWaits w={waits(nothing, v)} />);
    const card = screen.getByRole("group", { name: "Goal 3 waits for your go" });
    expect(within(card).getByText("Ship the notes")).toBeTruthy();
    expect(card.textContent).toContain("the owner's words");
    expect(card.textContent).toContain("a model's words (the sub-goals that wait)");
    expect(within(card).getByText("Draft the notes")).toBeTruthy();
    expect(within(card).getByText("Run the tests")).toBeTruthy();
    expect(within(card).queryByText("Already going")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Give the go" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("g1"));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  });

  it("shows a sub-goal's manager that needs the person, with its note and its Resume", async () => {
    const resume = vi.spyOn(ControllerApi, "resume").mockResolvedValue(undefined as never);
    const v = view({ requirements: [requirement("r1", "g1", 2, "Merge the branches", { manager: manager() })] });
    render(<ManagerWaits w={waits(nothing, v)} />);
    const card = screen.getByRole("group", { name: "A sub-goal's manager needs you" });
    expect(card.textContent).toContain("from goal 2");
    expect(within(card).getByText("Merge the branches")).toBeTruthy();
    expect(card.textContent).toContain("Its last attempt needs you: read its note, then Resume it.");
    expect(within(card).getByText("Which of the two branches?")).toBeTruthy();
    fireEvent.change(within(card).getByRole("textbox", { name: "Your words for its manager's next attempt" }),
      { target: { value: "The first." } });
    fireEvent.click(within(card).getByRole("button", { name: /Resume/ }));
    await waitFor(() => expect(resume).toHaveBeenCalledWith("r1", "The first."));
  });

  it("says a refusal in the list, and leaves the words to send again", async () => {
    vi.spyOn(ControllerApi, "answer").mockRejectedValue(new Error("The Manager is stopped."));
    render(<ManagerWaits w={waits(nothing, view({ questions: [question("q1", "Which?")] }))} />);
    const box = screen.getByRole("textbox", { name: "Your decision on this question" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "This one." } });
    fireEvent.click(screen.getByRole("button", { name: "Record the decision" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The Manager is stopped.");
    expect(box.value).toBe("This one.");
    expect(read).not.toHaveBeenCalled();
  });

  it("names a linked session that waits and opens Linked sessions; a link it does not know is still listed", () => {
    useStore.setState({ links });
    const onChannel = vi.fn();
    render(<ManagerWaits w={waits({ ...nothing, links }, null)} onChannel={onChannel} />);
    const cards = screen.getAllByRole("group", { name: "A linked session waits for you" });
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("MacBook Pro waits for you: what it waits for is read in Linked sessions.");
    expect(cards[1].textContent).toContain("what it waits for is read in Linked sessions.");
    expect(cards[1].textContent).not.toContain("L9");                     // never an id in a name's place
    fireEvent.click(within(cards[0]).getByRole("button", { name: "Open Linked sessions" }));
    expect(onChannel).toHaveBeenCalledTimes(1);
  });

  it("asks for a repository where a lane needs one, with the way to add it", () => {
    const onRepository = vi.fn();
    const v = view({ controller: { account: "default" } as ControllerView["controller"],
      requests: [request("g1", 1, "Ship the notes")] });
    render(<ManagerWaits w={waits({ ...nothing, repos: 0 }, v)} onRepository={onRepository} />);
    const card = screen.getByRole("group", { name: "The Manager's lanes need a repository" });
    expect(card.textContent).toContain("A lane works in a repository, and your workspace has none yet.");
    fireEvent.click(within(card).getByRole("button", { name: "Add a repository" }));
    expect(onRepository).toHaveBeenCalledTimes(1);
  });

  it("counts the agents' runs that wait in one line that opens Agents", () => {
    const onAgents = vi.fn();
    const { rerender } = render(<ManagerWaits w={waits({ ...nothing, agentsWaiting: 1 }, null)} onAgents={onAgents} />);
    const card = () => screen.getByRole("group", { name: "Your agents' runs that wait for you" });
    expect(card().textContent).toContain("A run of one of your agents waits for you.");
    rerender(<ManagerWaits w={waits({ ...nothing, agentsWaiting: 3 }, null)} onAgents={onAgents} />);
    expect(card().textContent).toContain("3 of your agents' runs wait for you.");
    fireEvent.click(within(card()).getByRole("button", { name: "Open Agents" }));
    expect(onAgents).toHaveBeenCalledTimes(1);
  });
});
