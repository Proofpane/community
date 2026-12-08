import { act as rtlAct, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Api, ApiError, type AccountOwnerView, type RiskTextView } from "../../api";
import { ControllerApi, type ControllerSettings, type ControllerView, type HolderOffer } from "../../controller";
import { forgetManager, useManager } from "../../managerView";
import { signPrepared } from "../../passkey";
import { useStore } from "../../store";
import { LINKED_WORDS } from "../ControllerPanel";
import { forgetPage } from "../RiskTerms";
import { STEPS_NO_WORKSPACE } from "./parts";
import { ACCOUNT_IS, ACCOUNT_IS_OFF, ACCOUNT_KEPT, AS_IT_WAS, AS_READ, HOLDS_AND_OFF, IN_A_BROWSER, NO_ACCOUNT_YET,
  NO_ANSWER, NO_ANSWER_BACK, NOT_ON_THIS_MAC,
  NOT_SET_AFTER, NOT_THE_APPS, NOTHING_TO_SIGN, OPEN_CONVERSATION, SET_AND_OFF, SET_ONLY, SIGNED_CHOICE, STEP2_LINE, StepManager,
} from "./StepManager";

// The path's step 2: a new session on an account that is the person's own, or a running session where the page can
// sign; one filled action, which turns the Manager on, with risk point 7's cut in sight at that press.

// whether the page can sign with a passkey (passkey.ts's signsHere), and what signing gives, as each case sets it
const sign = vi.hoisted(() => ({ here: false }));
vi.mock("../../passkey", async (original) => ({
  ...(await original<typeof import("../../passkey")>()),
  signsHere: () => sign.here,
  prepareHolder: vi.fn(async (to: string) => ({ payload: { to, expires_at: 1_790_604_800 }, challenge: new Uint8Array(1),
    rpId: "pp.example", words: "", allow: [] })),
  signPrepared: vi.fn(async (p: { payload: unknown }) => ({ payload: p.payload, credential: { id: "AQ" } })),
}));

const UNWATCHED = "Nothing of Anthropic's that was read explicitly permits a program to run Claude Code on your "
  + "subscription while nobody is there.";
const texts: RiskTextView[] = [{ point: 7, title: "Work while nobody watches", quotations: [], unread: false,
  digest: "7".repeat(64), design: [{ case: null, text: UNWATCHED }], cuts: [{ case: null, name: "whole", text: UNWATCHED }] }];
const account = (id: string, email: string, state: AccountOwnerView["state"] = "confirmed") => ({
  id: id.repeat(32).slice(0, 32), account: id === "d" ? "default" : id.repeat(12), name: null, state,
  report: { email, organization: null, plan: "Claude Max" },
}) as unknown as AccountOwnerView;
const NOTICE = "Proofpane holds none of this session's own calls: only the acts it makes as the Manager, through "
  + "the app's checked routes.";
const offer = (): HolderOffer => ({
  settings_digest: "sha256:" + "d".repeat(64), life_most: 604800, holder: null,
  settings: { cap: 2, models: ["opus"], efforts: ["max"], confirm_plans: false },
  links: [
    { id: "a".repeat(32), name: "MacBook Pro", kind: "local", last_heard_at: 1_790_000_000, silent: false, offered: true, notice: null },
    { id: "b".repeat(32), name: "Research notes", kind: "cloud", last_heard_at: 1_790_000_000, silent: false, offered: true, notice: NOTICE },
    { id: "c".repeat(32), name: "Quiet", kind: "local", last_heard_at: 1_780_000_000, silent: true, offered: false, notice: null },
  ],
});
const view: ControllerView = {
  controller: null, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder: null,
};
/** the view once the Manager's account is set and it is off, as the app serves it after a save */
const viewSet: ControllerView = { ...view, controller: { state: "off", account: "default", account_confirmed: true,
  cap: 2, models: ["opus"], efforts: ["max"], chat_model: "opus", chat_effort: "xhigh", confirm_plans: false,
  session: null, open_sessions: 0, version: 1, mirrored_version: 1 } as ControllerSettings };
const step = () => screen.getByRole("region", { name: /^Step \d: the Manager$/ });
const act = () => within(step()).getByRole("button", { name: /Start the Manager|Review the choice|^Sign$/ }) as HTMLButtonElement;

let owners: AccountOwnerView[];
beforeEach(() => {
  sign.here = false;
  owners = [account("d", "ana@example.com")];
  forgetManager();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).startsWith("/api/ade/risks")
    ? new Response(JSON.stringify({ texts })) : new Response(JSON.stringify({ detail: "no route" }), { status: 404 }))));
  vi.spyOn(Api, "taskAccounts").mockImplementation(async () => ({ accounts: owners }));
  vi.spyOn(ControllerApi, "view").mockResolvedValue(view);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetPage();
  useStore.setState(useStore.getInitialState());
});

describe("the path's step 2, the Manager", () => {
  it("offers a new session on each account that is the person's own, and starts the Manager on the one chosen", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com"), account("f", "other@example.com", "held")];
    const order: string[] = [];
    const save = vi.spyOn(ControllerApi, "save").mockImplementation(async () => { order.push("save"); return undefined as never; });
    const on = vi.spyOn(ControllerApi, "on").mockImplementation(async () => { order.push("on"); return undefined as never; });
    const onSet = vi.fn();
    render(<StepManager at={2} workspace onSet={onSet} />);
    expect(within(step()).getByRole("list", { name: "Step 2 of 3" })).toBeTruthy();
    expect(within(step()).getByText(STEP2_LINE)).toBeTruthy();
    const rows = await within(step()).findAllByRole("radio");
    // an account that still waits is not the person's own yet: not offered
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Start one now");
    expect(rows[0].textContent).toContain("ana@example.com");
    expect(rows[1].textContent).toContain("work@example.com");
    expect(step().textContent).not.toContain("other@example.com");
    expect(rows[0].getAttribute("aria-checked")).toBe("true");                // the first, until they choose
    fireEvent.click(rows[1]);
    expect(rows[1].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(act());
    // the account is set, then the Manager is turned on, then its view is read again
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({ account: "e".repeat(12) }, expect.any(AbortSignal));
    expect(on).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["save", "on"]);
    expect(ControllerApi.view).toHaveBeenCalled();
  });

  it("keeps risk point 7's cut in sight at the press that turns the Manager on, its text behind its i", async () => {
    render(<StepManager at={2} workspace />);
    expect(await within(step()).findByText(UNWATCHED)).toBeTruthy();
    expect(within(step()).queryByRole("dialog", { name: "Terms: Work while nobody watches" })).toBeNull();
    fireEvent.click(within(step()).getByRole("button", { name: "The terms: Work while nobody watches" }));
    const terms = within(step()).getByRole("dialog", { name: "Terms: Work while nobody watches" });
    expect(terms.parentElement!.className).toContain("[&>[role=dialog]]:static");   // in the page's flow, under its cut
    expect(act().disabled).toBe(false);                                       // the press works with it open
  });

  it("says a refusal in the step, and leaves the choice to make again", async () => {
    vi.spyOn(ControllerApi, "save").mockRejectedValue(new ApiError(409, "That account is not confirmed as your own."));
    const on = vi.spyOn(ControllerApi, "on");
    const onSet = vi.fn();
    const onHold = vi.fn();
    render(<StepManager at={2} workspace onSet={onSet} onHold={onHold} />);
    await within(step()).findAllByRole("radio");
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe("That account is not confirmed as your own.");
    expect(on).not.toHaveBeenCalled();
    expect(onSet).not.toHaveBeenCalled();
    // nothing was kept: the home holds the step through the act alone, and nothing says a Manager is set
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", null]);
    expect(within(step()).queryByRole("group", { name: "The Manager is set, and off" })).toBeNull();
  });

  it("says that the Manager's account is set and it is off where the account was kept and turning it on refused", async () => {
    const save = vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never)
      .mockResolvedValueOnce(undefined as never).mockRejectedValueOnce(new ApiError(409, "The app is busy."));
    const on = vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never)
      .mockRejectedValueOnce(new ApiError(409, "Confirm the account first."));
    const [onSet, onHold, onOpen] = [vi.fn(), vi.fn(), vi.fn()];
    vi.spyOn(ControllerApi, "view").mockResolvedValue(viewSet);
    render(<StepManager at={2} workspace onSet={onSet} onHold={onHold} onOpen={onOpen} />);
    await within(step()).findAllByRole("radio");
    expect(within(step()).queryByRole("group", { name: "The Manager is set, and off" })).toBeNull();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe("Confirm the account first.");
    const kept = await within(step()).findByRole("group", { name: "The Manager is set, and off" });
    expect(kept.textContent).toContain(ACCOUNT_KEPT);
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    expect(ControllerApi.view).toHaveBeenCalled();                            // the view, read at once: it is set now
    // the choice stands, to make again; and the conversation of the Manager that is set is one press away
    expect(within(step()).getAllByRole("radio").length).toBeGreaterThan(0);
    fireEvent.click(within(kept).getByRole("button", { name: OPEN_CONVERSATION }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    // an act after it that keeps nothing (its save refused) leaves what the first kept: still set, still held
    fireEvent.click(act());
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe("The app is busy."));
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept", "acting", "kept"]);
    expect(within(step()).getByRole("group", { name: "The Manager is set, and off" })).toBeTruthy();
    expect(on).toHaveBeenCalledTimes(1);
    // while an act is under way the way to the conversation is not offered: the step that made it says how it ended
    let land = () => {};
    save.mockImplementationOnce(() => new Promise((r) => { land = () => r(undefined as never); }) as never);
    fireEvent.click(act());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    const open = () => within(step()).getByRole("button", { name: OPEN_CONVERSATION }) as HTMLButtonElement;
    expect(open().disabled).toBe(true);
    land();
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(on).toHaveBeenCalledTimes(2);
  });

  it("says what it kept where the view could not be read after the refusal: its save had landed", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "Confirm the account first."));
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new Error("The app is busy."));
    render(<StepManager at={2} workspace />);
    await within(step()).findAllByRole("radio");
    fireEvent.click(act());
    const kept = await within(step()).findByRole("group", { name: "The Manager is set, and off" });
    expect(kept.textContent).toContain(ACCOUNT_KEPT);
    expect(within(step()).getByRole("alert").textContent).toBe("Confirm the account first.");
  });

  it("brings a refusal into sight as it is said: a tall step holds its foot below what shows", async () => {
    // the foot of a tall step stands below what shows; jsdom has no scrolling of its own, so what is asked is kept
    const asked: Element[] = [];
    const proto = Element.prototype as { scrollIntoView?: unknown };
    proto.scrollIntoView = function into(this: Element) { asked.push(this); };
    try {
      vi.spyOn(ControllerApi, "save").mockResolvedValue(undefined as never);
      vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "Confirm the account first."));
      // the view's read after the refusal takes a moment, as a request does: what was kept is said after the refusal
      vi.spyOn(ControllerApi, "view")
        .mockImplementation(() => new Promise((r) => { setTimeout(() => r(viewSet), 40); }));
      render(<StepManager at={2} workspace />);
      await within(step()).findAllByRole("radio");
      expect(asked.filter((el) => el.getAttribute("role") === "alert")).toEqual([]);
      fireEvent.click(act());
      const alert = await within(step()).findByRole("alert");
      await waitFor(() => expect(asked).toContain(alert));
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it("says that the accounts could not be read, in the place of a spinner without end, and offers no start", async () => {
    vi.spyOn(Api, "taskAccounts").mockRejectedValue(new Error("The workspace did not answer."));
    render(<StepManager at={2} workspace />);
    expect(await within(step()).findByText("Your accounts could not be read just now: The workspace did not answer."))
      .toBeTruthy();
    expect(within(step()).queryByLabelText("Reading your accounts")).toBeNull();
    expect(within(step()).queryAllByRole("radio")).toEqual([]);
    expect(act().disabled).toBe(true);
  });

  it("offers no start where no account is the person's own yet, and the way back to step 1", async () => {
    owners = [account("d", "ana@example.com", "reported")];
    const onBack = vi.fn();
    render(<StepManager at={2} workspace onBack={onBack} />);
    expect(await within(step()).findByText(NO_ACCOUNT_YET)).toBeTruthy();
    expect(within(step()).queryAllByRole("radio")).toEqual([]);
    expect(act().disabled).toBe(true);
    fireEvent.click(within(step()).getByRole("button", { name: "Sign one in" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("offers no way back to step 1 while an act of the step is under way: the step says how its act ended", async () => {
    sign.here = true;
    owners = [account("d", "ana@example.com", "reported")];
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    let land = () => {};
    vi.spyOn(ControllerApi, "setHolder")
      .mockImplementation(() => new Promise((r) => { land = () => r(undefined); }) as never);
    vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never);
    const onSet = vi.fn();
    render(<StepManager at={2} workspace onBack={() => {}} onSet={onSet} />);
    const back = () => within(step()).getByRole("button", { name: "Sign one in" }) as HTMLButtonElement;
    expect((await within(step()).findByText(NO_ACCOUNT_YET))).toBeTruthy();
    expect(back().disabled).toBe(false);
    fireEvent.click(within(step()).getByRole("button", { name: "Choose a linked session" }));
    fireEvent.click(await within(step()).findByRole("radio", { name: "MacBook Pro" }));
    fireEvent.click(act());
    await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
    fireEvent.click(act());
    await waitFor(() => expect(ControllerApi.setHolder).toHaveBeenCalledTimes(1));
    expect(back().disabled).toBe(true);                                       // the signature is on its way
    land();
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
  });

  it("says in one line where a running session is chosen where the page cannot sign, and reads no session", async () => {
    const holders = vi.spyOn(ControllerApi, "holders");
    render(<StepManager at={2} workspace />);
    await within(step()).findAllByRole("radio");
    // a browser that offers no passkey: the panel's own words for it, with the server's address
    expect(within(step()).getByText("The choice is signed with one of your passkeys, which this browser does not "
      + "offer: make it from a browser that does, at localhost:3000.")).toBeTruthy();
    expect(within(step()).queryByText("Link another session")).toBeNull();
    expect(holders).not.toHaveBeenCalled();
    expect(within(step()).queryByRole("link", { name: /Open/ })).toBeNull();
  });

  it("says it in one line in the apps, which sign nothing: on this Mac, and at a hosted place with the way there", async () => {
    const holders = vi.spyOn(ControllerApi, "holders");
    const { unmount } = render(<StepManager at={2} workspace place="mac" />);
    await within(step()).findAllByRole("radio");
    expect(within(step()).getByText(NOT_ON_THIS_MAC)).toBeTruthy();
    expect(within(step()).queryByRole("link", { name: /Open/ })).toBeNull();      // nowhere to send them from this Mac
    unmount();
    render(<StepManager at={2} workspace place="app" />);
    await within(step()).findAllByRole("radio");
    expect(within(step()).getByText(IN_A_BROWSER)).toBeTruthy();
    expect(within(step()).getByRole("link", { name: /Open/ }).getAttribute("href")).toBe("/app/");
    for (const line of [NOT_ON_THIS_MAC, IN_A_BROWSER]) expect(line.split(". ").length).toBe(1);
    expect(within(step()).queryByText("Choose a linked session")).toBeNull();
    expect(holders).not.toHaveBeenCalled();
  });

  it("ticks step 1 only where it was done: passed by the line for a running session, it is not", async () => {
    const { unmount } = render(<StepManager at={2} workspace />);
    expect(within(step()).getByText("Done:")).toBeTruthy();
    unmount();
    render(<StepManager at={2} workspace passed={[1]} />);
    expect(within(step()).queryByText("Done:")).toBeNull();
    expect(within(step()).getByRole("list", { name: "Step 2 of 3" })).toBeTruthy();
    await within(step()).findAllByRole("radio");
  });

  it("lists the linked sessions where the page can sign: the review whole before the passkey, then the Manager on", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const order: string[] = [];
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockImplementation(async () => { order.push("holder"); return undefined as never; });
    vi.spyOn(ControllerApi, "on").mockImplementation(async () => { order.push("on"); return undefined as never; });
    const onSet = vi.fn();
    const onLink = vi.fn();
    render(<StepManager at={2} workspace onSet={onSet} onLink={onLink} />);
    // the linked sessions are read at the person's press, never as the step is drawn: that read makes the
    // Manager's row in the app
    await within(step()).findAllByRole("radio");
    expect(ControllerApi.holders).not.toHaveBeenCalled();
    fireEvent.click(within(step()).getByRole("button", { name: "Choose a linked session" }));
    const mac = await within(step()).findByRole("radio", { name: "MacBook Pro" });
    const cloud = within(step()).getByRole("radio", { name: "Research notes" });
    const quiet = within(step()).getByRole("radio", { name: "Quiet" }) as HTMLButtonElement;
    expect(quiet.disabled).toBe(true);                                        // silent: shown, not offered
    expect(quiet.textContent).toContain("silent: not offered");
    // and said so to a screen reader, to which a radio named by a label of its own hands none of its content
    expect(within(step()).getByRole("radio", { name: "Quiet", description: /silent: not offered$/ })).toBe(quiet);
    // a cloud session's own notice, whole in its row: the app serves it with no cut, and the page makes none
    const notice = within(step()).getByText(NOTICE);
    expect(notice.parentElement).toBe(cloud.parentElement);
    // beside the radio, never inside it, and the radio's description: in sight, and read out with the choice
    expect(cloud.contains(notice)).toBe(false);
    expect(within(step()).getByRole("radio", { name: "Research notes",
      description: (said) => said.startsWith("cloud") && said.endsWith(NOTICE) })).toBe(cloud);
    expect(within(step()).getByRole("radio", { name: "MacBook Pro", description: /^local . heard / })).toBe(mac);
    expect(mac.getAttribute("aria-describedby")!.split(" ")).toHaveLength(1);   // no notice: none is named
    expect(within(step()).queryByRole("button", { name: "More about Research notes" })).toBeNull();
    // a press on the notice chooses its session, as a press on the rest of its card does
    fireEvent.click(notice);
    expect(cloud.getAttribute("aria-checked")).toBe("true");
    // chosen: what the signature does, cut from the panel's words, and one action, the review
    fireEvent.click(mac);
    expect(within(step()).getByText(SIGNED_CHOICE)).toBeTruthy();
    expect(act().textContent).toContain("Review the choice");
    fireEvent.click(act());
    // the review stands whole, with the settings it is signed under: what a signature covers is never cut
    const review = await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
    expect(review.textContent).toMatch(/^You are making the linked session MacBook Pro the Manager until .*, under /);
    expect(review.textContent).toContain(", under the cap 2, the models Opus, the efforts Max, and no wait for your go, "
      + "as set now. Sign with your passkey to make it so.");
    expect(setHolder).not.toHaveBeenCalled();                                 // reviewed, not signed yet
    fireEvent.click(act());
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["holder", "on"]);
    expect(setHolder.mock.calls[0][0]).toMatchObject({ payload: { to: "a".repeat(32) } });
    // linking another opens Linked sessions on linking one
    fireEvent.click(within(step()).getByRole("button", { name: /Link another session/ }));
    expect(onLink).toHaveBeenCalledTimes(1);
  });

  it("drops a review when another session, or an account, is chosen: it was of the one reviewed", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    render(<StepManager at={2} workspace />);
    fireEvent.click(within(step()).getByRole("button", { name: "Choose a linked session" }));
    fireEvent.click(await within(step()).findByRole("radio", { name: "MacBook Pro" }));
    fireEvent.click(act());
    await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
    fireEvent.click(within(step()).getByRole("radio", { name: "Research notes" }));
    expect(within(step()).queryByRole("group", { name: "Sign the Manager's holder" })).toBeNull();
    expect(act().textContent).toContain("Review the choice");
  });

  const GONE = "That session is no longer linked.";
  const toReview = async () => {
    fireEvent.click(within(step()).getByRole("button", { name: "Choose a linked session" }));
    fireEvent.click(await within(step()).findByRole("radio", { name: "MacBook Pro" }));
    fireEvent.click(act());
    await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
  };

  /** the Manager's view with the session of offer()'s first row as its holder, as the app serves one it kept */
  const held = (live: boolean): ControllerView => ({ ...viewSet,
    controller: { ...viewSet.controller!, account: null, account_confirmed: false },
    holder: { link: "a".repeat(32), name: "MacBook Pro", kind: "local", since: 1_790_000_000, until: 1_790_604_800,
      live, silent: false, last_heard_at: 1_790_000_000, notice: null } });

  it("says that a session holds the role and is off where its signature landed and turning it on was refused", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    vi.spyOn(ControllerApi, "view").mockResolvedValue(held(true));
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    const on = vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never)
      .mockRejectedValueOnce(new ApiError(409, "The workspace is stopped."))
      .mockRejectedValueOnce(new ApiError(409, "Still stopped."));
    const [onSet, onHold, onOpen] = [vi.fn(), vi.fn(), vi.fn()];
    render(<StepManager at={2} workspace onSet={onSet} onHold={onHold} onOpen={onOpen} />);
    await toReview();
    fireEvent.click(act());
    // the signature has landed: the session is the Manager, and off. That is said in the place of the choice, by
    // its name once the view read after the refusal shows it holding the role
    await within(step()).findByText(HOLDS_AND_OFF("MacBook Pro"));
    const kept = within(step()).getByRole("group", { name: "The Manager is set, and off" });
    expect(within(kept).getByRole("heading").textContent).toBe(HOLDS_AND_OFF("MacBook Pro"));
    expect(within(kept).getByText(NOTHING_TO_SIGN)).toBeTruthy();
    expect(within(step()).getByRole("alert").textContent).toBe("The workspace is stopped.");
    // no review that ends "Sign with your passkey", no Sign that would send again what the app has kept, no choice
    expect(within(step()).queryByRole("group", { name: "Sign the Manager's holder" })).toBeNull();
    expect(within(step()).queryByRole("button", { name: /^Sign$|Review the choice|Start the Manager/ })).toBeNull();
    expect(within(step()).queryAllByRole("radio")).toEqual([]);
    expect(within(step()).queryByText(SIGNED_CHOICE)).toBeNull();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    expect(onSet).not.toHaveBeenCalled();
    fireEvent.click(within(kept).getByRole("button", { name: OPEN_CONVERSATION }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    // the one act left turns it on, and is said again where it is refused again; nothing is signed twice
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe("Still stopped."));
    expect(within(step()).getByRole("group", { name: "The Manager is set, and off" })).toBeTruthy();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept", "acting", "kept"]);
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(on).toHaveBeenCalledTimes(3);
    expect(setHolder).toHaveBeenCalledTimes(1);
  });

  it("claims nothing of a session whose hold the view shows ended, or does not show: the choice stands, to make again", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const ENDED = "The hold of the linked session that was the Manager has ended: sign it again, choose an account, "
      + "or take the role back.";
    const seen = vi.spyOn(ControllerApi, "view").mockResolvedValue(held(false));
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, ENDED));
    const [onHold, onOpen] = [vi.fn(), vi.fn()];
    owners = [account("d", "ana@example.com", "reported")];                   // no account is theirs: step 1's way
    render(<StepManager at={2} workspace onHold={onHold} onOpen={onOpen} onBack={() => {}} />);
    expect(await within(step()).findByRole("button", { name: "Sign one in" })).toBeTruthy();
    await toReview();
    fireEvent.click(act());
    // its signature landed, so the Manager is set, and off. The view read after the refusal shows the hold ended:
    // the choice is back, and one line (no panel, which has a heading) says what stands, with the app's own word
    const line = () => within(step()).getByRole("group", { name: "The Manager is set, and off" });
    await waitFor(() => expect(within(line()).queryByRole("heading")).toBeNull());
    const kept = line();
    expect(kept.textContent).toContain(SET_AND_OFF);
    expect(within(step()).getByRole("alert").textContent).toBe(ENDED);
    // never that the session holds the role, which the view does not show; nor Turn it on, which is refused again
    expect(step().textContent).not.toContain("holds the Manager's role");
    expect(within(step()).queryByRole("button", { name: "Turn it on" })).toBeNull();
    // nor the way back to step 1: the Manager is set, and that press would open its conversation
    expect(within(step()).getByText(NO_ACCOUNT_YET)).toBeTruthy();
    expect(within(step()).queryByRole("button", { name: "Sign one in" })).toBeNull();
    // the choice stands, as the refusal says to: the session to choose and review again, an account to choose
    expect(within(step()).getByRole("radio", { name: "MacBook Pro" })).toBeTruthy();
    expect(within(step()).queryByRole("group", { name: "Sign the Manager's holder" })).toBeNull();
    expect(act().textContent).toContain("Review the choice");
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    fireEvent.click(within(kept).getByRole("button", { name: OPEN_CONVERSATION }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    // nor of a session other than the one it kept, shown holding the role: that hold is not this one's
    seen.mockResolvedValue({ ...held(true), holder: { ...held(true).holder!, link: "f".repeat(32) } });
    fireEvent.click(act());
    await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
    fireEvent.click(act());
    await waitFor(() => expect(setHolder).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept", "acting", "kept"]));
    await waitFor(() => expect(within(line()).queryByRole("heading")).toBeNull());
    expect(step().textContent).not.toContain("holds the Manager's role");
    // the role taken back since (from its switches, or in another window): a view read now shows no Manager set,
    // what the step kept is let go, and the way back to step 1 is offered again
    rtlAct(() => { useManager.setState({ view }); });
    expect(within(step()).queryByRole("group", { name: "The Manager is set, and off" })).toBeNull();
    expect(within(step()).getByRole("button", { name: "Sign one in" })).toBeTruthy();
    expect(onHold.mock.calls.at(-1)![0]).toBeNull();
  });

  it("says what the act landed where no view is read after the refusal: the signature taken, none to make again", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    let land = () => {};
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(new ApiError(503, "The app is busy."))
      .mockImplementationOnce(() => new Promise((r) => { land = () => r(undefined as never); }) as never);
    // a view was read before the act and shows no Manager set; the read after the refusal fails with the turning on
    rtlAct(() => { useManager.setState({ view, ready: true }); });
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new Error("Cannot reach the server."));
    const [onSet, onHold] = [vi.fn(), vi.fn()];
    render(<StepManager at={2} workspace onSet={onSet} onHold={onHold} onOpen={() => {}} />);
    await toReview();
    fireEvent.click(act());
    const kept = await within(step()).findByRole("group", { name: "The Manager is set, and off" });
    // no word on the hold, which no view has shown: only what the act landed
    expect(within(kept).getByRole("heading").textContent).toBe(SET_AND_OFF);
    expect(within(kept).getByText(NOTHING_TO_SIGN)).toBeTruthy();
    expect(step().textContent).not.toContain("holds the Manager's role");
    // and no choice to review and sign again, which would be a second signature
    expect(within(step()).queryAllByRole("radio")).toEqual([]);
    expect(within(step()).queryByRole("button", { name: /^Sign$|Review the choice/ })).toBeNull();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    // a view lands (the summary asks again): the session is shown holding the role, and is said to
    rtlAct(() => { useManager.setState({ view: held(true) }); });
    expect(within(kept).getByRole("heading").textContent).toBe(HOLDS_AND_OFF("MacBook Pro"));
    // turned on: while that is under way the way to the conversation is not offered
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    await waitFor(() => expect(on).toHaveBeenCalledTimes(2));
    const open = within(step()).getByRole("button", { name: OPEN_CONVERSATION }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    land();
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(setHolder).toHaveBeenCalledTimes(1);
  });

  it("holds a review back once the session is shown holding the role, and lets the review go", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    vi.spyOn(ControllerApi, "view").mockResolvedValue(held(false));
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "Its hold has ended."));
    render(<StepManager at={2} workspace />);
    await toReview();
    fireEvent.click(act());
    // the hold is shown ended: the choice is back, and a review of it is made again
    await waitFor(() => expect(act().textContent).toContain("Review the choice"));
    fireEvent.click(act());
    await within(step()).findByRole("group", { name: "Sign the Manager's holder" });
    // a view then shows the session holding the role after all: its panel stands, and no review beside it
    rtlAct(() => { useManager.setState({ view: held(true) }); });
    expect(within(step()).getByText(HOLDS_AND_OFF("MacBook Pro"))).toBeTruthy();
    expect(within(step()).queryByRole("group", { name: "Sign the Manager's holder" })).toBeNull();
    // nor does that review come back with the choice: it was let go
    rtlAct(() => { useManager.setState({ view: held(false) }); });
    expect(within(step()).getByRole("radio", { name: "MacBook Pro" })).toBeTruthy();
    expect(within(step()).queryByRole("group", { name: "Sign the Manager's holder" })).toBeNull();
    expect(act().textContent).toContain("Review the choice");
  });

  it("brings the refusal into sight again where the choice comes back under it, a session's hold having ended", async () => {
    const asked: Element[] = [];
    const proto = Element.prototype as { scrollIntoView?: unknown };
    proto.scrollIntoView = function into(this: Element) { asked.push(this); };
    try {
      sign.here = true;
      vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
      const seen = vi.spyOn(ControllerApi, "view").mockResolvedValue(held(true));
      vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
      vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(new ApiError(409, "Internal Server Error"))
        .mockRejectedValue(new ApiError(409, "Its hold has ended."));
      render(<StepManager at={2} workspace />);
      await toReview();
      fireEvent.click(act());
      await within(step()).findByText(HOLDS_AND_OFF("MacBook Pro"));
      // turned on again, and refused: the view, read a moment later, shows the hold ended, and the choice comes back
      seen.mockImplementation(() => new Promise((r) => { setTimeout(() => r(held(false)), 40); }));
      const before = asked.length;
      fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
      await within(step()).findByRole("radio", { name: "MacBook Pro" });
      const alert = within(step()).getByRole("alert");
      expect(alert.textContent).toBe("Its hold has ended.");
      // once as it was said, under the session's panel, and once more now that the step has grown above it
      await waitFor(() => expect(asked.slice(before).filter((el) => el === alert).length).toBeGreaterThan(1));
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it("keeps nothing where the passkey's prompt is closed or the app refuses the holder: the review stands, to sign", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    vi.mocked(signPrepared).mockRejectedValueOnce(new Error("The passkey's prompt was closed."));
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never)
      .mockRejectedValueOnce(new ApiError(409, GONE));
    const on = vi.spyOn(ControllerApi, "on").mockResolvedValue(undefined as never);
    const [onSet, onHold] = [vi.fn(), vi.fn()];
    render(<StepManager at={2} workspace onSet={onSet} onHold={onHold} />);
    await toReview();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe("The passkey's prompt was closed.");
    expect(setHolder).not.toHaveBeenCalled();
    expect(within(step()).getByRole("group", { name: "Sign the Manager's holder" })).toBeTruthy();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", null]);      // the home holds no step for it
    fireEvent.click(act());
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe(GONE));
    expect(within(step()).getByRole("group", { name: "Sign the Manager's holder" })).toBeTruthy();
    expect(within(step()).queryByRole("group", { name: "The Manager is set, and off" })).toBeNull();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", null, "acting", null]);
    expect(on).not.toHaveBeenCalled();
    // signed, and taken: the same review, since nothing of it was used
    fireEvent.click(act());
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(setHolder).toHaveBeenCalledTimes(2);
  });

  it("says a review too old in its own words, never an earlier refusal in their place", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockRejectedValue(new ApiError(409, GONE));
    render(<StepManager at={2} workspace />);
    await toReview();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(GONE);
    const later = Date.now() + 5 * 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    fireEvent.click(act());
    await waitFor(() => expect(within(step()).getAllByRole("alert").map((a) => a.textContent))
      .toEqual(["This review is more than four minutes old: choose the session again."]));
    expect(setHolder).toHaveBeenCalledTimes(1);
    expect(act().textContent).toContain("Review the choice");                 // the old review is gone
  });

  it("stands alone, the diagram two steps long, where the deployment gives no workspace: a running session only", async () => {
    render(<StepManager at={1} steps={STEPS_NO_WORKSPACE} workspace={false}
      detail="This deployment runs no workspace." />);
    expect(screen.getByRole("region", { name: "Step 1: the Manager" })).toBeTruthy();
    expect(within(step()).getByRole("list", { name: "Step 1 of 2" })).toBeTruthy();
    expect(within(step()).getByRole("heading", { name: "No workspace on this deployment" })).toBeTruthy();
    expect(within(step()).getByText(/This deployment runs no workspace\. Linked sessions work without\s+one\./))
      .toBeTruthy();
    expect(within(step()).queryByText("A new session")).toBeNull();
    expect(within(step()).getByText("A running session")).toBeTruthy();
    expect(Api.taskAccounts).not.toHaveBeenCalled();                          // no account to read without a workspace
    expect(act().disabled).toBe(true);
  });
  // ---- 4.345, item 1: a request of the step's act that is not answered. Each request is waited for a bound from
  // its own sending; then it is let go, the step says that no answer has come, and nothing is claimed of the
  // Manager until a view read after that moment lands (the record's section 2.3: C4, C5, C6)

  /** a request that never answers: it ends only as the page lets it go, by its signal */
  const never = (signal?: AbortSignal) => new Promise<never>((_, reject) => {
    const letGo = () => reject(new DOMException("let go", "AbortError"));
    if (signal?.aborted) letGo(); else signal?.addEventListener("abort", letGo);   // as a browser's request ends
  });
  const away = () => vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(0, "Cannot reach the server."));
  const lands = (v: ControllerView) => rtlAct(async () => {
    useManager.setState({ view: { ...v }, ready: true, error: null, none: false, absent: false });
  });
  const keptGroup = () => within(step()).queryByRole("group", { name: "The Manager is set, and off" });

  it("says that no answer has come where turning the Manager on is not answered within the bound, and claims nothing", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    const on = vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    away();                                                  // no view is read after the bound either
    const [onSet, onHold, onBack] = [vi.fn(), vi.fn(), vi.fn()];
    render(<StepManager at={2} workspace answerWithin={40} onSet={onSet} onHold={onHold} onBack={onBack} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect(act().disabled).toBe(true);                       // under way, within the bound
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    // the request was let go, not left under way; nothing is sent again by the page itself
    expect(on).toHaveBeenCalledTimes(1);
    expect((on.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
    expect(onSet).not.toHaveBeenCalled();
    // press again: the action is lit; nothing says that the Manager is off, or set
    expect(act().disabled).toBe(false);
    expect(keptGroup()).toBeNull();
    expect(step().textContent).not.toContain("is off");
    expect(step().textContent).not.toContain("is set");
    // the home keeps the step for its word, and lets it go as it lets a kept step go
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    // no way back: the account is known to be set (its save answered), and Back would not stay at step 1
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    // pressed again, the act is made again, and its answer is taken as any act's
    on.mockResolvedValue({ ...viewSet, controller: { ...viewSet.controller!, state: "on" } });
    fireEvent.click(act());
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(on).toHaveBeenCalledTimes(2);
  });

  it("claims nothing either where turning the Manager on fails with no answer of the app's: the server cannot be reached", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(0, "Cannot reach the server. Check your connection."));
    away();
    const [onHold, onBack] = [vi.fn(), vi.fn()];
    render(<StepManager at={2} workspace onHold={onHold} onOpen={() => {}} onBack={onBack} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    // the page's own word for it, with the ways on; whether the request was taken is not known
    expect((await within(step()).findByRole("alert")).textContent)
      .toBe("Cannot reach the server. Check your connection. Press again.");
    expect(keptGroup()).toBeNull();
    expect(step().textContent).not.toContain("is off");
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
    // a refusal of the app's is an answer: what stands is said at once, as before
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "The Manager's account is not confirmed."));
    fireEvent.click(act());
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(within(step()).getByRole("alert").textContent).toBe("The Manager's account is not confirmed.");
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("says so too where the save is the request not answered, with the way back beside the word: nothing is known kept", async () => {
    const save = vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    const on = vi.spyOn(ControllerApi, "on");
    away();
    const onBack = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onBack={onBack} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER_BACK);
    expect((save.mock.calls[0][1] as AbortSignal).aborted).toBe(true);
    expect(on).not.toHaveBeenCalled();
    expect(keptGroup()).toBeNull();
    expect(act().disabled).toBe(false);
    fireEvent.click(within(step()).getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("offers no way back where no step stands before this one", async () => {
    vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    away();
    render(<StepManager at={1} steps={STEPS_NO_WORKSPACE} workspace answerWithin={40} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("opens the conversation once a view read after the bound shows the Manager on", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    away();
    const onSet = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onSet={onSet} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await within(step()).findByRole("alert");
    expect(onSet).not.toHaveBeenCalled();
    await lands({ ...viewSet, controller: { ...viewSet.controller!, state: "on" } });   // it had landed, unanswered
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(within(step()).queryByRole("alert")).toBeNull();
  });

  it("says what stands once such a view shows the Manager set and off, and the step as it was once it shows none set", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    away();
    const onHold = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onHold={onHold} onOpen={() => {}} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await within(step()).findByRole("alert");
    // a view from before the bound decides nothing: the one the page held as the bound passed, set again
    await rtlAct(async () => { useManager.setState({ view: useManager.getState().view }); });
    expect(within(step()).getByRole("alert").textContent).toBe(NO_ANSWER);
    await lands(viewSet);                                    // the save had landed; it is off
    expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT);
    expect(within(step()).queryByRole("alert")).toBeNull();
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
    // pressed again, unanswered again, and this time the view read after shows no Manager set (taken back elsewhere)
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(keptGroup()).toBeNull();                          // what an earlier act kept is not said as off meanwhile
    await lands(view);
    expect(within(step()).getByRole("alert").textContent).toBe(NOT_SET_AFTER);
    expect(keptGroup()).toBeNull();
    expect(onHold.mock.calls.at(-1)![0]).toBeNull();
    expect(act().disabled).toBe(false);
  });

  it("never bounds the passkey's prompt, and says no answer where the signature sent is not answered: the choice stands", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    away();
    // the prompt stands open until the person ends it: here for more than twice the bound
    let finish = () => {};
    vi.mocked(signPrepared).mockImplementationOnce((p) => new Promise((r) => {
      finish = () => r({ payload: p.payload, credential: { id: "AQ" } } as never);
    }) as never);
    // the signature's request, as it is sent: when, and whether its signal was let go already
    const sent = { at: 0, aborted: true };
    const setHolder = vi.spyOn(ControllerApi, "setHolder").mockImplementation((_signed, signal) => {
      sent.at = Date.now();
      sent.aborted = !!signal?.aborted;
      return never(signal);
    });
    const on = vi.spyOn(ControllerApi, "on");
    render(<StepManager at={2} workspace answerWithin={40} onBack={() => {}} />);
    await toReview();
    fireEvent.click(act());
    await new Promise((r) => setTimeout(r, 90));              // past the bound, still at the prompt
    expect(within(step()).queryByRole("alert")).toBeNull();
    expect(setHolder).not.toHaveBeenCalled();
    finish();
    // the prompt ended: the signature's request is sent then, its signal not let go, and it has the whole bound
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER_BACK);
    expect(setHolder).toHaveBeenCalledTimes(1);
    expect(sent.aborted).toBe(false);
    expect(Date.now() - sent.at).toBeGreaterThanOrEqual(35);
    expect((setHolder.mock.calls[0][1] as AbortSignal).aborted).toBe(true);
    expect(on).not.toHaveBeenCalled();
    // whether the signature was taken is not known: nothing says it was, and the review stands to sign again
    expect(step().textContent).not.toContain(NOTHING_TO_SIGN);
    expect(within(step()).getByRole("group", { name: "Sign the Manager's holder" })).toBeTruthy();
    expect(act().textContent).toContain("Sign");
    expect(act().disabled).toBe(false);
  });

  it("keeps a session whose signature landed in its panel where turning it on is then not answered, without saying it is off", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    away();
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    const on = vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    const onSet = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onSet={onSet} onOpen={() => {}} />);
    await toReview();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    // the signature is known to have landed: nothing is left to sign; that it is off is not known
    // (its group is named without the word on off, as its heading is)
    const setGroup = () => within(step()).getByRole("group", { name: "The Manager is set" });
    expect(keptGroup()).toBeNull();
    expect(within(setGroup()).getByRole("heading").textContent).toBe(SET_ONLY);
    expect(setGroup().textContent).toContain(NOTHING_TO_SIGN);
    expect(step().textContent).not.toContain("is off");
    const turn = within(step()).getByRole("button", { name: "Turn it on" }) as HTMLButtonElement;
    expect(turn.disabled).toBe(false);
    // a view read since shows the session holding the role, and off: said then, as after a refusal
    await lands(held(true));
    expect(within(keptGroup()!).getByRole("heading").textContent).toBe(HOLDS_AND_OFF("MacBook Pro"));
    expect(within(step()).queryByRole("alert")).toBeNull();
    // turned on, unanswered again: the panel stands, its heading without the word on off
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(within(setGroup()).getByRole("heading").textContent).toBe(SET_ONLY);
    expect(on).toHaveBeenCalledTimes(2);
    expect(onSet).not.toHaveBeenCalled();
  });

  // ---- 4.345, round 2: every press while nothing is known of how an act ended (the record's section 9). That
  // state ends only at a view read since, or at the app's own answer to a later turning on; never at a press

  const accountLine = () => within(step()).queryByRole("group", { name: "The Manager's account is set" });
  const REFUSED = new ApiError(409, "The Manager's account is no longer confirmed as your own.");

  it("says nothing of off while a second press is under way with no view read, and names the account that is set", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    const on = vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    const seen = away();
    render(<StepManager at={2} workspace answerWithin={60} onOpen={() => {}} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(seen).toHaveBeenCalledTimes(1);                   // the view is read at once after no answer
    // the account the save set, by its name; nothing of on or off, and no way to a conversation that may not be
    expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com"));
    expect(accountLine()!.querySelector("span")!.className).toContain("break-words");    // a long address breaks in it
    expect(within(step()).queryByRole("button", { name: OPEN_CONVERSATION })).toBeNull();
    // pressed again: for as long as that act is under way, nothing says that the Manager is off
    fireEvent.click(act());
    expect(act().disabled).toBe(true);
    expect(step().textContent).not.toContain("is off");
    expect(keptGroup()).toBeNull();
    expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com"));
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(step().textContent).not.toContain("is off");
    expect(on).toHaveBeenCalledTimes(2);
    // the app refuses the turning on: that is its answer, and what stands is said with it
    on.mockRejectedValue(REFUSED);
    fireEvent.click(act());
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(within(step()).getByRole("alert").textContent).toBe(REFUSED.message);
    expect(accountLine()).toBeNull();
  });

  it("stays unknown where the app refuses the save of the next press: that refusal says nothing of on or off", async () => {
    const save = vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    away();
    render(<StepManager at={2} workspace answerWithin={60} onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    save.mockRejectedValue(new ApiError(409, "That account is not confirmed as your own."));
    fireEvent.click(act());
    expect(await within(step()).findByText("That account is not confirmed as your own.")).toBeTruthy();
    expect(within(step()).getByText(NO_ANSWER)).toBeTruthy();
    expect(step().textContent).not.toContain("is off");
    expect(keptGroup()).toBeNull();
  });

  it("takes an answer that is not the app's own for no answer, and a refusal in the app's shape for one", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(502, "502 Bad Gateway", false));
    away();
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    // said in the page's own sentence, by the answer's status: never the request function's line run into the way on
    expect(NOT_THE_APPS(502)).toBe("The server's answer was not the app's (502).");
    expect((await within(step()).findByRole("alert")).textContent).toBe(`${NOT_THE_APPS(502)} Press again.`);
    expect(step().textContent).not.toContain("is off");
    on.mockRejectedValue(new ApiError(502, "The app is restarting."));       // the app's own 502, in its own shape
    fireEvent.click(act());
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(within(step()).getByRole("alert").textContent).toBe("The app is restarting.");
  });

  it("leaves the word of no answer and the way back at a press on a row and on Review the choice", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    away();
    render(<StepManager at={2} workspace answerWithin={40} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER_BACK);
    fireEvent.click(within(step()).getAllByRole("radio")[0]);                // the row already chosen
    expect(within(step()).getByText(NO_ANSWER_BACK)).toBeTruthy();
    expect(within(step()).getByRole("button", { name: "Back" })).toBeTruthy();
    await toReview();                                                        // another choice, and its review
    expect(within(step()).getByText(NO_ANSWER_BACK)).toBeTruthy();
    expect(within(step()).getByRole("button", { name: "Back" })).toBeTruthy();
  });

  /** a step kept on its first account by a refusal of the app's, and a view read since that shows it */
  const keptOnFirst = async (props: Partial<Parameters<typeof StepManager>[0]> = {}) => {
    const save = vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValue(REFUSED);
    away();
    render(<StepManager at={2} workspace answerWithin={40} onOpen={() => {}} {...props} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    await lands(viewSet);
    return { save, on };
  };

  it("says the Manager is as it was where another account's save got no answer and the view shows the first", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    await lands(viewSet);                                                    // as it stood: the first account, off
    expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS);
    // the kept line names the account the view shows, which is not the one chosen in the step
    expect(keptGroup()!.textContent).toContain(ACCOUNT_IS_OFF("ana@example.com"));
  });

  it("says so too where the same choice is pressed again on a kept step, and where a signature sent got no answer", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const { on } = await keptOnFirst();
    on.mockImplementation((signal) => never(signal));
    fireEvent.click(act());                                                  // the same account again
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    await lands(viewSet);
    expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS);
    expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT);
    // a session reviewed and signed, the signature's request with no answer: the view shows the account still
    vi.spyOn(ControllerApi, "setHolder").mockImplementation((_signed, signal) => never(signal));
    await toReview();
    fireEvent.click(act());
    expect(await within(step()).findByText(NO_ANSWER)).toBeTruthy();
    await lands(viewSet);
    expect(within(step()).getByText(AS_IT_WAS)).toBeTruthy();
    expect(within(step()).getByRole("group", { name: "Sign the Manager's holder" })).toBeTruthy();
  });

  it("lets the home's hold go where nothing was kept and the view read since shows no Manager set", async () => {
    vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    away();
    const onHold = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onHold={onHold} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await within(step()).findByRole("alert");
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept"]);
    await lands(view);
    expect(within(step()).getByRole("alert").textContent).toBe(NOT_SET_AFTER);
    expect(onHold.mock.calls.at(-1)![0]).toBeNull();
  });

  it("takes no view the page held before the act for one read since", async () => {
    await lands(view);                                                       // the page holds a view: none set
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockImplementation((signal) => never(signal));
    away();
    render(<StepManager at={2} workspace answerWithin={40} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    await rtlAct(async () => { useManager.setState({ view: useManager.getState().view }); });   // the same view
    expect(within(step()).getByRole("alert").textContent).toBe(NO_ANSWER);
    expect(accountLine()).toBeTruthy();
  });

  // ---- 4.345, round 2, the record's section 9a: five states the list of presses did not have

  /** only that the Manager is set: said where which account, or which session, is not known */
  const setLine = () => within(step()).queryByRole("group", { name: "The Manager is set" });
  /** a request the browser could not finish: no answer, at once */
  const AWAY = new ApiError(0, "Cannot reach the server.");
  const AWAY_WORD = `${AWAY.message} Press again.`;

  it("names no account where another account's save got no answer: one or the other is set, and which is not known", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save, on } = await keptOnFirst({ onBack: () => {} });
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    // the first account was known to be set, and the other's save may have landed: set, and no more is said
    expect(setLine()!.textContent).toBe(SET_ONLY);
    expect(accountLine()).toBeNull();
    expect(step().textContent).not.toContain("is off");
    expect(within(step()).queryByRole("button", { name: "Back" })).toBeNull();
    // the first chosen again, its save answered and the turning on not: its name is known again
    fireEvent.click(within(step()).getAllByRole("radio")[0]);
    save.mockResolvedValue(viewSet);
    on.mockImplementation((signal) => never(signal));
    fireEvent.click(act());
    await waitFor(() => expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com")));
    expect(setLine()).toBeNull();
  });

  it("names the account still where the same account's save got no answer: it is the one set either way", async () => {
    const { save } = await keptOnFirst();
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com"));
    expect(setLine()).toBeNull();
  });

  it("lets no view that lands while an act is under way say how an act ended: nothing is known until it has ended", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    let fail = (_: Error) => {};
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(AWAY)
      .mockImplementation(() => new Promise((_, reject) => { fail = reject; }) as never);
    away();
    const onSet = vi.fn();
    render(<StepManager at={2} workspace onSet={onSet} onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    fireEvent.click(act());                                  // pressed again: that act is under way
    await waitFor(() => expect(on).toHaveBeenCalledTimes(2));
    expect(within(step()).queryByText(AWAY_WORD)).toBeNull();                // the word gives way to the act under way
    await lands(viewSet);                                    // a summary's read lands meanwhile: set, and off
    expect(act().disabled).toBe(true);
    expect(step().textContent).not.toContain("is off");
    expect(keptGroup()).toBeNull();
    expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com"));
    // the act ends with no answer too: the view that landed meanwhile is not one read since its end
    await rtlAct(async () => { fail(AWAY); });
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    expect(step().textContent).not.toContain("is off");
    expect(keptGroup()).toBeNull();
    expect(onSet).not.toHaveBeenCalled();
    await lands(viewSet);                                    // a view read since says how it ended
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(accountLine()).toBeNull();
  });

  it("says nothing of off in a session's panel while a turning on made there is under way, whatever is read meanwhile", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    away();
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    let fail = (_: Error) => {};
    const on = vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(AWAY)
      .mockImplementation(() => new Promise((_, reject) => { fail = reject; }) as never);
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await toReview();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    const setGroup = () => within(step()).getByRole("group", { name: "The Manager is set" });
    expect(within(setGroup()).getByRole("heading").textContent).toBe(SET_ONLY);
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    await waitFor(() => expect(on).toHaveBeenCalledTimes(2));
    await lands(held(true));              // read while the turning on is under way: the session holds the role, off
    expect(within(setGroup()).getByRole("heading").textContent).toBe(SET_ONLY);
    expect(step().textContent).not.toContain("is off");
    await rtlAct(async () => { fail(AWAY); });
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    expect(within(setGroup()).getByRole("heading").textContent).toBe(SET_ONLY);
    expect(step().textContent).not.toContain("is off");
    // a view read since: the session holds the role and is off, as the step knew before that turning on
    await lands(held(true));
    await waitFor(() => expect(within(keptGroup()!).getByRole("heading").textContent).toBe(HOLDS_AND_OFF("MacBook Pro")));
    expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS);
  });

  it("brings no panel back for a session whose hold had ended where a later act gets no answer: the choice stands", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    const seen = vi.spyOn(ControllerApi, "view").mockResolvedValue(held(false));
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(new ApiError(409, "The hold has ended."));
    vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    render(<StepManager at={2} workspace answerWithin={40} onOpen={() => {}} onBack={() => {}} />);
    await toReview();
    fireEvent.click(act());
    // its signature landed, and the view read after the refusal shows its hold ended: the choice stands again
    const line = () => within(step()).getByRole("group", { name: "The Manager is set, and off" });
    await waitFor(() => expect(within(line()).queryByRole("heading")).toBeNull());
    // an account chosen then, and its save with no answer; the server is away from here on, so the read made at
    // once fails too (a view read is a new one each time: the stand-in's one object would never count as read since)
    seen.mockRejectedValue(AWAY);
    fireEvent.click(within(step()).getAllByRole("radio")[0]);
    fireEvent.click(act());
    expect(await within(step()).findByText(NO_ANSWER)).toBeTruthy();
    expect(within(step()).queryByText(NOTHING_TO_SIGN)).toBeNull();
    expect(within(step()).queryByRole("button", { name: "Turn it on" })).toBeNull();
    expect(act().textContent).toContain("Start the Manager");
    expect(within(step()).getAllByRole("radio").length).toBeGreaterThan(1);
    expect(setLine()!.textContent).toBe(SET_ONLY);
    expect(step().textContent).not.toContain("is off");
    // a view read since, a new one as a server's answer is: the hold ended still, as the step knew; no panel
    await lands(held(false));
    await waitFor(() => expect(within(step()).getByText(AS_IT_WAS)).toBeTruthy());
    expect(within(step()).queryByText(NOTHING_TO_SIGN)).toBeNull();
    expect(line().textContent).toContain(SET_AND_OFF);
  });

  it("brings none back either where the turning on made in the panel gets no answer and a view read meanwhile showed the hold ended", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    away();
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    let fail = (_: Error) => {};
    vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(new ApiError(409, "The workspace is stopped."))
      .mockImplementation(() => new Promise((_, reject) => { fail = reject; }) as never);
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await toReview();
    fireEvent.click(act());
    await within(step()).findByText("The workspace is stopped.");            // kept by a refusal: its panel
    fireEvent.click(within(step()).getByRole("button", { name: "Turn it on" }));
    await lands(held(false));             // read while the turning on is under way: the session's hold has ended
    await rtlAct(async () => { fail(AWAY); });
    expect(await within(step()).findByText(AWAY_WORD)).toBeTruthy();
    expect(within(step()).queryByText(NOTHING_TO_SIGN)).toBeNull();
    expect(within(step()).queryByRole("button", { name: "Turn it on" })).toBeNull();
    expect(setLine()!.textContent).toBe(SET_ONLY);
    expect(step().textContent).not.toContain("is off");
  });

  it("sets a view read since beside what the step knew as the act began: a view that landed while it waited decides nothing", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    let fail = (_: Error) => {};
    const on = vi.spyOn(ControllerApi, "on")
      .mockImplementation(() => new Promise((_, reject) => { fail = reject; }) as never);
    away();
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await waitFor(() => expect(on).toHaveBeenCalledTimes(1));
    await lands(viewSet);                 // the save moved the view's stamp: a read lands while the turning on waits
    await rtlAct(async () => { fail(AWAY); });
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    await lands(viewSet);                 // a view read since: the account the act set, and off
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    // what the act asked for, which was not known set as it began: no word that the Manager is as it was
    expect(within(step()).queryByRole("alert")).toBeNull();
  });

  it("claims only the read where the view shows neither what was asked for nor what was known set before", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    await lands(held(true));              // a session holds the role now: neither the account asked for nor the first
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe(AS_READ));
    expect(within(keptGroup()!).getByRole("heading").textContent).toBe(HOLDS_AND_OFF("MacBook Pro"));
  });

  // ---- 4.345, round 2, after its fresh cold read (the second read's T2 to T8)

  const NOT_YOURS = new ApiError(409, "That account is not confirmed as your own.");
  const second = (): ControllerView => ({ ...viewSet, controller: { ...viewSet.controller!, account: "e".repeat(12) } });

  it("leaves a refusal's word where a view lands after it, the step's own word of what that view shows beside it", async () => {
    const { save, on } = await keptOnFirst();
    on.mockRejectedValue(AWAY);
    fireEvent.click(act());                                  // the same account again: the turning on gets no answer
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    save.mockRejectedValue(NOT_YOURS);                       // pressed again: the app refuses the save
    fireEvent.click(act());
    expect(await within(step()).findByText(NOT_YOURS.message)).toBeTruthy();
    expect(within(step()).getByText(AWAY_WORD)).toBeTruthy();
    await lands(viewSet);                                    // a view read since: set and off, as it was
    await waitFor(() => expect(within(step()).getByText(AS_IT_WAS)).toBeTruthy());
    expect(within(step()).getByText(NOT_YOURS.message)).toBeTruthy();
    expect(within(step()).queryByText(AWAY_WORD)).toBeNull();
    // the refusal's word, and the step's own, go at a press on a row
    fireEvent.click(within(step()).getAllByRole("radio")[0]);
    expect(within(step()).queryByText(NOT_YOURS.message)).toBeNull();
    expect(within(step()).queryByText(AS_IT_WAS)).toBeNull();
  });

  it("leaves it too where the view landed while the refused act was under way", async () => {
    const save = vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(AWAY);
    away();
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    let refuse = (_: Error) => {};
    save.mockImplementation(() => new Promise((_, reject) => { refuse = reject; }) as never);
    fireEvent.click(act());                                  // pressed again: the save is under way
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await lands(viewSet);                                    // a view lands meanwhile
    await rtlAct(async () => { refuse(NOT_YOURS); });        // and the app refuses the save
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(within(step()).getByText(NOT_YOURS.message)).toBeTruthy();
  });

  it("draws the kept line from the view held: a save the page let go that lands late is said, and the settle's word goes", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    await lands(viewSet);                                                    // read at once: the first account still
    expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS);
    expect(keptGroup()!.textContent).toContain(ACCOUNT_IS_OFF("ana@example.com"));
    // an address has no place to break: the line's words may break anywhere, so that a long one never runs under
    // the button beside it (seen in a picture on a phone, with an address of fifty letters)
    expect(keptGroup()!.querySelector("span")!.className).toContain("break-words");
    // the save lands after all, and the next view shows the account that was chosen
    await lands(second());
    await waitFor(() => expect(within(step()).queryByRole("alert")).toBeNull());
    expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT);
    expect(keptGroup()!.textContent).not.toContain("ana@example.com");
  });

  it("says only that the Manager is set and off where a later view shows a session holding the role, an account having been kept", async () => {
    await keptOnFirst();
    await lands(held(true));               // set from elsewhere since: a session holds the role now
    expect(keptGroup()!.textContent).toContain(SET_AND_OFF);
    expect(keptGroup()!.textContent).not.toContain(ACCOUNT_KEPT);
  });

  it("names no account while nothing is known where a view read since it was kept shows another", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    await lands(second());                 // changed from the Manager's switches since: the view shows the other
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the account the view shows, chosen
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(accountLine()).toBeNull();                                        // not the account kept before that view
    expect(setLine()!.textContent).toBe(SET_ONLY);
  });

  it("takes what a view read since shows for what was known, where the account kept before it is asked for again", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    await lands(second());                 // the view shows the other account now
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());                // the first account, still chosen, asked for again
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(accountLine()).toBeNull();      // one or the other is set
    expect(setLine()!.textContent).toBe(SET_ONLY);
    await lands(second());                 // a view read since: the other account, as it was before the press
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS));
  });

  it("offers the way to the conversation only where the view held shows a Manager set: the home draws it from that view", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(REFUSED);
    away();                                                  // the read after the refusal fails: the view is from before
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(within(step()).queryByRole("button", { name: OPEN_CONVERSATION })).toBeNull();
    await lands(viewSet);
    expect(within(step()).getByRole("button", { name: OPEN_CONVERSATION })).toBeTruthy();
  });

  it("offers none in a session's panel either while the view held shows no Manager set", async () => {
    sign.here = true;
    vi.spyOn(ControllerApi, "holders").mockResolvedValue(offer());
    away();
    vi.spyOn(ControllerApi, "setHolder").mockResolvedValue(undefined as never);
    vi.spyOn(ControllerApi, "on").mockRejectedValue(AWAY);
    render(<StepManager at={2} workspace onOpen={() => {}} />);
    await toReview();
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    expect(within(step()).getByText(NOTHING_TO_SIGN)).toBeTruthy();
    expect(within(step()).queryByRole("button", { name: OPEN_CONVERSATION })).toBeNull();
    await lands(held(true));
    await waitFor(() => expect(within(step()).getByRole("button", { name: OPEN_CONVERSATION })).toBeTruthy());
  });

  it("names an account the list does not hold by nothing: never by its id", async () => {
    vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    away();
    render(<StepManager at={2} workspace answerWithin={40} onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    await within(step()).findByRole("alert");
    await lands({ ...viewSet, controller: { ...viewSet.controller!, account: "zz-not-listed" } });
    await waitFor(() => expect(keptGroup()!.textContent).toContain(ACCOUNT_KEPT));
    expect(step().textContent).not.toContain("zz-not-listed");
  });

  it("keeps the home's hold where the app refuses a save made with nothing known and nothing kept", async () => {
    const save = vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
    away();
    const onHold = vi.fn();
    render(<StepManager at={2} workspace answerWithin={40} onHold={onHold} onBack={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER_BACK);
    save.mockRejectedValue(NOT_YOURS);
    fireEvent.click(act());
    expect(await within(step()).findByText(NOT_YOURS.message)).toBeTruthy();
    expect(onHold.mock.calls.map((c) => c[0])).toEqual(["acting", "kept", "acting", "kept"]);
    expect(within(step()).getByText(NO_ANSWER_BACK)).toBeTruthy();
  });

  it("says nothing of no answer once a later press turns the Manager on, where the step is still drawn", async () => {
    vi.spyOn(ControllerApi, "save").mockResolvedValue(viewSet);
    vi.spyOn(ControllerApi, "on").mockRejectedValueOnce(AWAY).mockResolvedValue(undefined as never);
    away();
    const onSet = vi.fn();
    render(<StepManager at={2} workspace onSet={onSet} onOpen={() => {}} />);
    await waitFor(() => expect(act().disabled).toBe(false));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(AWAY_WORD);
    fireEvent.click(act());
    await waitFor(() => expect(onSet).toHaveBeenCalledTimes(1));
    expect(within(step()).queryByText(AWAY_WORD)).toBeNull();
    expect(accountLine()).toBeNull();
  });

  it("knows the account again after the app's own refusal of a turning on", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save, on } = await keptOnFirst();
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(setLine()!.textContent).toBe(SET_ONLY);                          // one or the other
    // its save answered, and the turning on refused by the app: the other account is the one set
    save.mockResolvedValue(viewSet);
    on.mockRejectedValue(REFUSED);
    fireEvent.click(act());
    await waitFor(() => expect(within(step()).getByRole("alert").textContent).toBe(REFUSED.message));
    // asked for again with no answer: it is named, since it is known
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    await waitFor(() => expect(accountLine()!.textContent).toBe(ACCOUNT_IS("work@example.com")));
  });

  it("knows it again after a view read since says which account is set", async () => {
    owners = [account("d", "ana@example.com"), account("e", "work@example.com")];
    const { save } = await keptOnFirst();
    fireEvent.click(within(step()).getAllByRole("radio")[1]);                // the other account
    save.mockImplementation((_body, signal) => never(signal));
    fireEvent.click(act());
    expect((await within(step()).findByRole("alert")).textContent).toBe(NO_ANSWER);
    expect(setLine()!.textContent).toBe(SET_ONLY);
    await lands(viewSet);                                                    // the first account, as it was
    expect(within(step()).getByRole("alert").textContent).toBe(AS_IT_WAS);
    fireEvent.click(within(step()).getAllByRole("radio")[0]);                // the first chosen again
    fireEvent.click(act());                                                  // and its save with no answer
    await waitFor(() => expect(accountLine()!.textContent).toBe(ACCOUNT_IS("ana@example.com")));
  });

  it("brings the word of no answer into sight as it is said: a tall step holds its foot below what shows", async () => {
    const seen = vi.fn();
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen(this); };
    try {
      vi.spyOn(ControllerApi, "save").mockImplementation((_body, signal) => never(signal));
      away();
      render(<StepManager at={2} workspace answerWithin={40} />);
      await waitFor(() => expect(act().disabled).toBe(false));
      fireEvent.click(act());
      const word = await within(step()).findByRole("alert");
      await waitFor(() => expect(seen.mock.calls.some((c) => c[0] === word)).toBe(true));
    } finally {
      Element.prototype.scrollIntoView = had;
    }
  });

});

describe("the step's cuts of the page's own words", () => {
  it("are word for word inside their sources", () => {
    expect(LINKED_WORDS).toContain(SIGNED_CHOICE);
    // a sentence whole, its caution with it: what ends the hold
    expect(SIGNED_CHOICE.endsWith("and a change of those settings ends its hold.")).toBe(true);
    expect(LINKED_WORDS.endsWith(SIGNED_CHOICE)).toBe(true);
  });
});
