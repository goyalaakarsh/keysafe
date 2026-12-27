import React, { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  FileDown,
  KeyRound,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wand2,
  X,
} from "lucide-react";
import type { EnvFileReport, ScanReport } from "./types";

type Tab = "matrix" | "alerts" | "cross" | "propagate";

export default function App() {
  const [root, setRoot] = useState("E:\\Projects");
  const [tab, setTab] = useState<Tab>("matrix");
  const [report, setReport] = useState<ScanReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [filter, setFilter] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [revealValues, setRevealValues] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState("");
  const [modalTitle, setModalTitle] = useState<string | null>(null);
  const [modalContent, setModalContent] = useState("");

  // Propagate state
  const [propKey, setPropKey] = useState("");
  const [propValue, setPropValue] = useState("");
  const [propTargets, setPropTargets] = useState<Record<string, boolean>>({});

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  };

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const r = await invoke<ScanReport>("scan_root", { root });
      setReport(r);
      if (r.files.length > 0 && !selectedPath) {
        setSelectedPath(r.files[0].path);
      }
    } catch (err) {
      notify(`Scan failed: ${String(err)}`);
    } finally {
      setScanning(false);
    }
  }, [root, selectedPath]);

  useEffect(() => {
    scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredFiles = useMemo(() => {
    if (!report) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return report.files;
    return report.files.filter(
      (f) =>
        f.repo_name.toLowerCase().includes(q) ||
        f.file_name.toLowerCase().includes(q) ||
        f.entries.some((e) => e.key.toLowerCase().includes(q))
    );
  }, [report, filter]);

  const selectedFile: EnvFileReport | null = useMemo(
    () => report?.files.find((f) => f.path === selectedPath) ?? null,
    [report, selectedPath]
  );

  const handlePropagate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = Object.entries(propTargets)
      .filter(([, checked]) => checked)
      .map(([p]) => p);
    if (!propKey.trim() || targets.length === 0) {
      notify("Enter a key and select at least one target file.");
      return;
    }
    try {
      const res = await invoke<string[]>("propagate_key", {
        targetPaths: targets,
        key: propKey,
        value: propValue,
      });
      notify(`Updated ${res.length} file(s) safely.`);
      setPropValue("");
      await scan();
    } catch (err) {
      notify(`Write failed: ${String(err)}`);
    }
  };

  const handleAddMissing = async (file: EnvFileReport) => {
    if (file.missing_from_example.length === 0) return;
    try {
      for (const k of file.missing_from_example) {
        await invoke("propagate_key", {
          targetPaths: [file.path],
          key: k,
          value: "",
        });
      }
      notify(
        `Added ${file.missing_from_example.length} missing key(s) to ${file.file_name}`
      );
      await scan();
    } catch (err) {
      notify(`Error: ${String(err)}`);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600/20 text-emerald-400">
            <ShieldCheck size={18} />
          </div>
          <div>
            <h1 className="text-sm font-semibold">Env Sentinel</h1>
            <p className="text-[11px] text-zinc-400">
              {report
                ? `${report.total_repos} repos · ${report.total_files} env files`
                : "Scanning workspace…"}
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
          {(
            [
              ["matrix", "Drift Matrix"],
              ["alerts", `Secrets (${report?.total_alerts ?? 0})`],
              ["cross", "Cross-Repo Keys"],
              ["propagate", "Propagate Key"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === id
                  ? "bg-emerald-600 text-white"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 text-xs">
          <input
            value={root}
            onChange={(e) => setRoot(e.target.value)}
            className="w-44 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
            title="Workspace root folder"
          />
          <button
            onClick={async () => {
              try {
                const md = await invoke<string>("export_audit", { root });
                setModalTitle("Safe Audit Report (Markdown — zero secrets)");
                setModalContent(md);
              } catch (err) {
                notify(`Export failed: ${String(err)}`);
              }
            }}
            className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-300 hover:bg-zinc-800"
            title="Export safe Markdown audit report"
          >
            <FileDown size={13} /> Audit
          </button>
          <button
            onClick={scan}
            disabled={scanning}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <RefreshCw size={13} className={scanning ? "animate-spin" : ""} />
            Scan
          </button>
        </div>
      </header>

      {/* KPI Strip */}
      <div className="grid grid-cols-4 gap-2.5 border-b border-zinc-800/80 px-4 py-2.5 text-xs">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
          <div className="text-[10px] text-zinc-400">Env Files Found</div>
          <div className="text-lg font-semibold">{report?.total_files ?? 0}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
          <div className="text-[10px] text-zinc-400">Drift Issues vs .example</div>
          <div
            className={`text-lg font-semibold ${
              (report?.total_drift_issues ?? 0) > 0
                ? "text-amber-300"
                : "text-emerald-400"
            }`}
          >
            {report?.total_drift_issues ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
          <div className="text-[10px] text-zinc-400">Detected Secrets</div>
          <div
            className={`text-lg font-semibold ${
              (report?.total_alerts ?? 0) > 0
                ? "text-rose-400"
                : "text-emerald-400"
            }`}
          >
            {report?.total_alerts ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
          <div className="text-[10px] text-zinc-400">Unignored in Git</div>
          <div
            className={`text-lg font-semibold ${
              (report?.unignored_files ?? 0) > 0
                ? "text-rose-400"
                : "text-emerald-400"
            }`}
          >
            {report?.unignored_files ?? 0}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {tab === "matrix" && (
          <div className="flex h-full w-full gap-3 p-3">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter repos, filenames, or env key names…"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-emerald-500"
                />
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-zinc-900 text-[11px] text-zinc-400">
                    <tr>
                      <th className="px-3 py-2">Repo / File</th>
                      <th className="px-2 py-2">Keys</th>
                      <th className="px-2 py-2">Missing</th>
                      <th className="px-2 py-2">Extra</th>
                      <th className="px-2 py-2">Hygiene</th>
                      <th className="px-2 py-2">Secrets</th>
                      <th className="px-2 py-2">Git Safety</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {filteredFiles.map((f) => {
                      const active = f.path === selectedPath;
                      return (
                        <tr
                          key={f.path}
                          onClick={() => setSelectedPath(f.path)}
                          className={`cursor-pointer transition ${
                            active
                              ? "bg-emerald-600/15"
                              : "hover:bg-zinc-800/50"
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-zinc-100">
                              {f.repo_name}{" "}
                              <span className="text-zinc-400">/ {f.file_name}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-zinc-300">
                            {f.entries.length}
                          </td>
                          <td className="px-2 py-2.5">
                            {f.missing_from_example.length > 0 ? (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                {f.missing_from_example.length} missing
                              </span>
                            ) : (
                              <span className="text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            {f.extra_not_in_example.length > 0 ? (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                +{f.extra_not_in_example.length}
                              </span>
                            ) : (
                              <span className="text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            {f.hygiene_issues.length > 0 ? (
                              <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                                {f.hygiene_issues.length}
                              </span>
                            ) : (
                              <span className="text-zinc-600">0</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            {f.secret_count > 0 ? (
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                {f.secret_count}
                              </span>
                            ) : (
                              <span className="text-zinc-600">0</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            {f.is_example ? (
                              <span className="text-[10px] text-zinc-400">
                                template
                              </span>
                            ) : !f.is_git_repo ? (
                              <span className="text-[10px] text-zinc-500">
                                no git
                              </span>
                            ) : f.is_gitignored ? (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                ignored
                              </span>
                            ) : (
                              <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                LEAK RISK
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* File Inspector */}
            <aside className="flex w-96 shrink-0 flex-col overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
              {!selectedFile ? (
                <div className="flex h-full flex-col items-center justify-center text-sm text-zinc-500">
                  <FileCode2 size={28} className="mb-2 opacity-40" />
                  Select any `.env` file to inspect keys safely.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold">
                        {selectedFile.repo_name} / {selectedFile.file_name}
                      </h2>
                      <p className="truncate text-[11px] text-zinc-500">
                        {selectedFile.path}
                      </p>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          const tpl = await invoke<string>("make_example_template", {
                            sourcePath: selectedFile.path,
                          });
                          setModalTitle(`Safe .env.example from ${selectedFile.file_name}`);
                          setModalContent(tpl);
                        } catch (err) {
                          notify(`Error: ${String(err)}`);
                        }
                      }}
                      className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[10px] text-zinc-200 hover:bg-zinc-700"
                      title="Generate .env.example with all values stripped"
                    >
                      .example
                    </button>
                    <button
                      onClick={() => setRevealValues(!revealValues)}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
                      title={revealValues ? "Mask values" : "Reveal raw values"}
                    >
                      {revealValues ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>

                  {selectedFile.missing_from_example.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs">
                      <div className="mb-1 flex items-center justify-between font-medium text-amber-300">
                        <span>
                          Missing vs .env.example (
                          {selectedFile.missing_from_example.length})
                        </span>
                        <button
                          onClick={() => handleAddMissing(selectedFile)}
                          className="rounded bg-amber-600 px-2 py-0.5 text-[10px] text-white hover:bg-amber-500"
                        >
                          Add stubs
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {selectedFile.missing_from_example.map((k) => (
                          <span
                            key={k}
                            className="rounded bg-zinc-950/70 px-1.5 py-0.5 font-mono text-[10px] text-amber-200"
                          >
                            {k}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedFile.hygiene_issues.length > 0 && (
                    <div className="rounded-lg border border-purple-500/30 bg-purple-500/10 p-2.5 text-xs">
                      <div className="mb-1 flex items-center justify-between font-medium text-purple-300">
                        <span>
                          Hygiene issues ({selectedFile.hygiene_issues.length})
                        </span>
                        <button
                          onClick={async () => {
                            try {
                              const msg = await invoke<string>("fix_file_hygiene", {
                                path: selectedFile.path,
                              });
                              notify(msg);
                              await scan();
                            } catch (err) {
                              notify(`Fix failed: ${String(err)}`);
                            }
                          }}
                          className="flex items-center gap-1 rounded bg-purple-600 px-2 py-0.5 text-[10px] text-white hover:bg-purple-500"
                        >
                          <Wand2 size={10} /> Auto-Fix
                        </button>
                      </div>
                      <div className="flex flex-col gap-0.5 text-[10px] text-purple-200">
                        {selectedFile.hygiene_issues.slice(0, 6).map((h, i) => (
                          <div key={i}>
                            L{h.line_no} [{h.kind}]: {h.detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    {selectedFile.entries.map((e) => {
                      const isEditing = editingKey === e.key;
                      return (
                        <div
                          key={`${e.line_no}:${e.key}`}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono font-semibold text-zinc-200">
                              {e.key}
                            </span>
                            <div className="flex items-center gap-1">
                              {e.secret_kind && (
                                <span className="shrink-0 rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-rose-300">
                                  {e.secret_kind}
                                </span>
                              )}
                              <button
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingKey(null);
                                  } else {
                                    setEditingKey(e.key);
                                    setEditingVal(e.value);
                                  }
                                }}
                                className="text-zinc-500 hover:text-emerald-400"
                                title="Edit value inline"
                              >
                                <Edit3 size={11} />
                              </button>
                            </div>
                          </div>
                          {isEditing ? (
                            <div className="mt-1.5 flex gap-1">
                              <input
                                value={editingVal}
                                onChange={(ev) => setEditingVal(ev.target.value)}
                                className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px]"
                              />
                              <button
                                onClick={async () => {
                                  await invoke("propagate_key", {
                                    targetPaths: [selectedFile.path],
                                    key: e.key,
                                    value: editingVal,
                                  });
                                  setEditingKey(null);
                                  notify(`Saved ${e.key} (.bak created)`);
                                  await scan();
                                }}
                                className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] text-white"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <div className="mt-0.5 truncate font-mono text-zinc-400">
                              {revealValues ? e.value || "(empty)" : e.masked}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}

        {tab === "alerts" && (
          <div className="mx-auto w-full max-w-4xl overflow-y-auto p-6">
            <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
              <ShieldAlert size={18} className="text-rose-400" /> Secret & Leak Alerts
            </h2>
            <p className="mb-4 text-xs text-zinc-400">
              All values stay masked by default. Checks known token signatures + high-entropy secrets + `.gitignore` status.
            </p>
            {(report?.alerts ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-10 text-center text-sm text-emerald-400">
                No secrets or leak risks detected across scanned files.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {report!.alerts.map((a, i) => (
                  <div
                    key={i}
                    className={`rounded-xl border p-3.5 text-xs ${
                      a.unignored_leak_risk
                        ? "border-rose-500/50 bg-rose-950/25"
                        : "border-zinc-800 bg-zinc-900/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          size={14}
                          className={
                            a.unignored_leak_risk
                              ? "text-rose-400"
                              : "text-amber-300"
                          }
                        />
                        <span className="font-mono font-semibold text-zinc-100">
                          {a.key}
                        </span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-rose-300">
                          {a.secret_kind}
                        </span>
                        {a.unignored_leak_risk && (
                          <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            NOT GITIGNORED
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-zinc-400">{a.masked}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {a.repo_name}/{a.file_name} (line {a.line_no})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "cross" && (
          <div className="mx-auto w-full max-w-5xl overflow-y-auto p-6">
            <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
              <KeyRound size={18} className="text-sky-400" /> Cross-Repo Keys
            </h2>
            <p className="mb-4 text-xs text-zinc-400">
              Identifies keys shared across repos/environments and flags value drift without exposing raw values.
            </p>
            <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/40">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-900 text-[11px] text-zinc-400">
                  <tr>
                    <th className="px-3 py-2">Key</th>
                    <th className="px-3 py-2">Files</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {(report?.cross_repo_keys ?? []).map((k) => (
                    <tr key={k.key} className="hover:bg-zinc-800/40">
                      <td className="px-3 py-2 font-mono font-semibold text-zinc-100">
                        {k.key}
                      </td>
                      <td className="px-3 py-2 text-zinc-400">
                        {k.files.join(", ")}
                      </td>
                      <td className="px-3 py-2">
                        {k.has_value_drift ? (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            {k.distinct_values} distinct values
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            in sync
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => {
                            setPropKey(k.key);
                            const sel: Record<string, boolean> = {};
                            (report?.files ?? []).forEach((f) => {
                              if (!f.is_example) {
                                sel[f.path] = f.entries.some((e) => e.key === k.key);
                              }
                            });
                            setPropTargets(sel);
                            setTab("propagate");
                          }}
                          className="rounded bg-zinc-800 px-2 py-1 text-[11px] hover:bg-zinc-700"
                        >
                          Rotate / Sync
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "propagate" && (
          <form
            onSubmit={handlePropagate}
            className="mx-auto flex w-full max-w-2xl flex-col gap-4 overflow-y-auto p-6"
          >
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <Send size={18} className="text-emerald-400" /> Safe Propagate / Rotate Key
              </h2>
              <p className="text-xs text-zinc-400">
                Preserves comments, ordering, and blank lines in every target `.env` file.
              </p>
            </div>
            <input
              required
              value={propKey}
              onChange={(e) => setPropKey(e.target.value)}
              placeholder="KEY_NAME"
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
            />
            <input
              type="password"
              value={propValue}
              onChange={(e) => setPropValue(e.target.value)}
              placeholder="New value (masked input)"
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
            />
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
              <div className="mb-2 text-xs font-semibold text-zinc-300">
                Target Files
              </div>
              <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                {(report?.files ?? []).map((f) => (
                  <label
                    key={f.path}
                    className="flex cursor-pointer items-center gap-2 rounded bg-zinc-950 px-2.5 py-1.5 text-xs hover:bg-zinc-800/70"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(propTargets[f.path])}
                      onChange={(e) =>
                        setPropTargets((prev) => ({
                          ...prev,
                          [f.path]: e.target.checked,
                        }))
                      }
                    />
                    <span className="font-medium">{f.repo_name}</span>
                    <span className="text-zinc-400">/ {f.file_name}</span>
                  </label>
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white hover:bg-emerald-500"
            >
              Write Key to Selected Files
            </button>
          </form>
        )}
      </main>

      {modalTitle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{modalTitle}</h2>
              <button onClick={() => setModalTitle(null)}>
                <X size={16} />
              </button>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs text-zinc-300">
              {modalContent}
            </pre>
            <div className="mt-3 flex justify-end gap-2">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(modalContent);
                  notify("Copied to clipboard");
                }}
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                <Copy size={13} /> Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs text-zinc-100 shadow-lg">
          {toast}
        </div>
      )}

      <footer className="flex shrink-0 items-center justify-end border-t border-zinc-800/80 px-4 py-1 text-[10.5px] text-zinc-500">
        <span>
          Keysafe v0.1.0 · Built by{" "}
          <a
            href="https://aakarshgoyal.in"
            onClick={(e) => {
              e.preventDefault();
              invoke("open_url", { url: "https://aakarshgoyal.in" }).catch(() => {});
            }}
            className="cursor-pointer text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white"
          >
            Aakarsh Goyal
          </a>
        </span>
      </footer>
    </div>
  );
}
