// The parts the Manager's path draws with (the queue's section 4.342, on 4.341's design): its diagram of steps, a
// short line with the rest of its words behind a circled i, and the box or sheet an i opens. A step shows one short
// line; what explains it waits behind the i, which holds nothing: the step's controls work whether or not it was
// opened. A risk point's text has its own i (RiskTerms.tsx's RiskCut), which opens the text itself.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Check, Info, KeyRound, MessageSquare, X, type LucideIcon } from "lucide-react";
import { useMedia } from "../../useMedia";

export interface PathStep { name: string; icon: LucideIcon }
/** The path's three steps. Where the deployment gives the account no workspace the first does not show: no account
 *  signs in without one, and a running session needs none (STEPS_NO_WORKSPACE). */
export const STEPS: PathStep[] = [
  { name: "Accounts", icon: KeyRound }, { name: "Manager", icon: Bot }, { name: "Talk", icon: MessageSquare },
];
export const STEPS_NO_WORKSPACE: PathStep[] = STEPS.slice(1);

/** The path's diagram: its steps in a row, the one the person is on lit, the ones done ticked. `at` counts from 1. */
export function Stepper({ at, steps = STEPS, wide, passed = [] }: {
  at: number; steps?: PathStep[]; wide?: boolean;
  /** the steps before `at`, by their numbers, that the person passed without doing (step 1, on the way to a
   *  running session with no account): drawn as passed, never ticked as done */
  passed?: number[];
}) {
  return (
    <ol className="flex items-start justify-center" aria-label={`Step ${at} of ${steps.length}`}>
      {steps.map((s, i) => {
        const n = i + 1;
        const done = n < at && !passed.includes(n);
        const now = n === at;
        const ring = done ? "border-done/50 bg-done/10 text-done" : now ? "border-accent bg-accent/10 text-accent"
          : "border-line-strong text-faint";
        return (
          <li key={s.name} className="flex items-start" aria-current={now ? "step" : undefined}>
            {i > 0 && (
              <span aria-hidden
                className={`mt-[19px] h-px ${wide ? "w-28" : "w-11"} ${n <= at ? "bg-accent/60" : "bg-line-strong"}`} />
            )}
            <span className="flex w-[76px] flex-col items-center gap-1.5">
              <span className={`flex h-10 w-10 items-center justify-center rounded-full border ${ring}`}>
                {done ? <Check size={17} aria-hidden /> : <s.icon size={17} aria-hidden />}
              </span>
              <span className={`text-[12px] font-medium ${now ? "text-fg" : done ? "text-fg-dim" : "text-faint"}`}>
                {done && <span className="sr-only">Done: </span>}{n}. {s.name}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// a sheet stands on the screen's foot: safe-margin (index.css) keeps it clear of a phone's sides, its foot's
// margin is taken off again, and its own background runs under the home indicator, its last line above it
const SHEET = "safe-margin mb-0 max-h-[88%] w-full overflow-y-auto rounded-t-2xl border-t border-line-strong bg-panel "
  + "px-5 pt-3 pb-[max(1.25rem,var(--safe-bottom))] text-left";
const BOX = "absolute z-40 w-[min(360px,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-line-strong bg-raised "
  + "p-3.5 text-left shadow-2xl shadow-black/60";
// the window's margin a box on a computer keeps clear of its top and foot
const ROOM = 12;

/** A circled i and the words it opens: a box by it on a computer, a sheet from the foot on a phone, closed by its
 *  own button, by Escape or, on a phone, by a tap beside it. `label` names the button ("More about the Manager"),
 *  `title` the words it opens. `side` is the edge of the i the box keeps to. */
export function InfoButton({ label, title, children, side = "right" }: {
  label: string; title: string; children: ReactNode; side?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const phone = useMedia("(max-width: 767px)");
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // on a computer, the box opens where the window has room: below the i where its words fit there, else on the side
  // with more room, bounded to that room with its own scroll, wherever the i sits (an i at the window's foot opened
  // its words past the edge: 4.344's pictures at its head), measured again as the window changes
  const [place, setPlace] = useState<{ up: boolean; most: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || phone) return;
    const fit = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r || !box.current) return;
      const below = window.innerHeight - r.bottom - ROOM;
      const above = r.top - ROOM;
      const up = box.current.scrollHeight > below && above > below;
      setPlace({ up, most: Math.max(0, Math.floor(up ? above : below)) });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, phone]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // on top, the key closes it; under a dialog opened since, it goes with that dialog. The key is taken, so
      // that what the i stands in (a lane opened, a step) does not close with it at the same press
      const layers = document.querySelectorAll('[role="dialog"][aria-modal="true"], [cmdk-root]');
      const top = layers[layers.length - 1];
      if (!top || top.contains(box.current)) { e.preventDefault(); setOpen(false); }
    };
    // a press beside it closes it, so that two never stand open at once
    const beside = (e: MouseEvent) => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener("keydown", esc, true);
    document.addEventListener("mousedown", beside);
    return () => { window.removeEventListener("keydown", esc, true); document.removeEventListener("mousedown", beside); };
  }, [open]);
  const words = (
    <div ref={box} id={id} role="dialog" aria-modal="false" aria-label={title}
      className={phone ? SHEET
        : `${BOX} ${place?.up ? "bottom-full mb-1" : "top-full mt-1"} ${side === "right" ? "right-0" : "left-0"}`}
      style={phone || !place ? undefined : { maxHeight: place.most }}>
      {phone && <div aria-hidden className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" />}
      <div className="mb-2 flex items-center gap-2">
        <span aria-hidden className="flex h-[20px] w-[20px] flex-none items-center justify-center rounded-full bg-accent/15 text-accent">
          <Info size={14} />
        </span>
        <span className="min-w-0 flex-1 text-[13.5px] font-semibold">{title}</span>
        <button type="button" className="icon-btn !h-6 !w-6 flex-none" aria-label="Close" onClick={() => setOpen(false)}>
          <X size={14} />
        </button>
      </div>
      <div className="space-y-2 text-[12.5px] leading-relaxed text-fg-dim">{children}</div>
    </div>
  );
  return (
    <span ref={wrap} className="relative inline-flex flex-none">
      <button ref={button} type="button" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => setOpen((v) => !v)}
        className={`touch-target inline-flex h-[22px] w-[22px] items-center justify-center rounded-full ${open ? "bg-accent/15 text-accent" : "text-muted hover:text-fg"}`}>
        <Info size={15} />
      </button>
      {open && (phone ? (
        <span className="fixed inset-0 z-50 flex items-end bg-black/55"
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          {words}
        </span>
      ) : words)}
    </span>
  );
}

/** A step's one short line, with the rest of its words behind its i. */
export function Line({ children, label, title, more, className = "" }: {
  children: ReactNode; label: string; title: string; more: ReactNode; className?: string;
}) {
  return (
    <div className={`flex items-center justify-center gap-1.5 text-center text-[13.5px] text-fg-dim ${className}`}>
      <span>{children}</span>
      <InfoButton label={label} title={title}>{more}</InfoButton>
    </div>
  );
}

/** A step's frame: the diagram, the step's line, its body, what stands at its foot, and its one filled action. On a
 *  phone the action keeps to the foot of the screen; on a computer the step is a column in the middle. */
export function StepFrame({ at, steps, passed, line, children, foot, action, label }: {
  at: number; steps?: PathStep[]; passed?: number[]; line: ReactNode; children: ReactNode; foot?: ReactNode;
  action?: ReactNode; label: string;
}) {
  const phone = useMedia("(max-width: 767px)");
  return (
    // relative: the step scrolls what it holds, an absolutely positioned line among it (one read out for a screen
    // reader is), which would else be held by the page's body and make the document itself scroll under a tall step
    <section className="relative h-full overflow-y-auto bg-bg" aria-label={label}>
      <div className={`mx-auto flex min-h-full w-full flex-col ${phone ? "px-4 pb-3 pt-4" : "max-w-[580px] px-6 pb-8 pt-10"}`}>
        <Stepper at={at} steps={steps} wide={!phone} passed={passed} />
        <div className={phone ? "mt-4" : "mt-5"}>{line}</div>
        <div className={phone ? "mt-4 space-y-2" : "mt-5 space-y-2.5"}>{children}</div>
        {phone ? <div className="flex-1" /> : <div className="h-6 flex-none" />}
        {foot && <div className="mt-3 space-y-2">{foot}</div>}
        {action && <div className="mt-3 pb-[max(0.25rem,var(--safe-bottom))]">{action}</div>}
      </div>
    </section>
  );
}
