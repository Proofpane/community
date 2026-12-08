// The Manager's switches, behind its name in the title bar (the design's question 9): turning it on and off, Stop
// and End all, with risk point 7's text over On as its panel opens it; its settings (the account it runs on, with
// risk point 6's cut at a change of it, how many sessions at once, the models and efforts its tasks may take, its own
// chat's, and waiting for the go); and a linked session as the Manager. The same controls as its panel in the control
// view draws (ControllerPanel.tsx), on the page's one read of its view (managerView.ts). Its goals, sub-goals,
// decisions and log stay in the control view. Beside them, the checks the page keeps for each repository, which every
// goal the Manager files from the person's messages carries (ManagerChecks.tsx, its own read).
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { actOnManager, useManager, type Run } from "../../managerView";
import { useStore } from "../../store";
import { Controls, LinkedManager, Settings } from "../ControllerPanel";
import { Modal } from "../Modal";
import { ManagerChecks } from "./ManagerChecks";

export function ManagerSwitches({ onClose, onOpenSession, onLink, onControl }: {
  onClose: () => void;
  /** Open the Manager's own chat, a session of the workspace's */
  onOpenSession?: (id: string) => void;
  /** Open Linked sessions on linking a session */
  onLink?: () => void;
  /** to the control view, where its goals, sub-goals and log are */
  onControl?: () => void;
}) {
  const view = useManager((s) => s.view);
  const error = useManager((s) => s.error);
  const caps = useStore((s) => s.caps);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const run: Run = async (fn) => {
    setBusy(true);
    try { return await actOnManager(fn, setSaid); } finally { setBusy(false); }
  };
  const c = view?.controller ?? null;
  return (
    <Modal title="The Manager" onClose={onClose} width={560}>
      <div className="space-y-3">
        {error && <p role="alert" className="text-[12px] text-fail">{error}</p>}
        {said && <p role="alert" className="text-[12px] text-fail">{said}</p>}
        {c && (
          <Controls c={c} busy={busy} run={run}
            onOpenSession={onOpenSession ? (id) => { onClose(); onOpenSession(id); } : undefined} />
        )}
        {c && <Settings c={c} caps={caps} busy={busy} run={run} />}
        {c && <ManagerChecks />}
        {view && (
          <LinkedManager holder={view.holder} busy={busy} run={run}
            onLink={onLink ? () => { onClose(); onLink(); } : undefined} />
        )}
        {onControl && (
          <button type="button" onClick={() => { onClose(); onControl(); }}
            className="flex w-full items-center gap-1 border-t border-line pt-2.5 text-left text-[12px] text-muted hover:text-fg">
            Its goals, sub-goals and log, with every session and its agents <ChevronRight size={12} aria-hidden />
          </button>
        )}
      </div>
    </Modal>
  );
}
