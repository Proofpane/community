import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControllerApi, type ControllerView, type Holder } from "../controller";
import { forgetManager, useManager } from "../managerView";
import { conversation } from "./Channel";
import { paragraphsOf, PRESS_APART, PRESS_LINE, PRESS_SEALED_LINE, PressGoal } from "./PressGoal";
import type { LinkEvent } from "../api";

// The press that makes a goal of the person's own words in another session (4.344): whole paragraphs that stand
// together, all by default; a sealed note's opened words sent, and said to leave encryption; the app's refusal said.

const SET = { state: "on", account: "default" } as unknown as ControllerView["controller"];
const viewOf = (holder: Holder | null = null): ControllerView => ({
  controller: SET, requests: [], requirements: [], other_sessions: [], questions: [], decisions: [], holder,
});
// two paragraphs apart by a blank line holding a space and an empty one: a span is the note's own text between them
const NOTE = "Ship the release notes.\n\n  Then tag it v2.\nAnd push the tag.\n \n\nAsk me before deploying.";

beforeEach(() => { forgetManager(); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  forgetManager();
});

describe("the press on the person's words in another session", () => {
  it("reads paragraphs as the app does: runs of lines none blank, without the whitespace around them", () => {
    expect(paragraphsOf(NOTE).map(([s, e]) => NOTE.slice(s, e))).toEqual([
      "Ship the release notes.", "Then tag it v2.\nAnd push the tag.", "Ask me before deploying."]);
    expect(paragraphsOf("  one  \n \t \ntwo")).toEqual([[2, 5], [12, 15]]);
    expect(paragraphsOf(" \n\n ")).toEqual([]);
  });

  it("shows each paragraph to choose whole, every line of it, never cut", () => {
    // the integrating session's entry of 14:31 UTC on 2026-12-01 (4.341's rule 4: a goal's words are never cut at its
    // decision): each paragraph whole, its lines kept, and nothing that cuts a line short on the screen
    act(() => { useManager.setState({ view: viewOf() }); });
    render(<PressGoal seq={7} text={NOTE} opened={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const items = within(screen.getByRole("list", { name: "Its paragraphs" })).getAllByRole("listitem");
    const shown = items.map((li) => li.querySelector("label > span") as HTMLElement);
    expect(shown.map((x) => x.textContent)).toEqual([
      "Ship the release notes.", "Then tag it v2.\nAnd push the tag.", "Ask me before deploying."]);
    for (const x of shown) {
      expect(x.className).not.toContain("truncate");
      expect(x.className).toContain("whitespace-pre-wrap");
    }
  });

  it("is offered only where the Manager is set and no linked session holds its role", () => {
    const { rerender } = render(<PressGoal seq={7} text={NOTE} opened={false} />);
    expect(screen.queryByRole("button", { name: "Make it a goal" })).toBeNull();          // no Manager read
    act(() => { useManager.setState({ view: viewOf({ link: "L1" } as Holder) }); });
    rerender(<PressGoal seq={7} text={NOTE} opened={false} />);
    expect(screen.queryByRole("button", { name: "Make it a goal" })).toBeNull();          // a holder: refused there
    act(() => { useManager.setState({ view: viewOf() }); });
    rerender(<PressGoal seq={7} text={NOTE} opened={false} />);
    expect(screen.getByRole("button", { name: "Make it a goal" })).toBeTruthy();
  });

  it("makes the whole note a goal by default, says what the goal keeps, and reads the view again", async () => {
    act(() => { useManager.setState({ view: viewOf() }); });
    const press = vi.spyOn(ControllerApi, "press").mockResolvedValue({ n: 5 } as never);
    const read = vi.spyOn(ControllerApi, "view").mockResolvedValue(viewOf());
    render(<PressGoal seq={7} text={NOTE} opened={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const group = screen.getByRole("group", { name: "Make it a goal" });
    expect(within(group).getByText(PRESS_LINE)).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "More about making it a goal" }));
    const more = screen.getByRole("dialog", { name: "Making it a goal" }).textContent ?? "";
    // what the goal carries and where its tasks start, as the app and the workspace hold it (the fixed list's C19)
    expect(more).toContain("it carries the checks your page keeps as you press, and its plan takes those of its own "
      + "repositories");
    expect(more).toContain("Its tasks start in any repository its plan reaches, as a goal from the goal box does.");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Making it a goal" })).getByRole("button", { name: "Close" }));
    const boxes = within(group).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true, true]);
    fireEvent.click(within(group).getByRole("button", { name: "Make it a goal" }));
    await waitFor(() => expect(press).toHaveBeenCalledWith(7, null, null));
    expect((await screen.findByRole("status")).textContent).toBe("Made goal 5.");
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Make it a goal" })).toBeNull();    // not offered again for this note
  });

  it("sends the span of the paragraphs chosen word for word, and refuses a choice that does not stand together", async () => {
    act(() => { useManager.setState({ view: viewOf() }); });
    const press = vi.spyOn(ControllerApi, "press").mockResolvedValue({ n: 6 } as never);
    vi.spyOn(ControllerApi, "view").mockResolvedValue(viewOf());
    render(<PressGoal seq={7} text={NOTE} opened={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const group = screen.getByRole("group", { name: "Make it a goal" });
    const boxes = within(group).getAllByRole("checkbox");
    fireEvent.click(boxes[1]);                                                 // the first and the last: apart
    expect(within(group).getByText(PRESS_APART)).toBeTruthy();
    expect((within(group).getByRole("button", { name: "Make it a goal" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(boxes[1]);
    fireEvent.click(boxes[0]);                                                 // the second and the third
    expect(within(group).queryByText(PRESS_APART)).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Make it a goal" }));
    await waitFor(() => expect(press).toHaveBeenCalledWith(7,
      "Then tag it v2.\nAnd push the tag.\n \n\nAsk me before deploying.", null));
  });

  it("for a sealed note it sends the words the page opened, and says they leave encryption", async () => {
    act(() => { useManager.setState({ view: viewOf() }); });
    const press = vi.spyOn(ControllerApi, "press").mockResolvedValue({ n: 8 } as never);
    vi.spyOn(ControllerApi, "view").mockResolvedValue(viewOf());
    render(<PressGoal seq={9} text="Rotate the staging key." opened />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const group = screen.getByRole("group", { name: "Make it a goal" });
    expect(within(group).getByText(PRESS_SEALED_LINE)).toBeTruthy();
    expect(within(group).queryByRole("checkbox")).toBeNull();                   // one paragraph: nothing to choose
    fireEvent.click(within(group).getByRole("button", { name: "Make it a goal" }));
    await waitFor(() => expect(press).toHaveBeenCalledWith(9, null, "Rotate the staging key."));
  });

  it("says the app's refusal in its own words, and makes nothing", async () => {
    act(() => { useManager.setState({ view: viewOf() }); });
    vi.spyOn(ControllerApi, "press").mockRejectedValue(new Error("A goal is made of whole paragraphs of the note, word for word."));
    render(<PressGoal seq={7} text={NOTE} opened={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Make it a goal" })).getByRole("button", { name: "Make it a goal" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A goal is made of whole paragraphs of the note, word for word.");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("group", { name: "Make it a goal" })).toBeTruthy();
  });

  it("marks a note of the person's words that came sealed and was opened, and no other", () => {
    const ev = (seq: number, over: Partial<LinkEvent>): LinkEvent =>
      ({ seq, time: "2026-10-03T00:00:00Z", kind: "note", from: "mac", to: "owner", ref: null, text: "", ...over });
    const open = (e: LinkEvent) => (e.seq === 3 ? { ok: false as const, seal: { state: "locked" } as never }
      : { ok: true as const, value: e.seq === 1 ? "Opened words." : String(e.text), inClear: false });
    const got = conversation([ev(1, { mirror: "owner", text: "e2e1.sealed" }), ev(2, { mirror: "owner", text: "Plain." }),
      ev(3, { mirror: "owner", text: "e2e1.locked" }), ev(4, { mirror: "session", text: "e2e1.x" })], "mac", undefined, { open });
    expect(got.map((s) => [s.seq, s.opened ?? false])).toEqual([[1, true], [2, false], [3, false], [4, false]]);
    expect(got[0].text).toBe("Opened words.");
  });

  it("for a sealed note it sends the paragraphs chosen alone, never the rest of the note", async () => {
    act(() => { useManager.setState({ view: viewOf() }); });
    const press = vi.spyOn(ControllerApi, "press").mockResolvedValue({ n: 9 } as never);
    vi.spyOn(ControllerApi, "view").mockResolvedValue(viewOf());
    render(<PressGoal seq={11} text={"Rotate the staging key.\n\nThen tell me."} opened />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const group = screen.getByRole("group", { name: "Make it a goal" });
    fireEvent.click(within(group).getAllByRole("checkbox")[0]);
    fireEvent.click(within(group).getByRole("button", { name: "Make it a goal" }));
    await waitFor(() => expect(press).toHaveBeenCalledWith(11, null, "Then tell me."));
  });

  it("says the app's refusal where the view lacks a note's standing goal, calls nothing made, offers no press", async () => {
    // the fixed list's C20 (a pressed goal older than the view's window of requests, or pressed on another device), and
    // cold read 4's finding 1: other paragraphs chosen make nothing, so the line is the app's words, never "Made goal"
    act(() => { useManager.setState({ view: viewOf() }); });
    const refusal = "A goal was made of that note already: goal 3.";
    const press = vi.spyOn(ControllerApi, "press").mockRejectedValue(new Error(refusal));
    vi.spyOn(ControllerApi, "view").mockResolvedValue(viewOf());
    render(<PressGoal seq={7} text={NOTE} opened={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Make it a goal" }));
    const group = screen.getByRole("group", { name: "Make it a goal" });
    fireEvent.click(within(group).getAllByRole("checkbox")[0]);                 // the first paragraph left out
    fireEvent.click(within(group).getAllByRole("checkbox")[1]);                 // and the second: the last alone
    fireEvent.click(within(group).getByRole("button", { name: "Make it a goal" }));
    await waitFor(() => expect(press).toHaveBeenCalledWith(7, "Ask me before deploying.", null));
    expect((await screen.findByRole("status")).textContent).toBe(refusal);
    expect(screen.queryByText(/^Made goal/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Make it a goal" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("withholds the press for a note whose goal stands, read from the view so it holds after a remount", () => {
    const goal = { id: "g".repeat(32), n: 7, text: "Words.", digest: "d", at: 1, go_at: null, withdrawn_at: null,
      requirements: [], checks: null, unchosen: [], topic: { kind: "pressed", by_press: true, source: 7 } };
    act(() => { useManager.setState({ view: { ...viewOf(), requests: [goal] } as ControllerView }); });
    const { rerender } = render(<PressGoal seq={7} text={NOTE} opened={false} />);
    expect(screen.getByRole("status").textContent).toBe("Made goal 7.");
    expect(screen.queryByRole("button", { name: "Make it a goal" })).toBeNull();
    rerender(<PressGoal seq={8} text={NOTE} opened={false} />);                 // another note: offered
    expect(screen.getByRole("button", { name: "Make it a goal" })).toBeTruthy();
    act(() => { useManager.setState({ view: { ...viewOf(), requests: [{ ...goal, withdrawn_at: 2 }] } as ControllerView }); });
    rerender(<PressGoal seq={7} text={NOTE} opened={false} />);                 // its goal withdrawn: offered again
    expect(screen.getByRole("button", { name: "Make it a goal" })).toBeTruthy();
  });
});

