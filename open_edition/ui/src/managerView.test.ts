import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, OLD_SIGN_IN } from "./api";
import { ControllerApi, type ControllerView } from "./controller";
import {
  actOnManager, forgetManager, managerAbsent, managerSet, NO_VIEW_ANSWER, noManager, readManager, useManager,
} from "./managerView";

// The page's one read of the Manager's view: what it keeps of an answer, and of each refusal.

const view: ControllerView = {
  controller: null, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder: null,
};

beforeEach(() => forgetManager());
afterEach(() => vi.restoreAllMocks());

describe("whether a Manager is set", () => {
  const controller = (account: string | null) => ({ account, state: "off" }) as ControllerView["controller"];
  it("is not so for its row alone, which the app makes as its settings or the linked sessions are read", () => {
    expect(managerSet(null)).toBe(false);
    expect(managerSet(view)).toBe(false);
    expect(managerSet({ ...view, controller: controller(null) })).toBe(false);
  });
  it("is so once it has an account, or a linked session is kept as its holder, live or ended", () => {
    expect(managerSet({ ...view, controller: controller("default") })).toBe(true);
    const holder = { link: "L1", live: true } as ControllerView["holder"];
    expect(managerSet({ ...view, controller: controller(null), holder })).toBe(true);
    expect(managerSet({ ...view, controller: controller(null), holder: { ...holder!, live: false } })).toBe(true);
    expect(managerSet({ ...view, controller: null, holder })).toBe(false);          // no row, no Manager
  });
});

describe("the page's read of the Manager's view", () => {
  it("takes the summary's word that the routes answer this account nothing, and reads none", async () => {
    const read = vi.spyOn(ControllerApi, "view").mockResolvedValue(view);
    await readManager();
    noManager();
    expect(useManager.getState()).toEqual({ view: null, ready: true, error: null, none: true, absent: false });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps the view an answer gives, and says the read answered", async () => {
    expect(useManager.getState()).toEqual({ view: null, ready: false, error: null, none: false, absent: false });
    vi.spyOn(ControllerApi, "view").mockResolvedValue(view);
    expect(await readManager()).toBe(true);
    expect(useManager.getState()).toEqual({ view, ready: true, error: null, none: false, absent: false });
  });

  it("says a server from before the Manager has none, and keeps what it had read", async () => {
    vi.spyOn(ControllerApi, "view").mockResolvedValueOnce(view).mockRejectedValue(new ApiError(404, "Not Found"));
    await readManager();
    expect(await readManager()).toBe(false);
    const s = useManager.getState();
    expect(s.error).toBe("This server does not have the Manager yet: it comes with a later version of Proofpane "
      + "Community.");
    expect(s.none).toBe(false);
    expect(s.absent).toBe(true);                  // a server from before the Manager: the main panel is as before it
    expect(s.view).toBe(view);                    // a read that failed takes nothing of the last one away
    expect(s.ready).toBe(true);
  });

  it("takes the routes' own refusal, of an account with no workspace and no link, as no Manager to read", async () => {
    vi.spyOn(ControllerApi, "view").mockResolvedValueOnce(view)
      .mockRejectedValue(new ApiError(404, "This deployment does not offer a workspace to this account."));
    await readManager();
    expect(await readManager()).toBe(false);
    expect(useManager.getState()).toEqual({ view: null, ready: true, none: true, absent: false,
      error: "This deployment does not offer a workspace to this account." });
  });

  it("draws nothing of a sign-in that ended, and waits out one the page has replaced", async () => {
    const read = vi.spyOn(ControllerApi, "view").mockResolvedValueOnce(view)
      .mockRejectedValueOnce(new ApiError(401, OLD_SIGN_IN));
    await readManager();
    expect(await readManager()).toBeNull();                               // overtaken: nothing read, nothing failed
    expect(useManager.getState().view).toBe(view);
    read.mockRejectedValueOnce(new ApiError(401, "Not signed in"));
    expect(await readManager()).toBe(false);
    expect(useManager.getState()).toMatchObject({ view: null, none: false,
      error: "This page is not signed in: sign in again, then reload it." });
  });

  it("takes a read that was aborted as no failure, and changes nothing", async () => {
    vi.spyOn(ControllerApi, "view").mockRejectedValue(new DOMException("aborted", "AbortError"));
    expect(await readManager()).toBeNull();
    expect(useManager.getState()).toEqual({ view: null, ready: false, error: null, none: false, absent: false });
  });

  // one account's Manager is never drawn for the next: what was asked before a forget is dropped when it lands
  it("drops an answer that was asked before the page forgot the Manager, as at another account's sign-in", async () => {
    let answer: (v: ControllerView) => void = () => {};
    vi.spyOn(ControllerApi, "view").mockImplementation(() => new Promise<ControllerView>((done) => { answer = done; }));
    const first = readManager();
    forgetManager();                                                      // the account changed while it was asked
    answer({ ...view, requests: [{ id: "theirs" }] as ControllerView["requests"] });
    expect(await first).toBeNull();
    expect(useManager.getState()).toEqual({ view: null, ready: false, error: null, none: false, absent: false });
  });

  it("keeps the newest read's answer where two are under way and the older lands last", async () => {
    const answers: ((v: ControllerView) => void)[] = [];
    vi.spyOn(ControllerApi, "view").mockImplementation(() => new Promise<ControllerView>((done) => { answers.push(done); }));
    const older = readManager();
    const newer = readManager();
    const fresh = { ...view, decisions: [{ id: "new" }] as ControllerView["decisions"] };
    answers[1](fresh);
    expect(await newer).toBe(true);
    answers[0](view);
    expect(await older).toBeNull();
    expect(useManager.getState().view).toBe(fresh);
  });

  it("notes a server that has no Manager at all, until the page forgets or one answers", async () => {
    const read = vi.spyOn(ControllerApi, "view").mockRejectedValue(new ApiError(404, "Not Found"));
    expect(managerAbsent()).toBe(false);
    await readManager();
    expect(managerAbsent()).toBe(true);
    read.mockResolvedValue(view);
    await readManager();
    expect(managerAbsent()).toBe(false);
  });

  it("reads the view again at once after an act, and gives a refusal's own words back", async () => {
    const read = vi.spyOn(ControllerApi, "view").mockResolvedValue(view);
    const said = vi.fn();
    const done = vi.fn().mockResolvedValue(undefined);
    expect(await actOnManager(done, said)).toBe(true);
    expect(done).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(said.mock.calls).toEqual([[null]]);
    said.mockClear();
    expect(await actOnManager(() => Promise.reject(new ApiError(400, "A goal is at most 4,000 characters.")), said))
      .toBe(false);
    expect(said.mock.calls).toEqual([[null], ["A goal is at most 4,000 characters."]]);
    expect(read).toHaveBeenCalledTimes(1);                                // a refusal changes nothing: no read
  });

  // ---- 4.345: a read that is not answered (the record's section 2.1, A2): given up at a bound, and said as failed
  const never = (signal?: AbortSignal) => new Promise<never>((_, reject) => {
    const letGo = () => reject(new DOMException("let go", "AbortError"));
    if (signal?.aborted) letGo(); else signal?.addEventListener("abort", letGo);   // as a browser's request ends
  });

  it("gives up a read that is not answered within the bound, and counts it as one that failed: the view read before stays", async () => {
    vi.spyOn(ControllerApi, "view").mockResolvedValueOnce(view);
    expect(await readManager()).toBe(true);
    const asked = vi.spyOn(ControllerApi, "view").mockImplementation((signal) => never(signal));
    expect(await readManager(undefined, 30)).toBe(false);                  // it ends: whoever waits for it goes on
    expect((asked.mock.calls.at(-1)![0] as AbortSignal).aborted).toBe(true);   // let go, not left under way
    expect(useManager.getState()).toMatchObject({ view, ready: true, error: NO_VIEW_ANSWER });
    // a read that lands after it takes the word away
    asked.mockResolvedValue({ ...view });
    expect(await readManager()).toBe(true);
    expect(useManager.getState().error).toBeNull();
  });

  it("says a first read that is not answered as a read that failed, with nothing read", async () => {
    vi.spyOn(ControllerApi, "view").mockImplementation((signal) => never(signal));
    expect(await readManager(undefined, 30)).toBe(false);
    expect(useManager.getState()).toMatchObject({ view: null, ready: true, error: NO_VIEW_ANSWER, none: false });
  });

  it("still takes a read its caller let go as no failure, within the bound", async () => {
    vi.spyOn(ControllerApi, "view").mockImplementation((signal) => never(signal));
    const ctl = new AbortController();
    const reading = readManager(ctl.signal, 5000);
    ctl.abort();
    expect(await reading).toBeNull();
    expect(useManager.getState()).toMatchObject({ ready: false, error: null });
  });
});
