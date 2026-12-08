import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Api } from "../../api";
import { ControllerApi, type RepoChecks } from "../../controller";
import { CHECKS_RISK_LINE } from "../ControllerPanel";
import { CHECKS_LINE, CHECKS_READ_MS, CHECKS_TIMED_OUT, ManagerChecks } from "./ManagerChecks";

// The checks the person's page keeps for each repository, beside the Manager's switches (4.344): read with an abort
// and a time-out, no edit before a read lands, written for one repository, the app's refusals in its own words.

const part = () => screen.getByRole("region", { name: "Your page's checks" });
const kept = (repo: string, checks: { name: string; command: string }[], paths: string[] = [], spoiled = false):
  RepoChecks => ({ repo, checks, protected: paths, at: 1_790_000_000, spoiled });
const later = <T,>() => {
  let give!: (v: T) => void;
  const p = new Promise<T>((res) => { give = res; });
  return { p, give };
};

let read: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  read = vi.spyOn(ControllerApi, "pageChecks").mockResolvedValue([kept("site", [{ name: "tests", command: "pytest -q" }],
    ["infra/"])]);
  vi.spyOn(Api, "repos").mockResolvedValue({ repos: [{ name: "site" }, { name: "docs" }] } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the checks the person's page keeps, beside the Manager's switches", () => {
  it("says what they are in one short line and its i, and offers no edit until a read lands", async () => {
    const slow = later<RepoChecks[]>();
    read.mockReturnValueOnce(slow.p);
    render(<ManagerChecks />);
    expect(within(part()).getByText(CHECKS_LINE)).toBeTruthy();
    expect(within(part()).getByRole("button", { name: "More about your page's checks" })).toBeTruthy();
    expect(within(part()).queryByRole("combobox")).toBeNull();
    expect(within(part()).getByText("Reading your page's checks.")).toBeTruthy();
    await act(async () => { slow.give([]); });
    expect(within(part()).getByRole("combobox")).toBeTruthy();
  });

  it("a read that fails says so with Retry and offers no edit; Retry reads again", async () => {
    read.mockRejectedValueOnce(new Error("Bad gateway"));
    render(<ManagerChecks />);
    const line = await within(part()).findByRole("status");
    expect(line.textContent).toBe("Your page's checks could not be read: Bad gatewayRetry");
    expect(within(part()).queryByRole("combobox")).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Retry" }));
    await within(part()).findByRole("combobox");
    expect(read).toHaveBeenCalledTimes(2);
    expect(within(part()).queryByRole("status")).toBeNull();
  });

  it("a read that never answers ends at its time-out, offers no edit, and its late answer is dropped", async () => {
    vi.useFakeTimers();
    try {
      const slow = later<RepoChecks[]>();
      read.mockReturnValueOnce(slow.p);
      render(<ManagerChecks />);
      await act(async () => { await vi.advanceTimersByTimeAsync(CHECKS_READ_MS - 1); });
      expect(within(part()).queryByRole("status")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(within(part()).getByRole("status").textContent).toBe(`${CHECKS_TIMED_OUT}Retry`);
      expect((read.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
      await act(async () => { slow.give([]); await Promise.resolve(); });
      expect(within(part()).queryByRole("combobox")).toBeNull();               // dropped: still no edit
      expect(within(part()).getByRole("status")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("edits one repository's checks from what was read, and writes them; an empty row is not sent", async () => {
    const write = vi.spyOn(ControllerApi, "setPageChecks").mockResolvedValue([
      kept("site", [{ name: "tests", command: "pytest -q" }, { name: "lint", command: "ruff check ." }], ["infra/", "keys/"]),
    ]);
    render(<ManagerChecks />);
    const pick = await within(part()).findByRole("combobox");
    await within(part()).findByRole("option", { name: "docs" });
    expect(within(part()).getByRole("option", { name: "site (1 check)" })).toBeTruthy();
    fireEvent.change(pick, { target: { value: "site" } });
    const group = within(part()).getByRole("group", { name: "Checks for site" });
    // what a check can reach, in one short line with its i, by the checks
    expect(within(group).getByText(CHECKS_RISK_LINE)).toBeTruthy();
    expect(within(group).getByRole("button", { name: "More about checks" })).toBeTruthy();
    expect((within(group).getByRole("textbox", { name: "Check 1's name" }) as HTMLInputElement).value).toBe("tests");
    expect((within(group).getByRole("textbox", { name: "Protected paths in site, one a line" }) as HTMLTextAreaElement)
      .value).toBe("infra/");
    fireEvent.click(within(group).getByRole("button", { name: "Add a check" }));
    fireEvent.change(within(group).getByRole("textbox", { name: "Check 2's name" }), { target: { value: "lint" } });
    fireEvent.change(within(group).getByRole("textbox", { name: "Check 2's command" }), { target: { value: "ruff check ." } });
    fireEvent.click(within(group).getByRole("button", { name: "Add a check" }));         // left empty: not sent
    fireEvent.change(within(group).getByRole("textbox", { name: "Protected paths in site, one a line" }),
      { target: { value: " infra/ \n\nkeys/\n" } });
    fireEvent.click(within(group).getByRole("button", { name: "Save the checks for site" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("site",
      [{ name: "tests", command: "pytest -q" }, { name: "lint", command: "ruff check ." }], ["infra/", "keys/"]));
    await within(part()).findByRole("option", { name: "site (2 checks)" });
    expect(within(group).queryByRole("textbox", { name: "Check 3's name" })).toBeNull();   // as the app kept them
  });

  it("says the app's refusal in its own words, and keeps what was typed", async () => {
    vi.spyOn(ControllerApi, "setPageChecks").mockRejectedValue(
      new Error("Across every repository, the page keeps at most 10 commands."));
    render(<ManagerChecks />);
    fireEvent.change(await within(part()).findByRole("combobox"), { target: { value: "docs" } });
    const group = within(part()).getByRole("group", { name: "Checks for docs" });
    fireEvent.change(within(group).getByRole("textbox", { name: "Check 1's name" }), { target: { value: "build" } });
    fireEvent.click(within(group).getByRole("button", { name: "Save the checks for docs" }));
    expect((await within(group).findByRole("alert")).textContent)
      .toBe("Across every repository, the page keeps at most 10 commands.");
    expect((within(group).getByRole("textbox", { name: "Check 1's name" }) as HTMLInputElement).value).toBe("build");
  });

  it("shows a repository whose checks cannot be read as such, never as having none, and saving mends it", async () => {
    read.mockResolvedValueOnce([kept("site", [], [], true)]);
    const write = vi.spyOn(ControllerApi, "setPageChecks").mockResolvedValue([kept("site", [{ name: "tests",
      command: "pytest -q" }])]);
    render(<ManagerChecks />);
    await within(part()).findByRole("option", { name: "site (cannot be read)" });
    fireEvent.change(within(part()).getByRole("combobox"), { target: { value: "site" } });
    const group = within(part()).getByRole("group", { name: "Checks for site" });
    expect(within(group).getByRole("status").textContent).toMatch(/^What your page keeps for site cannot be read/);
    fireEvent.change(within(group).getByRole("textbox", { name: "Check 1's name" }), { target: { value: "tests" } });
    fireEvent.change(within(group).getByRole("textbox", { name: "Check 1's command" }), { target: { value: "pytest -q" } });
    fireEvent.click(within(group).getByRole("button", { name: "Save the checks for site" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("site", [{ name: "tests", command: "pytest -q" }], []));
    await within(part()).findByRole("option", { name: "site (1 check)" });
    expect(within(group).queryByRole("status")).toBeNull();
  });
});
