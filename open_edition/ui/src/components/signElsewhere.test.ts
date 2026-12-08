import { afterEach, describe, expect, it, vi } from "vitest";

// Where a page cannot sign a command, Linked sessions says where the signature can be made (Channel's
// SIGN_ELSEWHERE; 4.345's item 3). An app signs nothing, and names a browser at its server's address. A browser's
// own server() is empty: it names the page's own address, in the words the Manager's panel has for a browser that
// offers no passkey, so that the sentence does not send the person to the browser they are in.
// The address is read in one place, api.ts's signingHost, for these words and the Manager's panel's: Linked sessions'
// own file never names the page's address (tests/test_ade_link_page.py holds its commands to the server's answer).

afterEach(() => { vi.doUnmock("../api"); vi.resetModules(); localStorage.clear(); });

describe("where a command is signed, as Linked sessions says it", () => {
  it("names the page's own address in a browser, whose server() is empty", async () => {
    vi.resetModules();
    const { server } = await import("../api");
    expect(server()).toBe("");                                 // empty, never undefined: the state the fault was in
    const { SIGN_ELSEWHERE } = await import("./Channel");
    expect(SIGN_ELSEWHERE()).toBe("Commands are signed with one of your passkeys, which this browser does not offer: "
      + "send them from a browser that does, at localhost:3000.");
  });

  it("names the deployment's public address where the server has said it: the one every signature covers", async () => {
    vi.resetModules();
    const { useStore } = await import("../store");
    useStore.setState({ links: { links: [], questions: [], public_url: "https://public.example", asks: [] } as never });
    const { SIGN_ELSEWHERE } = await import("./Channel");
    expect(SIGN_ELSEWHERE()).toBe("Commands are signed with one of your passkeys, which this browser does not offer: "
      + "send them from a browser that does, at public.example.");
  });

  it("names the app's server in an app, as before: a browser at that address signs", async () => {
    vi.resetModules();
    // an app's server is the address the person gave at sign-in, kept on the device: read by api.ts's own server(),
    // which its signingHost asks (a stand-in for server() alone would not reach it)
    localStorage.setItem("pp-open-server", "https://pp.example");
    vi.doMock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), APP: true }));
    const { server } = await import("../api");
    expect(server()).toBe("https://pp.example");
    const { SIGN_ELSEWHERE } = await import("./Channel");
    expect(SIGN_ELSEWHERE()).toBe("Commands are signed with one of your passkeys, which work only in a browser at "
      + "pp.example: send them from there.");
  });
});
