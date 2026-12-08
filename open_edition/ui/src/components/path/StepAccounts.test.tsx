import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Api, api, type AccountOwnerView, type AccountsView, type IdentityReport, type RiskTextView, type SessionRecord,
  type WorkspaceState } from "../../api";
import { useStore } from "../../store";
import { forgetAccountReads, NO_LANE_BY_ITSELF } from "../Connections";
import { forgetPage } from "../RiskTerms";
import { IDLE_EVERY, OR_RUNNING, SIGNING_EVERY, STEP1_LINE, StepAccounts } from "./StepAccounts";

// The path's step 1 against a fake of the app's account routes: the person's own program accounts as Connections
// has them, short; the four stops before an account is theirs; the notice at the step's foot; the way to step 2 with
// no account; and the workspace's start, which is a press in the step.

const OWN = "Use only your own accounts here, never a colleague's.";
const SEVERAL = "Nothing of Anthropic's that was read allows using several of your own accounts in turn";
const texts: RiskTextView[] = [
  { point: 6, title: "Adding a Claude Code account", quotations: [], unread: false, digest: "6".repeat(64),
    design: [{ case: null, text: `${OWN} The workspace cannot tell whose account a folder holds.` },
      { case: "seat", text: "If this organisation has its own settings, their hooks run in your workspace." }],
    cuts: [{ case: null, name: "own", text: OWN }] },
  { point: 2, title: "The relay among your accounts", quotations: [], unread: false, digest: "2".repeat(64),
    design: [{ case: null, text: `${SEVERAL}. The rest of the relay's text.` }],
    cuts: [{ case: null, name: "several", text: SEVERAL }] },
  { point: 16, title: "Reading who an account is, by itself", quotations: [], unread: false, digest: "f".repeat(64),
    design: [{ case: null, text: "This page starts that account's Claude Code once by itself." }] },
];
const RUNNING: WorkspaceState = { enabled: true, allowed: true, provider: "local", running: true, made: true };
const STOPPED: WorkspaceState = { enabled: true, allowed: true, provider: "fly", running: false, made: true };
const report: IdentityReport = { email: "ana@example.com", organization: null, plan: "Claude Max",
  token_source: "claude.ai", api_key_source: null, api_provider: "firstParty" };
const owner = (over: Partial<AccountOwnerView> = {}): AccountOwnerView => ({
  id: "d".repeat(32), account: "default", name: null, report, org_id: null, mismatch: null, state: "reported",
  grp: null, grp_kind: null, position: 0, in_relays: false, reserve_lifted: false, ready: false, windows: [],
  hold: null, ...over,
} as AccountOwnerView);
const accounts = (claudeIn: boolean, codex = true): AccountsView => ({
  claude: { active: "default", accounts: [{ id: "default", name: "Default", created_at: null, sessions: 0, usage: null,
    status: claudeIn ? { installed: true, signed_in: true, email: "ana@example.com", subscription: "max" }
      : { installed: true, signed_in: false } }] },
  codex: { active: "default", accounts: [{ id: "default", name: "Default", created_at: null, sessions: 0,
    usage: null, status: codex ? { installed: true, signed_in: true } : { installed: false } }] },
} as AccountsView);

let rows: AccountOwnerView[];
let calls: string[];
/** what the workspace says of its accounts, where a case sets it; else the store's own view is said back */
let served: AccountsView | null;
function serve() {
  calls = [];
  served = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method || "GET";
    const path = String(url).split("?")[0];
    calls.push(`${method} ${path}`);
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (path === "/api/ade/risks") return json({ texts });
    if (path === "/api/ade/agents/accounts" && method === "GET") return json({ accounts: rows });
    if (path === "/api/account/confirm" && method === "GET") return json({ needed: true, password: true, passkeys: 0 });
    if (path === "/api/ade/workspace/claude") return json({ installed: true, signed_in: true, email: "ana@example.com" });
    if (path === "/api/ade/workspace/accounts") return json(served ?? useStore.getState().accounts);
    return json({ detail: `no route for ${method} ${path}` }, 404);
  }));
}
const mount = (ws: WorkspaceState, view: AccountsView | null, over: Record<string, unknown> = {}) => {
  useStore.setState({ user: { id: "u1", email: "owner@example.test", can_sign_in_again: true }, ws, accounts: view,
    claude: { installed: true, signed_in: true, email: "ana@example.com" }, ...over } as never);
  const onContinue = vi.fn();
  const onRunning = vi.fn();
  render(<StepAccounts onContinue={onContinue} onRunning={onRunning} />);
  return { onContinue, onRunning };
};
const step = () => screen.getByRole("region", { name: "Step 1: your accounts" });
const next = () => within(step()).getByRole("button", { name: "Continue" }) as HTMLButtonElement;

beforeEach(() => { rows = []; serve(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();                 // a case's spy on the app's calls is not the next case's
  vi.unstubAllGlobals();
  localStorage.clear();
  forgetAccountReads();
  forgetPage();
  useStore.setState(useStore.getInitialState());
});

describe("the path's step 1, the accounts", () => {
  it("is a part that scrolls in itself and is what holds anything positioned in it: the two classes that make it so", () => {
    mount(RUNNING, accounts(false));
    // what the classes are for is measured in the built page, by the layout sweep outside this repository: a step
    // taller than the window scrolls in itself, and a line placed for a screen reader inside it would else be held
    // by the page's body and make the document scroll, the bar with it. Here, only that the step has both
    expect(step().classList.contains("relative")).toBe(true);
    expect(step().classList.contains("overflow-y-auto")).toBe(true);
  });

  it("is the first of three steps, with one short line and the rest behind its i", async () => {
    mount(RUNNING, accounts(true));
    expect(within(step()).getByRole("list", { name: "Step 1 of 3" })).toBeTruthy();
    expect(within(step()).getByText(STEP1_LINE)).toBeTruthy();
    expect(within(step()).queryByText(/their credentials stay on its volume/)).toBeNull();
    fireEvent.click(within(step()).getByRole("button", { name: "More about signing in your accounts" }));
    const more = within(step()).getByRole("dialog", { name: "Your accounts" });
    expect(within(more).getByText(/their credentials stay on its volume/)).toBeTruthy();
    expect(within(more).getByText(/An account counts as yours once who it is has been read/)).toBeTruthy();
    expect(within(more).getByText(/An account is\s+signed out, or removed, there too\./)).toBeTruthy();
    fireEvent.click(within(more).getByRole("button", { name: "Close" }));
    expect(within(step()).queryByRole("dialog", { name: "Your accounts" })).toBeNull();
    await waitFor(() => expect(within(step()).getByText(OWN)).toBeTruthy());
  });

  it("lists the person's own program accounts as Connections has them: Claude Code's and Codex's, and no other row", async () => {
    mount(RUNNING, accounts(true));
    const claude = within(step()).getByRole("region", { name: "Claude Code" });
    const codex = within(step()).getByRole("region", { name: "Codex" });
    expect(within(claude).getByText(/Signed in as ana@example.com/)).toBeTruthy();
    expect(within(codex).getByText(/Signed in/)).toBeTruthy();
    // no row for an API key or a teammate (the design's questions 8 and 14, as ruled)
    expect(step().textContent).not.toMatch(/API key|teammate/i);
    // what tunes an account is Connections': no circle, no order, no switch of the relay's, no sign-out, no note
    expect(within(step()).queryAllByRole("radio")).toEqual([]);
    expect(within(step()).queryByRole("button", { name: /Move .* (up|down)/ })).toBeNull();
    expect(within(step()).queryByRole("button", { name: /^Sign .* out/ })).toBeNull();
    expect(step().textContent).not.toMatch(/In tasks' relays|Use to the limit|Each account signs in on its own/);
    await waitFor(() => expect(calls).toContain("GET /api/ade/agents/accounts"));
  });

  it("shows a program that is signed out with its Sign in, which starts that program's own sign-in", async () => {
    mount(RUNNING, accounts(false, false));
    expect(within(step()).queryByRole("region", { name: "Codex" })).toBeNull();      // Codex is not installed: no row
    const claude = within(step()).getByRole("region", { name: "Claude Code" });
    expect(within(claude).getByText(/Not signed in/)).toBeTruthy();
    // nothing is asked of an account that is not signed in yet: its sign-in comes first
    expect(claude.textContent).not.toContain("Is this account yours?");
    expect(within(claude).queryByRole("button", { name: /Read who it is|Yes, it is mine/ })).toBeNull();
    fireEvent.click(within(claude).getByRole("button", { name: /Sign in/ }));
    await waitFor(() => expect(calls).toContain("POST /api/ade/workspace/sessions"));
  });

  it("holds Continue until an account is the person's own: read, said to be theirs, and its wait ended", async () => {
    rows = [owner()];
    const { onContinue } = mount(RUNNING, accounts(true));
    // who it is, read: the row asks whether it is theirs, the question alone in sight
    const claude = within(step()).getByRole("region", { name: "Claude Code" });
    expect(await within(claude).findByText("Is this account yours?")).toBeTruthy();
    expect(within(claude).getAllByText(/ana@example.com/).length).toBeGreaterThan(0);
    expect(within(claude).getByRole("button", { name: "Yes, it is mine" })).toBeTruthy();
    expect(claude.textContent).not.toContain("Until you confirm it");         // behind the question's i
    fireEvent.click(within(claude).getByRole("button", { name: "More about confirming an account" }));
    expect(within(claude).getByText("Until you confirm it, and its wait after that ends, it is in no relay."))
      .toBeTruthy();
    expect(next().disabled).toBe(true);
    // the proof: the confirmation asks for it, with each risk point's cut in sight and no text opened by itself
    fireEvent.click(within(claude).getByRole("button", { name: "Yes, it is mine" }));
    // the program's own account, the only one, is named by its program: the step shows no "Default"
    expect(await within(claude).findByText(/Confirming .Claude Code. as your own/)).toBeTruthy();
    expect(claude.textContent).not.toContain("Default");
    expect(within(claude).getAllByText(OWN).length).toBeGreaterThan(0);
    expect(within(claude).queryByText(/cannot tell whose account a folder holds/)).toBeNull();
    // the wait: its own line, with Cancel, and Continue still held
    cleanup();
    rows = [owner({ state: "held", hold: { id: "h1", kind: "task.account_own", takes_effect_at: Date.now() / 1000 + 180 } } as never)];
    const again = mount(RUNNING, accounts(true));
    expect(await within(step()).findByText(/It joins your tasks' relay at .*, unless you cancel it first\./)).toBeTruthy();
    expect(within(step()).getByRole("button", { name: /Cancel/ })).toBeTruthy();
    expect(next().disabled).toBe(true);
    // theirs: the row says so in a word, and Continue lights
    cleanup();
    rows = [owner({ state: "confirmed", grp: "personal", grp_kind: "personal", in_relays: true })];
    const done = mount(RUNNING, accounts(true));
    expect(await within(step()).findByText("Yours")).toBeTruthy();
    await waitFor(() => expect(next().disabled).toBe(false));
    fireEvent.click(next());
    expect(done.onContinue).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
    expect(again.onContinue).not.toHaveBeenCalled();
  });

  it("keeps risk point 6's cut at its foot, the text itself behind its i, and never a word of the page's own in its place", async () => {
    mount(RUNNING, accounts(true));
    expect(await within(step()).findByText(OWN)).toBeTruthy();
    expect(within(step()).queryByRole("dialog", { name: "Terms: Adding a Claude Code account" })).toBeNull();
    fireEvent.click(within(step()).getByRole("button", { name: "The terms: Adding a Claude Code account" }));
    const terms = within(step()).getByRole("dialog", { name: "Terms: Adding a Claude Code account" });
    expect(within(terms).getByText(/The workspace cannot tell whose account a folder holds\./)).toBeTruthy();
    // opened in the page's flow, under its cut: a box over the page is cut off by the bar where the step is tall
    expect(terms.parentElement!.className).toContain("[&>[role=dialog]]:static");
  });

  it("shows a second account's notices as cuts where one is added: the relay's and the account's own", async () => {
    rows = [owner({ state: "confirmed", grp: "personal", grp_kind: "personal", in_relays: true })];
    mount(RUNNING, accounts(true));
    const claude = within(step()).getByRole("region", { name: "Claude Code" });
    fireEvent.click(await within(claude).findByRole("button", { name: /Add another/ }));
    expect(await within(claude).findByText(SEVERAL)).toBeTruthy();
    expect(within(claude).getAllByText(OWN).length).toBeGreaterThan(0);
    expect(within(claude).queryByRole("dialog")).toBeNull();                  // cuts in sight; no text opened by itself
  });

  it("says, where a second account is added, that the Manager puts no lane on it by itself, and the relay's state", async () => {
    rows = [owner({ state: "confirmed", grp: "personal", grp_kind: "personal", in_relays: true })];
    const tasks = vi.spyOn(Api, "tasks").mockResolvedValue({ tasks: [], settings: { relay: false } } as never);
    mount(RUNNING, accounts(true));
    const claude = () => within(step()).getByRole("region", { name: "Claude Code" });
    expect(within(claude()).queryByText(NO_LANE_BY_ITSELF)).toBeNull();        // with the form that adds one, not before
    expect(tasks).not.toHaveBeenCalled();
    fireEvent.click(await within(claude()).findByRole("button", { name: /Add another/ }));
    expect(within(claude()).getByText(NO_LANE_BY_ITSELF)).toBeTruthy();
    expect(await within(claude()).findByText("This deployment's relay: off")).toBeTruthy();
    expect(within(claude()).queryByRole("button", { name: "More about the relay" })).toBeNull();
    // on, where the deployment set it: its i says what the relay does
    cleanup();
    tasks.mockResolvedValue({ tasks: [], settings: { relay: true } } as never);
    mount(RUNNING, accounts(true));
    fireEvent.click(await within(claude()).findByRole("button", { name: /Add another/ }));
    expect(await within(claude()).findByText("This deployment's relay: on")).toBeTruthy();
    fireEvent.click(within(claude()).getByRole("button", { name: "More about the relay" }));
    expect(within(claude()).getByText("The relay is on: when an account runs out of room, a task goes on on the next "
      + "of its group.")).toBeTruthy();
    // where its state cannot be read, nothing is said of it: never "off" by default
    cleanup();
    tasks.mockRejectedValue(new Error("no answer"));
    mount(RUNNING, accounts(true));
    fireEvent.click(await within(claude()).findByRole("button", { name: /Add another/ }));
    expect(within(claude()).getByText(NO_LANE_BY_ITSELF)).toBeTruthy();
    await act(async () => { await Promise.resolve(); });
    expect(within(claude()).queryByText(/This deployment's relay/)).toBeNull();
  });

  it("goes to step 2 with no account by its line: a running session needs none", () => {
    const { onRunning, onContinue } = mount(RUNNING, accounts(false));
    fireEvent.click(within(step()).getByRole("button", { name: OR_RUNNING }));
    expect(onRunning).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("carries the workspace's start where it is stopped: a press, and no account is read or listed before it", async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    mount(STOPPED, null, { startWorkspace: start });
    expect(within(step()).getByRole("heading", { name: /Your workspace is stopped/ })).toBeTruthy();
    expect(within(step()).getByText("An account signs in inside it.")).toBeTruthy();
    expect(within(step()).queryByRole("region", { name: "Claude Code" })).toBeNull();
    expect(next().disabled).toBe(true);
    expect(start).not.toHaveBeenCalled();                                     // opening the step starts none
    fireEvent.click(within(step()).getByRole("button", { name: /Start workspace/ }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.includes("/api/ade/workspace/"))).toEqual([]);         // nothing asked of it
    // the notice and the way to a running session stand whatever the workspace does
    expect(within(step()).getByRole("button", { name: OR_RUNNING })).toBeTruthy();
    await waitFor(() => expect(within(step()).getByText(OWN)).toBeTruthy());
  });

  it("lights Continue with the workspace stopped where an account is theirs already: the app's own rows say it", async () => {
    rows = [owner({ state: "confirmed", grp: "personal", grp_kind: "personal", in_relays: true })];
    const { onContinue } = mount(STOPPED, null);
    await waitFor(() => expect(next().disabled).toBe(false));
    expect(calls).toContain("GET /api/ade/agents/accounts");
    expect(calls.filter((c) => c.includes("/api/ade/workspace/"))).toEqual([]);         // and the workspace is not asked
    fireEvent.click(next());
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("opens the text whole at a Team's or an Enterprise's seat's confirmation, its seat's part with it", async () => {
    rows = [owner({ report: { ...report, plan: "Claude Team", organization: "Acme" } })];
    mount(RUNNING, accounts(true));
    const claude = within(step()).getByRole("region", { name: "Claude Code" });
    fireEvent.click(await within(claude).findByRole("button", { name: "Yes, it is mine" }));
    const terms = await within(claude).findByRole("dialog", { name: "Terms: Adding a Claude Code account" });
    // no cut keeps the seat's own caution, so the text stands whole, as in Connections
    expect(within(terms).getByText(/their hooks run in your workspace/)).toBeTruthy();
    expect(within(terms).getByText(/cannot tell whose account a folder holds/)).toBeTruthy();
  });

  it("looks at the accounts' sign-ins seldom while none signs in, and each few seconds while one does", async () => {
    vi.useFakeTimers();
    const refreshClaude = vi.fn().mockResolvedValue(undefined);
    const refreshAccounts = vi.fn().mockResolvedValue(undefined);
    mount(RUNNING, accounts(false), { refreshClaude, refreshAccounts });
    const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
    await pass(0);
    expect(refreshClaude).toHaveBeenCalledTimes(1);                           // at once, as the step shows
    await pass(IDLE_EVERY - SIGNING_EVERY);
    expect(refreshClaude).toHaveBeenCalledTimes(1);                           // nothing more while none signs in
    await pass(SIGNING_EVERY);
    // idle, the one look a minute is the one the rows draw from: each account's sign-in
    expect(refreshAccounts).toHaveBeenCalledTimes(2);
    expect(refreshClaude).toHaveBeenCalledTimes(1);
    // a sign-in runs: each look reads
    act(() => { useStore.setState({ signIns: [{ id: "1".repeat(12), program: "claude-sign-in", running: true }] as SessionRecord[] }); });
    await pass(3 * SIGNING_EVERY);
    expect(refreshAccounts).toHaveBeenCalledTimes(5);
    expect(refreshClaude).toHaveBeenCalledTimes(4);                           // and Claude Code's own with it
    // hidden, the page asks nothing
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    try {
      await pass(10 * SIGNING_EVERY);
      expect(refreshAccounts).toHaveBeenCalledTimes(5);
    } finally {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    }
    // shown again: both are read at once, since a sign-in may have ended while it was hidden and nothing read it
    act(() => { useStore.setState({ signIns: [] }); document.dispatchEvent(new Event("visibilitychange")); });
    expect(refreshAccounts).toHaveBeenCalledTimes(6);
    expect(refreshClaude).toHaveBeenCalledTimes(5);
    // and the idle minute is counted from that look
    await pass(IDLE_EVERY - SIGNING_EVERY);
    expect(refreshAccounts).toHaveBeenCalledTimes(6);
    await pass(SIGNING_EVERY);
    expect(refreshAccounts).toHaveBeenCalledTimes(7);
    expect(refreshClaude).toHaveBeenCalledTimes(5);
  });

  it("reads Claude Code's own sign-in once more as the step is left: the shell's strip draws from it", async () => {
    const refreshClaude = vi.fn().mockResolvedValue(undefined);
    const refreshAccounts = vi.fn().mockResolvedValue(undefined);
    mount(RUNNING, accounts(true), { refreshClaude, refreshAccounts });
    await waitFor(() => expect(refreshClaude).toHaveBeenCalledTimes(1));
    cleanup();                                                                // the step is left: on to step 2
    expect(refreshClaude).toHaveBeenCalledTimes(2);
    expect(refreshAccounts).toHaveBeenCalledTimes(1);                         // the rows are no longer drawn
  });

  it("says a sign-in that ended while the page was hidden as soon as it is shown again", async () => {
    const signIn = { id: "1".repeat(12), program: "claude-sign-in", sign_in: true, account: null, created_at: 1 };
    served = accounts(false);
    mount(RUNNING, accounts(false), { signIns: [{ ...signIn, running: true }] as SessionRecord[] });
    const claude = () => within(step()).getByRole("region", { name: "Claude Code" });
    expect(within(claude()).getByText(/Not signed in/)).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/ade/workspace/accounts")).toHaveLength(1));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    try {
      // signed in on the program's own page, in another tab: the workspace's sign-in ends, and nothing reads it
      served = accounts(true);
      const ended = { ...signIn, running: false, ended_at: Math.floor(Date.now() / 1000) };
      act(() => { useStore.setState({ signIns: [ended] as SessionRecord[] }); });
      expect(within(claude()).getByText(/The sign-in ended without signing it in/)).toBeTruthy();
    } finally {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    }
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(await within(claude()).findByText(/Signed in as ana@example.com/)).toBeTruthy();
    expect(claude().textContent).not.toContain("The sign-in ended without signing it in");
    expect(calls.filter((c) => c === "GET /api/ade/workspace/accounts")).toHaveLength(2);
  });
});

// The store's two looks at the accounts: one that asks each account's program (its sign-in), one that does not (the
// shell's, for the usage windows). Each account's sign-in is taken in the order the looks that carry one were asked.
describe("each account's sign-in, in the order the looks that carry one were asked", () => {
  const plain = (): AccountsView => {
    const view = accounts(true);
    for (const kind of ["claude", "codex"] as const) for (const row of view[kind].accounts) row.status = null;
    return view;
  };
  /** a workspace whose answers wait until the case lets each go, in the order it chooses */
  function slow() {
    const waiting: Array<{ plain: boolean; go: (view: AccountsView) => void }> = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => new Promise<Response>((resolve) => {
      if (!String(url).includes("/workspace/accounts")) return resolve(new Response("{}", { status: 200 }));
      waiting.push({ plain: String(url).includes("status=false"),
        go: (view) => resolve(new Response(JSON.stringify(view), { status: 200 })) });
    })));
    return waiting;
  }
  const signedIn = (kind: "claude" | "codex" = "claude") =>
    useStore.getState().accounts?.[kind].accounts[0].status?.signed_in;

  it("keeps the sign-ins of a look that lands after a newer one without them: a first look slower than the shell's", async () => {
    const waiting = slow();
    useStore.setState({ user: { id: "u1", email: "owner@example.test" }, accounts: null } as never);
    const full = useStore.getState().refreshAccounts();            // the step's, as it shows: each program is asked
    const shell = useStore.getState().refreshQuota();              // the shell's, a moment later: none is
    expect(waiting.map((w) => w.plain)).toEqual([false, true]);
    waiting[1].go(plain());
    await shell;
    expect(useStore.getState().accounts?.claude.accounts[0].status).toBeNull();          // "Checking"
    waiting[0].go(accounts(true));
    await full;
    expect(signedIn()).toBe(true);
    expect(signedIn("codex")).toBe(true);
  });

  it("takes a newer sign-in from such a look over what an older one read, and never an older look's over a newer", async () => {
    const waiting = slow();
    useStore.setState({ user: { id: "u1", email: "owner@example.test" }, accounts: accounts(false) } as never);
    const first = useStore.getState().refreshAccounts();           // asked first, and slow
    const shell = useStore.getState().refreshQuota();
    waiting[1].go(plain());
    await shell;
    expect(signedIn()).toBe(false);                                // the shell's look keeps what was read before
    await api("/api/ade/anything", { method: "POST" });            // the page wrote: a look asked now joins none before
    const second = useStore.getState().refreshAccounts();
    expect(second).not.toBe(first);
    const shellAgain = useStore.getState().refreshQuota();
    expect(waiting.map((w) => w.plain)).toEqual([false, true, false, true]);
    waiting[3].go(plain());
    await shellAgain;
    waiting[2].go(accounts(true));                                 // signed in since: the newer of the two says so
    await second;
    expect(signedIn()).toBe(true);
    waiting[0].go(accounts(false));                                // the older lands last, and says nothing any more
    await first;
    expect(signedIn()).toBe(true);
  });

  it("drops the sign-ins of a look older than one that landed in its turn", async () => {
    const waiting = slow();
    useStore.setState({ user: { id: "u1", email: "owner@example.test" }, accounts: null } as never);
    const first = useStore.getState().refreshAccounts();
    await api("/api/ade/anything", { method: "POST" });
    const second = useStore.getState().refreshAccounts();
    waiting[1].go(accounts(true));
    await second;
    expect(signedIn()).toBe(true);
    waiting[0].go(accounts(false));
    await first;
    expect(signedIn()).toBe(true);
  });
});
