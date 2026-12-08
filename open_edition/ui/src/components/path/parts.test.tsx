import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InfoButton } from "./parts";

// The i's box on a computer (4.344's pictures at its head, the integrating session's entry of 14:31 UTC on
// 2026-12-01): it opens where the window has room, bounded to it with its own scroll, wherever the i sits. The page
// draws no layout here, so the i's place and the box's height are given.

const browser = (phone: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({
  matches: phone && query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
}));
const place = (top: number, height = 22) => vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect")
  .mockReturnValue({ top, bottom: top + height, left: 900, right: 922, width: 22, height, x: 900, y: top,
    toJSON: () => ({}) } as DOMRect);
const tall = (px: number) => vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(px);
const open = () => {
  render(<InfoButton label="More about your messages" title="Your messages"><p>Its words.</p></InfoButton>);
  fireEvent.click(screen.getByRole("button", { name: "More about your messages" }));
  return screen.getByRole("dialog", { name: "Your messages" });
};

beforeEach(() => {
  browser(false);
  vi.stubGlobal("innerHeight", 900);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the i's box on a computer", () => {
  it("opens above an i at the window's foot where its words do not fit below, bounded to the room there", () => {
    place(860);                                         // the box line's i, at a 900-point window's foot
    tall(600);
    const box = open();
    expect(box.className).toContain("bottom-full");
    expect(box.className).not.toContain("top-full");
    expect(box.className).toContain("overflow-y-auto");
    expect(box.style.maxHeight).toBe("848px");          // the room above the i, less the window's margin
  });

  it("opens below an i near the window's top, bounded to the room below with its own scroll", () => {
    place(40);
    tall(2000);                                         // more words than the window holds
    const box = open();
    expect(box.className).toContain("top-full");
    expect(box.className).not.toContain("bottom-full");
    expect(box.style.maxHeight).toBe("826px");          // the room below the i, less the window's margin
    expect(box.className).toContain("overflow-y-auto");
  });

  it("opens below where its words fit there, wherever the i sits", () => {
    place(500);
    tall(200);
    const box = open();
    expect(box.className).toContain("top-full");
    expect(box.style.maxHeight).toBe("366px");
  });

  it("stays a sheet from the foot on a phone, as before", () => {
    browser(true);
    place(860);
    tall(600);
    const box = open();
    expect(box.className).not.toContain("bottom-full");
    expect(box.className).not.toContain("top-full");
    expect(box.style.maxHeight).toBe("");
  });
});
