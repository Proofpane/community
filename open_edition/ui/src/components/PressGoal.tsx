// The person's press that makes a goal of their own words in another session (4.343's design, section 3.4): on a note
// of a linked session's mirror "owner" (what they typed there, as its mirror reports it), the paragraphs chosen, all
// by default and standing together, are posted with the note's number (ControllerApi.press), and for a
// sealed note the words the page opened, which then leave encryption: the goal is kept in the clear, as every goal
// is. It carries the checks the person's page keeps, and the Manager cannot withdraw it. Offered where the account's
// Manager is set and no linked session holds its role (the app refuses a press then). Refused: the app's own words,
// and nothing is made.
import { useState } from "react";
import { ControllerApi } from "../controller";
import { actOnManager, errorWords, managerSet, useManager } from "../managerView";
import { InfoButton } from "./path/parts";

export const PRESS_LINE = "The goal keeps these words as yours, with your page's checks.";
export const PRESS_SEALED_LINE = "Its words leave encryption: the goal keeps them in the clear.";
export const PRESS_APART = "Choose paragraphs that stand together.";
// the app's refusal of a further press of a note while the goal it made stands (press_goal), whatever words are sent
export const MADE_ALREADY = /^A goal was made of that note already: goal (\d+)\.$/;

/** Each paragraph's start and end in the text, as the app reads paragraphs (_paragraphs): a run of lines none of
 *  which is blank, from its first character that is not whitespace to just after its last. */
export function paragraphsOf(text: string): [number, number][] {
  const out: [number, number][] = [];
  let start: number | null = null;
  let last = 0;
  let i = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) {
      if (start === null) start = i + line.length - line.trimStart().length;
      last = i + line.trimEnd().length;
    } else if (start !== null) {
      out.push([start, last]);
      start = null;
    }
    i += line.length + 1;
  }
  if (start !== null) out.push([start, last]);
  return out;
}

export function PressGoal({ seq, text, opened }: { seq: number; text: string; opened: boolean }) {
  const view = useManager((s) => s.view);
  const paras = paragraphsOf(text);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<boolean[]>(() => paras.map(() => true));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [made, setMade] = useState<number | null>(null);
  // the app's refusal of a press of a note whose goal stands (MADE_ALREADY), in its own words: nothing was made
  const [already, setAlready] = useState<string | null>(null);
  if (!managerSet(view) || view?.holder || paras.length === 0) return null;
  // a goal this note made that stands: said, and the press withheld, as the app refuses a second (press_goal); read
  // from the view, so it holds after the page is drawn again
  const stands = view?.requests.find((r) => r.topic?.kind === "pressed" && r.topic.source === seq && !r.withdrawn_at);
  const shown = made ?? stands?.n ?? null;
  const picked = chosen.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  const together = picked.length > 0 && picked[picked.length - 1] - picked[0] + 1 === picked.length;
  const make = async () => {
    // the whole note where every paragraph is chosen; else the span of those chosen, word for word
    const words = picked.length === paras.length ? null : text.slice(paras[picked[0]][0], paras[picked[picked.length - 1]][1]);
    let n: number | null = null;
    let before: string | null = null;
    setBusy(true);
    try {
      // a sealed note's words the app has only from the page: the span chosen alone is sent, as the words opened
      const ok = await actOnManager(async () => {
        try {
          n = (await ControllerApi.press(seq, opened ? null : words, opened ? (words ?? text) : null)).n;
        } catch (e) {
          // a goal this note made that the view does not hold (older than its window, or pressed on another device
          // since the view was read): the app's refusal says so in its own words, the press withheld after it, and
          // nothing is called made, whichever paragraphs were chosen (cold read 4's finding 1)
          const words = errorWords(e);
          if (!MADE_ALREADY.test(words)) throw e;
          before = words;
        }
      }, setSaid);
      if (ok) {
        if (before !== null) setAlready(before);
        else setMade(n);
        setOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1 flex max-w-[85%] flex-col items-end gap-1 text-[11px] text-muted">
      {shown !== null && <span role="status">Made goal {shown}.</span>}
      {shown === null && already !== null && <span role="status">{already}</span>}
      {!open && shown === null && already === null && (
        <button type="button" className="underline underline-offset-2 hover:text-fg" onClick={() => { setSaid(null); setOpen(true); }}>
          Make it a goal
        </button>
      )}
      {open && (
        <div role="group" aria-label="Make it a goal"
          className="w-full space-y-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-left text-[12px] text-fg-dim">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">{opened ? PRESS_SEALED_LINE : PRESS_LINE}</span>
            <InfoButton label="More about making it a goal" title="Making it a goal">
              <p>
                The goal is yours: it carries the checks your page keeps as you press, and its plan takes those of its
                own repositories. Its tasks start in any repository its plan reaches, as a goal from the goal box does.
                The Manager can neither withdraw it nor file another in its place.
              </p>
              <p>It takes whole paragraphs, word for word, so that nothing you wrote is turned around.</p>
              {opened && (
                <p>
                  Encryption keeps the session's notes sealed on the server. A goal is kept in the clear, as every
                  goal is, so that the Manager can read it.
                </p>
              )}
            </InfoButton>
          </div>
          {paras.length > 1 && (
            <ul className="space-y-1" aria-label="Its paragraphs">
              {paras.map(([s, e], i) => (
                <li key={s}>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5" checked={chosen[i]} disabled={busy}
                      onChange={() => setChosen(chosen.map((c, j) => (j === i ? !c : c)))} />
                    {/* each paragraph whole, every line of it: a goal's words are never cut at its choosing */}
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{text.slice(s, e)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {!together && picked.length > 0 && <p className="text-[11.5px] text-wait">{PRESS_APART}</p>}
          {said && <p role="alert" className="text-[11.5px] text-fail">{said}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn btn-sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-sm btn-primary" disabled={busy || !together} onClick={() => void make()}>
              Make it a goal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
