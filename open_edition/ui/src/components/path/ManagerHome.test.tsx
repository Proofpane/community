import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Api, ApiError, type AccountOwnerView } from "../../api";
import { ControllerApi, type ControllerSettings, type ControllerView, type Holder,
  type HolderOffer } from "../../controller";
import { forgetManager, NO_VIEW_ANSWER, readManager, useManager } from "../../managerView";
import { useStore } from "../../store";
import { forgetPage } from "../RiskTerms";
import { FROM_BEFORE, ManagerHome } from "./ManagerHome";

// The Manager's home between its steps and its conversation: which of them shows is read from the Manager's view,
// but for step 2 while an act of it is under way, and after one that kept something (an account, a holder) before
// turning the Manager on was refused: the step is kept then, says what stands, and has its ways out.

// the page signs with a passkey here, and signing gives what the app's route takes
vi.mock("../../passkey", async (original) => ({
  ...(await original<typeof import("../../passkey")>()),
  signsHere: () => true,
  prepareHolder: vi.fn(async (to: string) => ({ payload: { to, expires_at: 1_790_604_800 },
    challenge: new Uint8Array(1), rpId: "pp.example", words: "", allow: [] })),
  signPrepared: vi.fn(async (p: { payload: unknown }) => ({ payload: p.payload, credential: { id: "AQ" } })),
}));

const owner = {
  id: "d".repeat(32), account: "default", name: null, state: "confirmed", grp: "personal", grp_kind: "personal",
  report: { email: "ana@example.com" }, in_relays: true,
} as unknown as AccountOwnerView;
const settings = (over: Partial<ControllerSettings> = {}) => ({
  state: "off", state_at: null, account: "default", account_confirmed: true, cap: 2, models: ["opus"], efforts: ["max"],
  chat_model: "opus", chat_effort: "xhigh", confirm_plans: false, session: null, open_sessions: 0, end_all: 0,
  version: 1, mirrored_version: 1, packet_at: null, packet_digest: null, packet_error: null, packet_error_at: null,
  refused: 0, refused_at: null, read_at: null, read_behind_at: null, read_error: null, read_error_at: null,
  mirror_error: null, mirror_error_at: null, managers_error: null, managers_error_at: null, ...over,
}) as ControllerSettings;
const view = (controller: ControllerSettings | null, holder: Holder | null = null): ControllerView => ({
  controller, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder,
});
const LINK = "a".repeat(32);
const holder: Holder = { link: LINK, name: "MacBook Pro", kind: "local", since: 1_790_000_000, until: 1_790_604_800,
  live: true, silent: false, last_heard_at: 1_790_000_000, notice: null };
const offer: HolderOffer = {
  settings_digest: "sha256:" + "d".repeat(64), life_most: 604800, holder: null,
  settings: { cap: 2, models: ["opus"], efforts: ["max"], confirm_plans: false },
  links: [{ id: LINK, name: "MacBook Pro", kind: "local", last_heard_at: 1_790_000_000, silent: false, offered: true,
    notice: null }],
};
const read = (v: ControllerView) => useManager.setState({ view: v, ready: true, error: null, none: false, absent: false });
const step2 = () => screen.queryByRole("region", { name: "Step 2: the Manager" });
const talk = () => screen.queryByRole("region", { name: "The Manager's conversation" });

beforeEach(() => {
  forgetManager();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "no route" }), { status: 404 })));
  vi.spyOn(Api, "taskAccounts").mockResolvedValue({ accounts: [owner] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetPage();
  useStore.setState(useStore.getInitialState());
});

describe("the Manager's home", () => {
  const start = () => within(step2()!).getByRole("button", { name: /Start the Manager/ }) as HTMLButtonElement;
  /** step 2 with its account kept and turning the Manager on refused: the view read after it is set, and off */
  const keptByARefusal = async (props: { again?: number } = {}) => {
    read(view(null));
    const save = vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
    const on = vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never)
      .mockRejectedValueOnce(new ApiError(409, "Confirm the account first."));
    const seen = vi.spyOn(ControllerApi, "view").mockResolvedValue(view(settings()));
    const drawn = render(<ManagerHome offered waiting={0} onApprovals={() => {}} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    expect((await within(step2()!).findByRole("alert")).textContent).toBe("Confirm the account first.");
    // the view was read at once and shows a Manager that is set, and off: the step is what keeps the page here
    await waitFor(() => expect(useManager.getState().view?.controller?.account).toBe("default"));
    await within(step2()!).findByRole("group", { name: "The Manager is set, and off" });
    return { save, on, seen, ...drawn };
  };

  it("keeps step 2, the refusal at its foot, where turning the Manager on is refused after its account was kept", async () => {
    const { save, on, seen } = await keptByARefusal();
    expect(save).toHaveBeenCalledWith({ account: "default" }, expect.any(AbortSignal));
    // the conversation would say only that the Manager is off: the step stays, with its refusal and what stands
    expect(step2()).toBeTruthy();
    expect(talk()).toBeNull();
    expect(within(step2()!).getByRole("group", { name: "The Manager is set, and off" })).toBeTruthy();
    // pressed again and taken: the conversation
    seen.mockResolvedValue(view(settings({ state: "on" })));
    fireEvent.click(start());
    await waitFor(() => expect(talk()).toBeTruthy());
    expect(on).toHaveBeenCalledTimes(2);
    expect(step2()).toBeNull();
  });

  it("lets a kept step go at its own way to the conversation, which says that the Manager is off", async () => {
    await keptByARefusal();
    fireEvent.click(within(step2()!).getByRole("button", { name: "Open its conversation" }));
    expect(talk()).toBeTruthy();
    expect(step2()).toBeNull();
  });

  it("lets a kept step go by itself once the view shows the Manager on: turned on from its switches, or elsewhere", async () => {
    await keptByARefusal();
    act(() => read(view(settings({ state: "stopped" }))));
    expect(step2()).toBeTruthy();                                             // set, and not on: the step stays
    act(() => read(view(settings({ state: "on" }))));
    expect(talk()).toBeTruthy();
    expect(step2()).toBeNull();
  });

  it("lets a kept step go at a press that asks for the Manager's home: the list's button, or a notice's link", async () => {
    const { rerender } = await keptByARefusal({ again: 3 });
    rerender(<ManagerHome offered waiting={0} onApprovals={() => {}} again={3} />);
    expect(step2()).toBeTruthy();                                             // drawn again, and nothing was pressed
    rerender(<ManagerHome offered waiting={0} onApprovals={() => {}} again={4} />);
    expect(talk()).toBeTruthy();
    expect(step2()).toBeNull();
  });

  it("keeps the step through an act: a read that shows the Manager set before turning it on is refused takes nothing", async () => {
    read(view(null));
    vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
    let refuse = (_: Error) => {};
    vi.spyOn(ControllerApi, "on").mockImplementation(() => new Promise((_, reject) => { refuse = reject; }) as never);
    vi.spyOn(ControllerApi, "view").mockResolvedValue(view(settings()));
    const { rerender } = render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    await waitFor(() => expect(ControllerApi.on).toHaveBeenCalledTimes(1));
    // the account is kept, and the summary's read lands before the app has answered the turning on
    act(() => read(view(settings())));
    expect(step2()).toBeTruthy();
    expect(talk()).toBeNull();
    // nor does a press for the Manager's home meanwhile: the act's own word of how it ended is still to come
    rerender(<ManagerHome offered waiting={0} onApprovals={() => {}} again={1} />);
    expect(step2()).toBeTruthy();
    await act(async () => { refuse(new ApiError(409, "Confirm the account first.")); });
    // the step that made the act is the one that says how it ended
    expect((await within(step2()!).findByRole("alert")).textContent).toBe("Confirm the account first.");
    expect(talk()).toBeNull();
  });

  // the second read's T3: what the step kept is not let go, nor the home's hold, in the middle of an act
  it("keeps what the step kept, and the step, through an act: a view that shows no Manager set meanwhile lets nothing go", async () => {
    const { on } = await keptByARefusal();
    let refuse = (_: Error) => {};
    on.mockImplementation(() => new Promise((_, reject) => { refuse = reject; }) as never);
    fireEvent.click(start());
    await waitFor(() => expect(on).toHaveBeenCalledTimes(2));
    act(() => read(view(null)));                             // the role taken back elsewhere, as the act waits
    expect(step2()).toBeTruthy();
    // nor is what it kept said as set meanwhile: the view no longer shows it
    expect(within(step2()!).queryByRole("group", { name: "The Manager is set, and off" })).toBeNull();
    act(() => read(view(settings())));                       // and set again: the act's own save, landed
    expect(step2()).toBeTruthy();
    expect(talk()).toBeNull();                               // the step is not taken away with its act under way
    await act(async () => { refuse(new ApiError(409, "Still not confirmed.")); });
    expect((await within(step2()!).findByRole("alert")).textContent).toBe("Still not confirmed.");
    expect(talk()).toBeNull();
  });

  // 4.345, the record's section 9a (S2): nothing was known of how an act ended, the action is pressed again, and a
  // view lands while that act is under way. The step is not left in the middle of its act, whatever that view shows
  it("does not leave step 2 while an act made with nothing known is under way, where a view read meanwhile shows the Manager on", async () => {
    read(view(null));
    const AWAY = new ApiError(0, "Cannot reach the server.");
    vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
    let fail = (_: Error) => {};
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(AWAY)
      .mockImplementation(() => new Promise((_, reject) => { fail = reject; }) as never);
    vi.spyOn(ControllerApi, "view").mockRejectedValue(AWAY);
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    expect((await within(step2()!).findByRole("alert")).textContent).toBe("Cannot reach the server. Press again.");
    fireEvent.click(start());                                // pressed again: that act is under way
    await waitFor(() => expect(on).toHaveBeenCalledTimes(2));
    act(() => read(view(settings({ state: "on" }))));        // a view read meanwhile shows the Manager on
    expect(step2()).toBeTruthy();
    expect(talk()).toBeNull();
    // the act ends with no answer: the home lets the kept step go then, since the view shows the Manager on
    await act(async () => { fail(AWAY); });
    await waitFor(() => expect(talk()).toBeTruthy());
    expect(step2()).toBeNull();
  });

  // N1: the read made at the refusal fails with the turning on (the server away for a moment); the view the page
  // holds was read before the act, and shows no Manager set
  it("says what the act landed where the read after the refusal fails too: the account's half", async () => {
    read(view(null));
    vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(503, "The app is busy."));
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(503, "The app is busy."));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    const kept = await within(step2()!).findByRole("group", { name: "The Manager is set, and off" });
    expect(kept.textContent).toContain("The Manager's account is set, and it is off.");
    expect(within(step2()!).getByRole("alert").textContent).toBe("The app is busy.");
    expect(useManager.getState().view?.controller).toBeNull();               // the view held is from before the act
    // so the way to the conversation is not offered yet: the home would draw nothing from a view with no Manager set
    expect(within(kept).queryByRole("button", { name: "Open its conversation" })).toBeNull();
    // a read lands, and shows what the act landed: the step stays, as it was, and the way to the conversation is there
    act(() => read(view(settings())));
    expect(within(step2()!).getByRole("group", { name: "The Manager is set, and off" })).toBeTruthy();
    expect(within(step2()!).getByRole("button", { name: "Open its conversation" })).toBeTruthy();
    expect(talk()).toBeNull();
  });

  it("says what the act landed where the read after the refusal fails too: a session's half, with nothing to sign again", async () => {
    read(view(null));
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer);
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(503, "The app is busy."));
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(503, "The app is busy."));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    fireEvent.click(await within(step2()!).findByRole("button", { name: "Choose a linked session" }));
    fireEvent.click(await within(step2()!).findByRole("radio", { name: "MacBook Pro" }));
    fireEvent.click(within(step2()!).getByRole("button", { name: "Review the choice" }));
    await within(step2()!).findByRole("group", { name: "Sign the Manager's holder" });
    fireEvent.click(within(step2()!).getByRole("button", { name: "Sign" }));
    const kept = await within(step2()!).findByRole("group", { name: "The Manager is set, and off" });
    expect(within(kept).getByRole("heading").textContent).toBe("The Manager is set, and it is off.");
    expect(kept.textContent).toContain("Your signature was taken: nothing is left to sign.");
    // nothing says the session holds the role, which no view has shown; and nothing offers a second signature
    expect(step2()!.textContent).not.toContain("holds the Manager's role");
    expect(within(step2()!).queryByRole("button", { name: /^Sign$|Review the choice/ })).toBeNull();
    expect(within(step2()!).queryAllByRole("radio")).toEqual([]);
    // the read lands at a later summary: the session is shown holding the role, and the step says so
    act(() => read(view(settings({ account: null }), holder)));
    expect(within(step2()!).getByText("MacBook Pro holds the Manager's role, and it is off.")).toBeTruthy();
    expect(talk()).toBeNull();
    expect(setHolder).toHaveBeenCalledTimes(1);
  });

  it("holds no step where nothing was kept: a save refused, and a Manager set elsewhere then shows its conversation", async () => {
    read(view(null));
    vi.spyOn(ControllerApi, "save").mockRejectedValue(new ApiError(409, "That account is not confirmed as your own."));
    const on = vi.spyOn(ControllerApi, "on");
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    expect((await within(step2()!).findByRole("alert")).textContent).toBe("That account is not confirmed as your own.");
    expect(on).not.toHaveBeenCalled();
    act(() => read(view(settings())));                       // set from its panel in another window, and off
    expect(talk()).toBeTruthy();
    expect(step2()).toBeNull();
  });

  // the holder's half, with a workspace (the path's step 2) and on a deployment that has none (its only step)
  for (const offered of [true, false]) {
    const where = offered ? "step 2" : "the only step, where the deployment has no workspace";
    it(`keeps ${where}, where a session was kept as the Manager and turning it on refused: it says so, and turns it on`, async () => {
      const name = offered ? "Step 2: the Manager" : "Step 1: the Manager";
      const step = () => screen.queryByRole("region", { name });
      read(view(null));
      vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer);
      const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
      const on = vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never)
        .mockRejectedValueOnce(new ApiError(409, "The linked session is not heard from."));
      const seen = vi.spyOn(ControllerApi, "view").mockResolvedValue(view(settings({ account: null }), holder));
      render(<ManagerHome offered={offered} waiting={0} onApprovals={() => {}} />);
      if (offered) fireEvent.click(screen.getByRole("button", { name: "Or choose a running session" }));
      fireEvent.click(await within(step()!).findByRole("button", { name: "Choose a linked session" }));
      fireEvent.click(await within(step()!).findByRole("radio", { name: "MacBook Pro" }));
      fireEvent.click(within(step()!).getByRole("button", { name: "Review the choice" }));
      await within(step()!).findByRole("group", { name: "Sign the Manager's holder" });
      fireEvent.click(within(step()!).getByRole("button", { name: "Sign" }));
      await within(step()!).findByText("MacBook Pro holds the Manager's role, and it is off.");
      expect(within(step()!).getByRole("alert").textContent).toBe("The linked session is not heard from.");
      // the view, read at once, shows the session as the holder: a Manager is set, and the step is what stays
      await waitFor(() => expect(useManager.getState().view?.holder?.link).toBe(LINK));
      expect(step()).toBeTruthy();
      expect(talk()).toBeNull();
      expect(within(step()!).queryByRole("button", { name: "Sign" })).toBeNull();
      seen.mockResolvedValue(view(settings({ account: null, state: "on" }), holder));
      fireEvent.click(within(step()!).getByRole("button", { name: "Turn it on" }));
      await waitFor(() => expect(talk()).toBeTruthy());
      expect(on).toHaveBeenCalledTimes(2);
      expect(setHolder).toHaveBeenCalledTimes(1);                             // signed once, never again
    });
  }

  it("lets a kept step go at its own way to the conversation where the deployment has no workspace too", async () => {
    read(view(null));
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer);
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "The linked session is not heard from."));
    vi.spyOn(ControllerApi, "view").mockResolvedValue(view(settings({ account: null }), holder));
    render(<ManagerHome offered={false} waiting={0} onApprovals={() => {}} />);
    const only = () => screen.queryByRole("region", { name: "Step 1: the Manager" });
    fireEvent.click(await within(only()!).findByRole("button", { name: "Choose a linked session" }));
    fireEvent.click(await within(only()!).findByRole("radio", { name: "MacBook Pro" }));
    fireEvent.click(within(only()!).getByRole("button", { name: "Review the choice" }));
    await within(only()!).findByRole("group", { name: "Sign the Manager's holder" });
    fireEvent.click(within(only()!).getByRole("button", { name: "Sign" }));
    const kept = await within(only()!).findByRole("group", { name: "The Manager is set, and off" });
    await waitFor(() => expect(useManager.getState().view?.holder?.link).toBe(LINK));
    fireEvent.click(within(kept).getByRole("button", { name: "Open its conversation" }));
    expect(talk()).toBeTruthy();
    expect(only()).toBeNull();
  });

  it("shows the conversation of a Manager that is set, with no step held", () => {
    read(view(settings({ state: "on" })));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    expect(talk()).toBeTruthy();
    expect(step2()).toBeNull();
  });

  // ---- 4.345, item 2: a read of the view that fails after one landed (the record's sections 2.1, A2, and 2.4, D1)
  const before = () => screen.queryByRole("status", { name: "What is shown may be from before" });

  it("says that what is shown may be from before where a read fails after one landed, with Retry; the word goes once a newer view lands", async () => {
    read(view(settings({ state: "on" })));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    expect(talk()).toBeTruthy();
    expect(before()).toBeNull();
    const asked = vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(500, "Internal Server Error"));
    await act(async () => { await readManager(); });
    // the conversation read before still stands, under its word
    expect(talk()).toBeTruthy();
    expect(before()!.textContent).toContain(FROM_BEFORE);
    // the words whole, once: they name no Manager, and are true over the steps and over the conversation
    expect(before()!.textContent).toContain(
      "What is shown here may be from before. It could not be read just now: Internal Server Error");
    // Retry reads at once; refused again, the word stays
    fireEvent.click(within(before()!).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(2));
    expect(before()).toBeTruthy();
    // a newer view lands, whoever asked for it (here a read as a summary makes by itself): the word goes
    asked.mockResolvedValue(view(settings({ state: "on" })));
    await act(async () => { await readManager(); });
    expect(before()).toBeNull();
    expect(talk()).toBeTruthy();
  });

  it("keeps what the person has typed as the word comes and goes: the conversation is not drawn anew", async () => {
    read(view(settings({ state: "on" })));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    const box = () => within(talk()!).getAllByRole("textbox")[0] as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "Ship the notes" } });
    const asked = vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(500, "Internal Server Error"));
    await act(async () => { await readManager(); });
    expect(before()).toBeTruthy();
    expect(box().value).toBe("Ship the notes");
    asked.mockResolvedValue(view(settings({ state: "on" })));
    await act(async () => { await readManager(); });
    expect(before()).toBeNull();
    expect(box().value).toBe("Ship the notes");
  });

  it("brings the conversation's end back into sight as the word comes and as it goes, where it was in sight", async () => {
    const seen = vi.fn();
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen(this); };
    try {
      read(view(settings({ state: "on" })));
      render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
      // the conversation's own end: the empty mark after its entries, and the box that scrolls it
      const end = [...talk()!.querySelectorAll("div")].filter((d) => !d.attributes.length && !d.childNodes.length).pop()!;
      const box = end.closest(".overflow-y-auto") as HTMLElement;
      const toEnd = () => seen.mock.calls.filter((c) => c[0] === end).length;
      const asked = vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(500, "Internal Server Error"));
      const first = toEnd();
      await act(async () => { await readManager(); });
      expect(before()).toBeTruthy();
      expect(toEnd()).toBe(first + 1);
      // the person has gone up to an earlier entry: the end is out of sight, and is not brought back as the word goes
      Object.defineProperties(box, { scrollHeight: { value: 1000, configurable: true },
        clientHeight: { value: 400, configurable: true } });
      box.scrollTop = 100;
      fireEvent.scroll(box);
      asked.mockResolvedValue(view(settings({ state: "on" })));
      await act(async () => { await readManager(); });
      expect(before()).toBeNull();
      expect(toEnd()).toBe(first + 1);
      // back at the end, it is kept in sight again as the word comes
      box.scrollTop = 600;
      fireEvent.scroll(box);
      asked.mockRejectedValue(new ApiError(500, "Internal Server Error"));
      await act(async () => { await readManager(); });
      expect(before()).toBeTruthy();
      expect(toEnd()).toBe(first + 2);
    } finally {
      Element.prototype.scrollIntoView = had;
    }
  });

  it("says so over the path's steps too, where the view shown has no Manager set", async () => {
    read(view(null));
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(0, "Cannot reach the server. Check your connection."));
    await act(async () => { await readManager(); });
    expect(before()!.textContent).toContain("Cannot reach the server.");
    expect(screen.getByRole("region", { name: "Step 1: your accounts" })).toBeTruthy();
  });

  it("says a first read that is not answered as one that failed, with Retry, in the place of the mark that turns without end", async () => {
    render(<ManagerHome offered waiting={0} onApprovals={() => {}} />);
    expect(screen.getByLabelText("Reading the Manager")).toBeTruthy();
    vi.spyOn(ControllerApi, "view").mockImplementation((signal) => new Promise((_, reject) => {
      const letGo = () => reject(new DOMException("let go", "AbortError"));
      if (signal?.aborted) letGo(); else signal?.addEventListener("abort", letGo);   // as a browser's request ends
    }));
    await act(async () => { await readManager(undefined, 30); });
    expect(screen.queryByLabelText("Reading the Manager")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(`The Manager could not be read just now: ${NO_VIEW_ANSWER}`);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(before()).toBeNull();                              // nothing was read before: no view is shown as from before
  });
});
