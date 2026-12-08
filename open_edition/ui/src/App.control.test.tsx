import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Api, ApiError, type AccountOwnerView, type ProofpaneStatus, type SessionRecord } from "./api";
import { App } from "./App";
import { ControllerApi } from "./controller";
import { takeSite } from "./proofpaneAudit";
import { fixtureMap, IDS } from "./sessionMapFixture";
import { browser, shellServer } from "./shellTestkit";
import { useStore } from "./store";

// The shell with the control view: the list of sessions collapses on a computer
// too, kept in the browser. Where no session is open the main panel shows the Manager's home, which is where the app
// opens (its path's steps until a Manager is set, its conversation after), and the control view, the map of every
// session and its agents, is one tap away: from the list's button or the palette. The whole App against a server of
// the test's own (shellTestkit.ts), on fake timers.

beforeAll(async () => {
  await Promise.all([import("./components/ControlView"), import("./components/CommandPalette"), import("./components/NewSession"),
    import("./components/path/ManagerHome"), import("./components/path/ManagerSwitches")]);
}, 60000);
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.setItem("pp-open-token", "test-token.sig");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.title = "";
  // a link a case left in the address is not the next case's
  history.replaceState(null, "", location.pathname + location.search);
  useStore.setState(useStore.getInitialState());
});

const pass = async (ms = 1000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
// a test that opens the palette waits for it as App.shell.test.tsx does, up to 15 seconds each time, so its own time
// is longer than vitest's 5 seconds
const list = () => screen.queryByRole("complementary", { name: "Sessions" });
const main = () => screen.getByRole("main");
const RUNNING = { enabled: true, allowed: true, provider: "fly", running: true, made: true };
// a session the map draws, stopped, so that opening it shows its pane and no terminal
const rec = { id: IDS.mine, program: "claude", repo: "demo", branch: `pp/${IDS.mine}`, base: "abc", task: "Make the map", created_at: 1,
  running: false, finished: null, exit_code: null, ended_at: null, chat: null } as unknown as SessionRecord;
const running = () => shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap() });
// to the control view, as a person goes: the list's button
const toControl = async () => {
  fireEvent.click(within(list()!).getByRole("button", { name: "Control view" }));
  await pass();
};
// the Manager as its route gives it once one is set on an account and turned on
const CONTROLLER = { state: "on", state_at: 1_790_000_000, account: "default", account_confirmed: true, cap: 4,
  models: ["opus"], efforts: ["high"], chat_model: "opus", chat_effort: "xhigh", confirm_plans: false, session: null,
  open_sessions: 0, end_all: 0, version: 1, mirrored_version: 1, packet_at: null, packet_digest: null,
  packet_error: null, packet_error_at: null, refused: 0, refused_at: null, read_at: null, read_behind_at: null,
  read_error: null, read_error_at: null, mirror_error: null, mirror_error_at: null };
const SET = { controller: CONTROLLER, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [],
  holder: null };

describe("the list of sessions", () => {
  it("hides on a computer, and stays hidden in this browser until it is shown again", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    expect(list()).toBeTruthy();
    await toControl();
    fireEvent.click(within(list()!).getByRole("button", { name: "Hide the list of sessions" }));
    expect(list()).toBeNull();
    expect(localStorage.getItem("pp-list-hidden")).toBe("1");
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    // the page opened again keeps it hidden
    cleanup();
    useStore.setState(useStore.getInitialState());
    render(<App />);
    await pass(2000);
    expect(list()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the list of sessions" }));
    expect(list()).toBeTruthy();
    expect(localStorage.getItem("pp-list-hidden")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show the list of sessions" })).toBeNull();
  });

  it("puts the keyboard on the button that undoes a hiding or a showing of the list, never lost with the one pressed", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    fireEvent.click(within(list()!).getByRole("button", { name: "Hide the list of sessions" }));
    await pass(10);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the list of sessions" }));
    fireEvent.click(screen.getByRole("button", { name: "Show the list of sessions" }));
    await pass(10);
    expect(document.activeElement).toBe(within(list()!).getByRole("button", { name: "Hide the list of sessions" }));
  });

  it("hides and shows from the palette too", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: /^Hide the list of sessions/ })).toBeTruthy(), { timeout: 15000 });
    fireEvent.click(screen.getByRole("option", { name: /^Hide the list of sessions/ }));
    expect(list()).toBeNull();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: /^Show the list of sessions/ })).toBeTruthy(), { timeout: 15000 });
    fireEvent.click(screen.getByRole("option", { name: /^Show the list of sessions/ }));
    expect(list()).toBeTruthy();
  }, 40000);

  it("hidden, has no rows for ⌥1–9 to open, and leaves the keyboard on the button that shows it when a session is closed", async () => {
    browser();
    const other = { ...rec, id: IDS.chat, task: "Ask about the gate", branch: `pp/${IDS.chat}` } as SessionRecord;
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec, other], map: fixtureMap() });
    render(<App />);
    await pass(2000);
    fireEvent.keyDown(window, { altKey: true, code: "Digit1", key: "1" });
    expect(useStore.getState().selected).not.toBeNull();            // shown, ⌥1 opens its first row
    act(() => { useStore.getState().select(null); });
    fireEvent.click(within(list()!).getByRole("button", { name: "Hide the list of sessions" }));
    fireEvent.keyDown(window, { altKey: true, code: "Digit1", key: "1" });
    fireEvent.keyDown(window, { altKey: true, code: "ArrowDown", key: "ArrowDown" });
    expect(useStore.getState().selected).toBeNull();                // hidden: no rows to go to
    // a session open while the list is hidden, closed from its header: the keyboard goes to what shows the list
    act(() => { useStore.getState().select(IDS.mine); });
    await pass();
    // pressed as a person presses it, the keyboard on it (a click alone leaves the keyboard where the hiding put it)
    const close = within(main()).getByRole("button", { name: "Close the session" });
    close.focus();
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    await pass(2000);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the list of sessions" }));
    // shown again, its rows are there for the keys again
    fireEvent.click(screen.getByRole("button", { name: "Show the list of sessions" }));
    await pass();
    fireEvent.keyDown(window, { altKey: true, code: "Digit1", key: "1" });
    expect(useStore.getState().selected).not.toBeNull();
  });

  it("is a phone's drawer as before, whatever this browser kept: no edge to show it, no button to hide it", async () => {
    localStorage.setItem("pp-list-hidden", "1");
    browser({ phone: true });
    running();
    render(<App />);
    await pass(2000);
    expect(screen.queryByRole("button", { name: "Show the list of sessions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    const drawer = screen.getByRole("dialog", { name: "Sessions" });
    expect(within(drawer).getByRole("complementary", { name: "Sessions" })).toBeTruthy();
    expect(within(drawer).queryByRole("button", { name: "Hide the list of sessions" })).toBeNull();
    // on a phone, the control view is the main panel's too, from the drawer's button, with no pop-out
    fireEvent.click(within(drawer).getByRole("button", { name: "Control view" }));
    await pass();
    expect(screen.queryByRole("dialog", { name: "Sessions" })).toBeNull();          // the drawer closed as it went
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /in a (tab|window) of its own/ })).toEqual([]);
  });
});

// Before the control view's cases: two of those load the page's code afresh (vi.resetModules), after which a
// part of the page first drawn then (the Manager's switches) would be a second copy of it, reading a store of its
// own. Drawn here first, each is the page's own.
describe("the Manager's home", () => {
  const home = (name: string) => within(main()).queryByRole("region", { name });

  it("is where the app opens: step 1 of the path until a Manager is set, with the list's button lit", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    expect(home("Step 1: your accounts")).toBeTruthy();
    expect(within(main()).getByRole("list", { name: "Step 1 of 3" })).toBeTruthy();
    expect(within(main()).getByText("Sign in the accounts your work may use.")).toBeTruthy();
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("aria-pressed")).toBe("true");
    // no Manager is set: nothing of it in the title bar yet
    expect(screen.queryByRole("button", { name: /^The Manager, / })).toBeNull();
    // a session opened takes the main panel; closed, the home is back, not the control view
    act(() => { useStore.getState().select(IDS.mine); });
    await pass();
    expect(home("Step 1: your accounts")).toBeNull();
    act(() => { useStore.getState().select(null); });
    await pass();
    expect(home("Step 1: your accounts")).toBeTruthy();
    // from the control view, the list's button comes back to it
    await toControl();
    expect(home("Step 1: your accounts")).toBeNull();
    fireEvent.click(within(list()!).getByRole("button", { name: "The Manager" }));
    await pass();
    expect(home("Step 1: your accounts")).toBeTruthy();
    expect(within(main()).queryByRole("region", { name: "The control view" })).toBeNull();
  });

  it("carries the workspace's start in step 1 where it is stopped: a press, never a start by itself", async () => {
    browser();
    const server = shellServer();
    render(<App />);
    await pass(10000);
    expect(home("Step 1: your accounts")).toBeTruthy();
    expect(server.calls.filter((c) => c === "POST /api/ade/workspace/start")).toEqual([]);   // opening starts none
    const step = within(home("Step 1: your accounts")!);
    expect(step.getByText("Your workspace is stopped")).toBeTruthy();
    expect((step.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(step.getByRole("button", { name: /Start workspace/ }));
    await pass(2000);
    expect(server.calls.filter((c) => c === "POST /api/ade/workspace/start")).toHaveLength(1);
  });

  it("goes to step 2 with no account by the line under the rows, and back to step 1 from there", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    fireEvent.click(within(main()).getByRole("button", { name: "Or choose a running session" }));
    await pass();
    expect(home("Step 2: the Manager")).toBeTruthy();
    expect(within(main()).getByRole("list", { name: "Step 2 of 3" })).toBeTruthy();
    expect(within(main()).getByText("No Claude Code account is yours yet.")).toBeTruthy();
    expect(within(main()).queryByText("Done:")).toBeNull();                  // step 1 was passed, not done: no tick
    expect((within(main()).getByRole("button", { name: /Start the Manager/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(main()).getByRole("button", { name: "Sign one in" }));
    await pass();
    expect(home("Step 1: your accounts")).toBeTruthy();
  });

  it("starts at step 2, the diagram two steps long, where the deployment gives the account no workspace", async () => {
    browser();
    shellServer({ ws: { enabled: false }, manager: null });
    render(<App />);
    await pass(2000);
    expect(home("Step 1: the Manager")).toBeTruthy();
    expect(within(main()).getByRole("list", { name: "Step 1 of 2" })).toBeTruthy();
    expect(home("Step 1: your accounts")).toBeNull();
    // no account signs in without a workspace: a new session is not offered, a running one is
    expect(within(main()).queryByText("A new session")).toBeNull();
    expect(within(main()).getByText("A running session")).toBeTruthy();
    // the routes' answer that this account has no Manager to read is an answer: the step is its set-up, and the
    // list's button says so, never that it is not read
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("title"))
      .toBe("The Manager: set it up");
  });

  it("is not shown to an account the deployment refuses a workspace: the panel that says so stands, as before", async () => {
    browser();
    shellServer({ ws: { enabled: true, allowed: false, detail: "Only an admin has a workspace here." }, manager: null });
    render(<App />);
    await pass(2000);
    // the Manager's routes, and those that choose a linked session, refuse this account: no step, no chooser
    expect(within(main()).getByRole("heading", { name: "No workspace on this deployment" })).toBeTruthy();
    expect(within(main()).queryByRole("list", { name: /^Step / })).toBeNull();
    expect(within(main()).queryByText("A running session")).toBeNull();
    expect(within(list()!).queryByRole("button", { name: "The Manager" })).toBeNull();
  });

  it("is the Manager's conversation once one is set, its name in the title bar opening its switches", async () => {
    browser();
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap(), manager: SET });
    render(<App />);
    await pass(2000);
    expect(home("The Manager's conversation")).toBeTruthy();
    expect(home("Step 1: your accounts")).toBeNull();
    expect(within(main()).getByRole("textbox", { name: "Tell the Manager" })).toBeTruthy();
    // its name and state stand in the bar; a press opens its switches, which the path does not show
    fireEvent.click(screen.getByRole("button", { name: "The Manager, on: its switches and settings" }));
    const switches = await vi.waitFor(() => screen.getByRole("dialog", { name: "The Manager" }), { timeout: 15000 });
    expect(within(switches).getByRole("button", { name: /Turn it off/ })).toBeTruthy();
    expect(within(switches).getByRole("button", { name: /Settings/ })).toBeTruthy();
    // and the control view is one tap from the conversation
    fireEvent.keyDown(window, { key: "Escape" });
    await pass();
    fireEvent.click(within(main()).getByRole("button", { name: /Every session and its agents/ }));
    await pass();
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
  }, 40000);

  it("lets a step kept by a refusal go at the list's The Manager: the conversation of a Manager that is set, and off", async () => {
    browser();
    const server = running();
    const mine = { id: "d".repeat(32), account: "default", name: null, state: "confirmed",
      report: { email: "ana@example.com" } } as unknown as AccountOwnerView;
    vi.spyOn(Api, "taskAccounts").mockResolvedValue({ accounts: [mine] });
    // the account is kept, as the app's view then shows, and turning the Manager on is refused
    vi.spyOn(ControllerApi, "save").mockImplementation(async () => {
      server.state.manager = { ...SET, controller: { ...CONTROLLER, state: "off" } };
      return undefined as never;
    });
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "Confirm the account first."));
    render(<App />);
    await pass(2000);
    fireEvent.click(within(main()).getByRole("button", { name: "Or choose a running session" }));
    await pass();
    fireEvent.click(within(main()).getByRole("button", { name: /Start the Manager/ }));
    await pass(6000);                                                       // a summary's read among it
    expect(home("Step 2: the Manager")).toBeTruthy();
    expect(within(home("Step 2: the Manager")!).getByRole("alert").textContent).toBe("Confirm the account first.");
    expect(home("The Manager's conversation")).toBeNull();
    fireEvent.click(within(list()!).getByRole("button", { name: "The Manager" }));
    await pass();
    expect(home("The Manager's conversation")).toBeTruthy();
    expect(home("Step 2: the Manager")).toBeNull();
  });

  it("says that the Manager could not be read where its first read fails, with Retry, and opens the path once one lands", async () => {
    browser();
    const server = shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap(), managerDown: true });
    render(<App />);
    await pass(2000);
    // said in the home, with what the app answered: never the control view in its place, never an empty home
    const unread = within(main()).getByRole("region", { name: "The Manager could not be read" });
    expect(within(unread).getByRole("alert").textContent).toBe("The Manager could not be read just now: The app is busy.");
    expect(within(main()).queryByRole("region", { name: "The control view" })).toBeNull();
    expect(home("Step 1: your accounts")).toBeNull();
    // its button in the list says no more than the home does: a Manager not read may be set, so never "set it up"
    const button = () => within(list()!).getByRole("button", { name: "The Manager" });
    expect(button().getAttribute("title")).toBe("The Manager: not read just now");
    // nor does the palette's line, from an open session; it comes back to the home, which says it
    act(() => { useStore.getState().select(IDS.mine); });
    await pass();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const line = await vi.waitFor(() => screen.getByRole("option", { name: "The Manager: not read just now" }),
      { timeout: 15000 });
    expect(screen.queryByRole("option", { name: /set it up/ })).toBeNull();
    fireEvent.click(line);
    await pass();
    const again = within(main()).getByRole("region", { name: "The Manager could not be read" });
    server.state.managerDown = false;
    fireEvent.click(within(again).getByRole("button", { name: "Retry" }));
    await pass(500);
    expect(home("Step 1: your accounts")).toBeTruthy();
    expect(within(main()).queryByRole("region", { name: "The Manager could not be read" })).toBeNull();
    expect(button().getAttribute("title")).toBe("The Manager: set it up");
  }, 40000);

  it("leaves the main panel as it was where the server has no Manager to read", async () => {
    browser();
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap(), managerOld: true });
    render(<App />);
    await pass(6000);
    // a server from before the Manager: no home to show, the control view where no session is open, as before
    expect(home("Step 1: your accounts")).toBeNull();
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    expect(within(list()!).queryByRole("button", { name: "The Manager" })).toBeNull();
    expect(within(list()!).getByRole("button", { name: "Control view" }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the control view", () => {
  it("opens from a link to #control, a notification's, in the place of the Manager's home", async () => {
    browser();
    running();
    window.location.hash = "#control";
    render(<App />);
    await pass(2000);
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    expect(within(list()!).getByRole("button", { name: "Control view" }).getAttribute("aria-pressed")).toBe("true");
    expect(window.location.hash).toBe("");                               // followed once, then gone from the address
  });

  const region = (name: string) => within(main()).queryByRole("region", { name });

  it("leaves the Manager's home at such a link where the workspace is stopped: what waits and its start are there", async () => {
    browser();
    const server = shellServer({ manager: SET });                         // the kit's workspace is stopped
    window.location.hash = "#control";
    render(<App />);
    await pass(2000);
    expect(region("The Manager's conversation")).toBeTruthy();
    expect(region("The control view")).toBeNull();
    // never the panel that offers a start alone, with the home gone until the list's button is pressed
    expect(within(main()).queryByRole("heading", { name: "Your workspace is stopped" })).toBeNull();
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("aria-pressed")).toBe("true");
    expect(window.location.hash).toBe("");
    expect(server.calls.filter((c) => c === "POST /api/ade/workspace/start")).toEqual([]);     // and starts nothing
  });

  it("leaves the Manager's home at such a link where the deployment has no workspace: a linked session needs none", async () => {
    browser();
    shellServer({ ws: { enabled: false }, manager: null });
    window.location.hash = "#control";
    render(<App />);
    await pass(2000);
    // the path's step for a running session, which says the deployment has no workspace: not that panel alone
    expect(region("Step 1: the Manager")).toBeTruthy();
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("aria-pressed")).toBe("true");
    expect(window.location.hash).toBe("");
  });

  it("falls back to the Manager's home where the control view was chosen and the workspace has stopped, and comes back with it", async () => {
    browser();
    const server = shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap(),
      manager: SET });
    render(<App />);
    await pass(2000);
    await toControl();
    expect(region("The control view")).toBeTruthy();
    server.state.ws = { ...server.state.ws, running: false };
    await pass(6000);
    // no control view stands: the home, which says the workspace is stopped and carries its start, never the
    // panel that offers a start alone
    expect(region("The Manager's conversation")).toBeTruthy();
    expect(within(main()).queryByRole("heading", { name: "Your workspace is stopped" })).toBeNull();
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("aria-pressed")).toBe("true");
    // running again: the control view the person chose is back
    server.state.ws = { ...server.state.ws, running: true };
    await pass(6000);
    expect(region("The control view")).toBeTruthy();
    // stopped again, and a notice's link followed: it asks for the Manager's home, which then stays
    server.state.ws = { ...server.state.ws, running: false };
    await pass(6000);
    await act(async () => { window.location.hash = "#control"; window.dispatchEvent(new Event("hashchange")); });
    await pass();
    expect(window.location.hash).toBe("");
    server.state.ws = { ...server.state.ws, running: true };
    await pass(6000);
    expect(region("The Manager's conversation")).toBeTruthy();
    expect(region("The control view")).toBeNull();
  }, 40000);

  it("lands on the Manager's home where such a link is followed on a state read before the workspace stopped", async () => {
    browser();
    const server = shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec], map: fixtureMap(),
      manager: SET });
    render(<App />);
    await pass(2000);
    // stopped since the page last read it (the page was hidden); the tap is followed at once, on what it knows
    server.state.ws = { ...server.state.ws, running: false };
    await act(async () => { window.location.hash = "#control"; window.dispatchEvent(new Event("hashchange")); });
    expect(window.location.hash).toBe("");
    await pass(6000);
    expect(region("The Manager's conversation")).toBeTruthy();
    expect(within(main()).queryByRole("heading", { name: "Your workspace is stopped" })).toBeNull();
  });

  it("opens the Manager's home at such a link while the workspace is starting", async () => {
    browser();
    shellServer({ ws: { enabled: true, allowed: true, provider: "fly", running: false, starting: true, made: true },
      manager: SET });
    window.location.hash = "#control";
    render(<App />);
    await pass(2000);
    expect(region("The Manager's conversation")).toBeTruthy();
    expect(region("The control view")).toBeNull();
    expect(window.location.hash).toBe("");
  });

  it("keeps such a link until the workspace's state is read, and follows it then, whatever is read with it", async () => {
    browser();
    shellServer({ manager: SET });
    render(<App />);
    await pass(2000);
    const ws = useStore.getState().ws;
    // as on a page whose workspace's state is not read yet: where the link lands is not known, so it is kept
    act(() => { useStore.setState({ ws: null }); });
    await act(async () => { window.location.hash = "#control"; window.dispatchEvent(new Event("hashchange")); });
    expect(window.location.hash).toBe("#control");
    // the state lands, and no list with it: the link is followed at once
    act(() => { useStore.setState({ ws }); });
    expect(window.location.hash).toBe("");
    expect(region("The Manager's conversation")).toBeTruthy();
  });

  it("is one tap from the Manager's home, and comes back from the list or the palette once a session is open", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    const control = () => within(main()).queryByRole("region", { name: "The control view" });
    // the app opens on the Manager's home; the control view is the list's button away
    expect(control()).toBeNull();
    expect(within(list()!).getByRole("button", { name: "Control view" }).getAttribute("aria-pressed")).toBe("false");
    await toControl();
    expect(control()).toBeTruthy();
    expect(within(main()).getByRole("listitem", { name: "Make the map" })).toBeTruthy();
    expect(within(list()!).getByRole("button", { name: "Control view" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(list()!).getByRole("button", { name: "The Manager" }).getAttribute("aria-pressed")).toBe("false");
    // a session opened from the map shows in its place, as one opened from the list does
    fireEvent.click(within(within(main()).getByRole("listitem", { name: "Make the map" })).getByRole("button", { name: "Make the map" }));
    await pass();
    expect(useStore.getState().selected).toBe(IDS.mine);
    expect(control()).toBeNull();
    expect(within(list()!).getByRole("button", { name: "Control view" }).getAttribute("aria-pressed")).toBe("false");
    // back from the list's button
    fireEvent.click(within(list()!).getByRole("button", { name: "Control view" }));
    await pass();
    expect(control()).toBeTruthy();
    expect(useStore.getState().selected).toBeNull();
    // and from the palette, once a session is open again
    act(() => { useStore.getState().select(IDS.mine); });
    await pass();
    expect(control()).toBeNull();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: /^Control view/ })).toBeTruthy(), { timeout: 15000 });
    fireEvent.click(screen.getByRole("option", { name: /^Control view/ }));
    await pass();
    expect(control()).toBeTruthy();
  }, 40000);

  it("clears every pane when its button is pressed, the sessions side by side too", async () => {
    browser();
    const other = { ...rec, id: IDS.chat, task: "Ask about the gate", branch: `pp/${IDS.chat}` } as SessionRecord;
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec, other], map: fixtureMap() });
    render(<App />);
    await pass(2000);
    act(() => { useStore.setState({ panes: [IDS.mine, IDS.chat], selected: IDS.chat }); });
    await pass();
    expect(within(main()).queryByRole("region", { name: "The control view" })).toBeNull();
    fireEvent.click(within(list()!).getByRole("button", { name: "Control view" }));
    await pass();
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    expect(useStore.getState().panes).toEqual([]);
  });

  it("offers New session in the newest listed session's repository where none is chosen, as when the page chose it", async () => {
    browser();
    const newer = { ...rec, id: IDS.chat, repo: "parser", task: "Ask about the gate", branch: `pp/${IDS.chat}` } as SessionRecord;
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }, { name: "parser" }], sessions: [rec, newer], map: fixtureMap() });
    render(<App />);
    await pass(2000);
    expect(useStore.getState().selected).toBeNull();
    await toControl();
    fireEvent.click(within(within(main()).getByRole("region", { name: "The control view" })).getByRole("button", { name: /New session/ }));
    await vi.waitFor(() => expect(screen.getByRole("combobox", { name: "Repository" })).toBeTruthy(), { timeout: 15000 });
    expect((screen.getByRole("combobox", { name: "Repository" }) as HTMLSelectElement).value).toBe("parser");
  }, 40000);

  it("signs the page out once another window of it takes their sign-in away (a pop-out answered 401, a sign-out in another tab)", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    expect(useStore.getState().user).not.toBeNull();
    // another key changed, or the sign-in still there: nothing happens
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "pp-theme", newValue: "light" })); });
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "pp-open-token", newValue: "test-token.sig" })); });
    expect(useStore.getState().user).not.toBeNull();
    localStorage.removeItem("pp-open-token");
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "pp-open-token", newValue: null })); });
    expect(useStore.getState().user).toBeNull();
    expect(within(document.body).queryByRole("region", { name: "The control view" })).toBeNull();
  });

  it("signs the page out too once another tab clears the whole of the site's storage, the sign-in with it", async () => {
    browser();
    running();
    render(<App />);
    await pass(2000);
    // the whole storage cleared is a change of no one key (the event's key is null): with the sign-in still there,
    // nothing happens
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: null })); });
    expect(useStore.getState().user).not.toBeNull();
    localStorage.clear();
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: null })); });
    expect(useStore.getState().user).toBeNull();
  });

  it("keeps its sign-in when the server cannot be reached as it loads, or answers that it failed, so the page's other tabs are not signed out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await useStore.getState().boot();
    expect(useStore.getState().booted).toBe(true);
    expect(localStorage.getItem("pp-open-token")).toBe("test-token.sig");
    // a server that failed (its own 500) says nothing of the sign-in either
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Something failed." }), { status: 500 })));
    await useStore.getState().boot();
    expect(localStorage.getItem("pp-open-token")).toBe("test-token.sig");
    // the server's own no lets it go, as before
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Sign in first." }), { status: 401 })));
    await useStore.getState().boot();
    expect(localStorage.getItem("pp-open-token")).toBeNull();
  });

  it("keeps it so in the phone app too, which keeps its sign-in as a browser does, with the server it was given", async () => {
    vi.stubEnv("MODE", "phone");
    vi.resetModules();
    try {
      const inThePhoneApp = await import("./store");
      localStorage.setItem("pp-open-server", "https://pp.example");
      const asked: string[] = [];
      vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => { asked.push(String(input)); throw new TypeError("Failed to fetch"); }));
      await inThePhoneApp.useStore.getState().boot();
      expect(asked).toEqual(["https://pp.example/api/auth/me"]);
      expect(inThePhoneApp.useStore.getState().booted).toBe(true);
      expect(localStorage.getItem("pp-open-token")).toBe("test-token.sig");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("puts no agent's name in the tab's title or a notification, while the page notifies what waits", async () => {
    browser();
    const shown: unknown[][] = [];
    class Note { static permission = "granted"; constructor(...args: unknown[]) { shown.push(args); } }
    vi.stubGlobal("Notification", Note);
    const server = running();
    let visible = true;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (visible ? "visible" : "hidden") });
    try {
      render(<App />);
      await pass(2000);
      await toControl();
      await pass(3000);
      expect(within(main()).getByRole("listitem", { name: "Make the map" })).toBeTruthy();
      // the page goes to the background, and the session starts to wait for the person: the page says so
      visible = false;
      server.state.sessions = [{ ...rec, running: true, activity: { state: "waiting", at: 2, tool: "Bash", kind: "permission_prompt" } } as unknown as SessionRecord];
      await pass(20_000);
      expect(shown.length).toBeGreaterThan(0);
      const words = JSON.stringify(shown) + document.title;
      for (const name of ["Explore the routes", "Run the tests", "Stopped halfway", "Read every route"]) expect(words).not.toContain(name);
    } finally {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    }
  }, 40000);

  it("shows the first steps where the workspace has no session to draw yet", async () => {
    browser();
    shellServer({ ws: RUNNING });
    render(<App />);
    await pass(2000);
    await toControl();
    await pass(3000);
    expect(within(main()).getByRole("region", { name: "The control view" })).toBeTruthy();
    expect(within(main()).getByText("Get started")).toBeTruthy();
  });

  it("is not there while the workspace does not run: the list's button neither", async () => {
    browser();
    shellServer();
    render(<App />);
    await pass(2000);
    expect(within(main()).queryByRole("region", { name: "The control view" })).toBeNull();
    expect(within(list()!).queryByRole("button", { name: "Control view" })).toBeNull();
  });
});

describe("a session's audit in Proofpane One", () => {
  const paired = { paired: true, plugin: true, name: "proofpane-core", skills: [], cloud_url: "https://api.example.test",
    device_id: "0f8f6c2e-9d3b-4c1a-8e2f-5b6a7c8d9e01", device_name: "box", paired_at: null, holds: [], site_url: "https://app.example.test",
    mcp: { given: false, why: "machine" }, accounts: [] } as ProofpaneStatus;

  it("is a link in a Claude Code or Codex session's header once paired with a site this browser took, in no shell's", async () => {
    browser();
    takeSite(paired);
    const codex = { ...rec, id: IDS.codex, program: "codex", task: "Ask about the gate", branch: `pp/${IDS.codex}` } as SessionRecord;
    const shell = { ...rec, id: IDS.shell, program: "shell", task: "A shell", branch: `pp/${IDS.shell}` } as SessionRecord;
    shellServer({ ws: RUNNING, repos: [{ name: "demo" }], sessions: [rec, codex, shell], map: fixtureMap(), proofpane: paired });
    render(<App />);
    await pass(2000);
    act(() => { useStore.setState({ panes: [IDS.mine, IDS.codex, IDS.shell], selected: IDS.mine }); });
    await pass();
    const links = within(main()).getAllByRole("link", { name: "This session in Proofpane One's audit at app.example.test" });
    expect(links.map((l) => l.getAttribute("href")).sort()).toEqual([
      `https://app.example.test/audit?session=${IDS.mine}`,
      `https://app.example.test/audit?session=${IDS.codex}`,
    ].sort());
  });
});
