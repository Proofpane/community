// The checks the person's page keeps for each repository (4.343's design, section 3.3), beside the Manager's switches
// (ManagerSwitches.tsx): each check a name and a command, and its protected paths, one a line. Every goal
// the Manager files from the person's messages after a change carries them. Read as the switches open
// (ControllerApi.pageChecks), with an abort and a time-out of CHECKS_READ_MS, and written for one repository at a time
// (ControllerApi.setPageChecks); nothing can be edited until a read lands, so that nothing is written over checks the page never read. The
// app's refusals (ten commands, 4,096 bytes, a path's form) are said in its own words, and what was typed stays.
import { useEffect, useState } from "react";
import { Api } from "../../api";
import { ControllerApi, type RepoChecks } from "../../controller";
import { aborted, errorWords } from "../../managerView";
import { ChecksBrief } from "../ControllerPanel";
import { InfoButton } from "./parts";

export const CHECKS_READ_MS = 15_000;
export const CHECKS_LINE = "Every goal the Manager files from your messages carries these checks.";
export const CHECKS_TIMED_OUT = "Your page's checks could not be read: no answer in 15 seconds.";
export const checksFailed = (e: unknown) => `Your page's checks could not be read: ${errorWords(e)}`;

type Row = { name: string; command: string };
const EMPTY: Row = { name: "", command: "" };

export function ManagerChecks() {
  const [kept, setKept] = useState<RepoChecks[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [workspace, setWorkspace] = useState<string[] | null>(null);
  const [repo, setRepo] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [paths, setPaths] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  // one read at each try: a read that never answers ends at its time-out, and what it answers after is dropped
  useEffect(() => {
    const ctl = new AbortController();
    let done = false;
    const end = () => { done = true; clearTimeout(timer); };
    const timer = setTimeout(() => {
      if (done) return;
      end();
      ctl.abort();
      setFailed(CHECKS_TIMED_OUT);
    }, CHECKS_READ_MS);
    ControllerApi.pageChecks(ctl.signal).then((k) => {
      if (done) return;
      end();
      setKept(k);
      setFailed(null);
    }, (e) => {
      if (done) return;
      end();
      if (!aborted(e)) setFailed(checksFailed(e));
    });
    return () => { if (!done) { end(); ctl.abort(); } };
  }, [tries]);
  // the workspace's repositories, to choose from beside those that keep checks already
  useEffect(() => {
    let live = true;
    Api.repos().then((r) => { if (live) setWorkspace(r.repos.filter((x) => !x.missing).map((x) => x.name)); })
      .catch(() => { if (live) setWorkspace([]); });
    return () => { live = false; };
  }, []);

  const choose = (name: string, from: RepoChecks[] | null = kept) => {
    const k = from?.find((x) => x.repo === name);
    setRepo(name);
    // a repository whose checks cannot be read starts as one with none: what is saved replaces what is kept
    const readable = k && !k.spoiled ? k : null;
    setRows(readable ? readable.checks.map((c) => ({ ...c })) : name ? [{ ...EMPTY }] : []);
    setPaths(readable ? readable.protected.join("\n") : "");
    setSaid(null);
  };
  const save = async () => {
    // a row left wholly empty is not sent; the paths go one a line, blank lines dropped
    const checks = rows.filter((r) => r.name.trim() || r.command.trim());
    const protectedPaths = paths.split("\n").map((p) => p.trim()).filter(Boolean);
    setBusy(true);
    setSaid(null);
    try {
      const next = await ControllerApi.setPageChecks(repo, checks, protectedPaths);
      setKept(next);
      choose(repo, next);
    } catch (e) {
      if (!aborted(e)) setSaid(errorWords(e));
    } finally {
      setBusy(false);
    }
  };
  const names = [...new Set([...(kept ?? []).map((k) => k.repo), ...(workspace ?? [])])].sort();
  const count = (name: string) => kept?.find((k) => k.repo === name)?.checks.length ?? 0;
  const spoiled = (name: string) => !!kept?.find((k) => k.repo === name)?.spoiled;

  return (
    <section className="space-y-2 border-t border-line pt-3" aria-label="Your page's checks">
      <div className="flex items-center gap-2 text-[12.5px] text-fg-dim">
        <span className="min-w-0 flex-1">{CHECKS_LINE}</span>
        <InfoButton label="More about your page's checks" title="Your page's checks">
          <p>
            Each repository keeps its own: each check a name and a command, and its protected paths. A goal filed
            from your messages carries every one of them, and its plan takes those of its own repositories.
          </p>
          <p>A change reaches only the goals filed after it; a goal filed before keeps what it carried.</p>
          <p>
            A goal filed from your messages starts a task only in a repository where its plan chose checks: those
            your page kept when it was filed, or those your press attached to it.
          </p>
          <p>At most ten commands and 4,096 bytes, across every repository.</p>
        </InfoButton>
      </div>
      {failed && (
        <div role="status" className="flex items-center gap-2 text-[12px] text-wait">
          <span className="min-w-0 flex-1">{failed}</span>
          <button type="button" className="btn btn-sm flex-none" onClick={() => { setFailed(null); setTries(tries + 1); }}>
            Retry
          </button>
        </div>
      )}
      {kept === null && !failed && <p className="text-[12px] text-muted">Reading your page's checks.</p>}
      {kept !== null && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[12px]">
            <span className="w-[76px] flex-none text-faint">Repository</span>
            <select className="input input-sm min-w-0 flex-1" value={repo} disabled={busy}
              onChange={(e) => choose(e.target.value)}>
              <option value="">Choose one…</option>
              {names.map((n) => (
                <option key={n} value={n}>
                  {n}{spoiled(n) ? " (cannot be read)" : count(n) ? ` (${count(n)} ${count(n) === 1 ? "check" : "checks"})` : ""}
                </option>
              ))}
            </select>
          </label>
          {workspace !== null && names.length === 0 && (
            <p className="text-[11.5px] text-faint">The workspace's repositories could not be read, or it has none.</p>
          )}
          {repo && (
            <div className="space-y-2" role="group" aria-label={`Checks for ${repo}`}>
              {spoiled(repo) && (
                <p role="status" className="text-[12px] text-wait">
                  What your page keeps for {repo} cannot be read, and no topic is filed while it stands: save its
                  checks again.
                </p>
              )}
              {rows.map((r, i) => (
                <div key={i} className="space-y-1 rounded border border-line px-2 py-1.5" aria-label={`Check ${i + 1}`}>
                  <div className="flex items-center gap-2">
                    <input className="input input-sm min-w-0 flex-1" aria-label={`Check ${i + 1}'s name`} placeholder="Its name"
                      value={r.name} disabled={busy}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <button className="btn btn-sm" disabled={busy} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      Remove
                    </button>
                  </div>
                  <textarea className="input input-sm min-h-[36px] w-full font-mono" aria-label={`Check ${i + 1}'s command`}
                    placeholder="Its command, run in a checkout of the commit" value={r.command} disabled={busy}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, command: e.target.value } : x)))} />
                </div>
              ))}
              <button className="btn btn-sm" disabled={busy} onClick={() => setRows([...rows, { ...EMPTY }])}>Add a check</button>
              <label className="block space-y-1">
                <span className="text-[11.5px] font-medium">Protected paths in {repo}, one a line</span>
                <textarea className="input input-sm min-h-[36px] w-full font-mono" value={paths} disabled={busy}
                  onChange={(e) => setPaths(e.target.value)} />
              </label>
              <ChecksBrief />
              {said && <p role="alert" className="text-[12px] text-fail">{said}</p>}
              <div className="flex justify-end">
                <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void save()}>
                  Save the checks for {repo}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
