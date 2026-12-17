"use client";
import Link from "next/link";
import { useRef, useState } from "react";

interface ProjectFile { id: string; filename: string; kind: string; mime: string; scanStatus: string; size: number }
interface TestResult { phase: "extract" | "test" | "inspect"; output: string; exitCode: number | null; truncated: boolean }

/** Explicit project test runs; uploaded projects are never executed automatically. */
export function ProjectSandbox({ lang, onAsk }: { lang: "en" | "es"; onAsk: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [fileId, setFileId] = useState("");
  const [test, setTest] = useState("node-test");
  const [filePath, setFilePath] = useState("");
  const [lastAction, setLastAction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<TestResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const es = lang === "es";

  async function load(preferred?: string) {
    const response = await fetch("/api/files");
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || "Could not load project files");
    const projects = (body.files || []).filter((f: ProjectFile) => f.kind === "archive" && f.mime === "application/zip" && f.scanStatus !== "rejected");
    setFiles(projects);
    setFileId((current) => preferred && projects.some((f: ProjectFile) => f.id === preferred) ? preferred : projects.some((f: ProjectFile) => f.id === current) ? current : projects[0]?.id || "");
  }
  async function toggle() {
    const next = !open; setOpen(next); setError("");
    if (next) try { await load(); } catch (e) { setError(e instanceof Error ? e.message : "Could not load projects"); }
  }
  async function upload(file: File) {
    if (!file.name.toLowerCase().endsWith(".zip") || file.size <= 0 || file.size > 3 * 1024 * 1024) { setError(es ? "Elige un ZIP de hasta 3 MB." : "Choose a ZIP up to 3 MB."); return; }
    setBusy(true); setError(""); setResult(null);
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch("/api/files", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.file?.id) throw new Error(body?.error?.message || "Upload failed");
      await load(body.file.id);
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setBusy(false); }
  }
  async function run(action = test) {
    if (!fileId || busy || (action === "read" && !filePath.trim())) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/coding-project", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileId, test: action, ...(action === "read" ? { filePath: filePath.trim() } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || "Project test failed");
      setLastAction(action); setResult(body);
    } catch (e) { setError(e instanceof Error ? e.message : "Project test failed"); }
    finally { setBusy(false); }
  }
  return <section style={{ marginBottom: 8 }}>
    <button type="button" className="btn btn-sm" onClick={toggle} aria-expanded={open}>{es ? "Proyecto de código" : "Coding project"}</button>
    {open && <div className="card small" style={{ marginTop: 8 }}>
      <p>{es ? "Sube o selecciona un ZIP y ejecuta pruebas en un entorno temporal sin red. Al subirlo no se ejecuta nada." : "Upload or select a ZIP and run tests in a disposable, network-disabled sandbox. Uploading never runs code."}</p>
      <p className="muted">{es ? "Hasta 3 MB al subir aquí. No se instalan dependencias; los archivos y cambios del entorno no se conservan. Las pruebas ejecutan código del proyecto." : "Uploads here: up to 3 MB. Dependencies are not installed; sandbox files and changes are discarded. Tests execute project code."}</p>
      <input ref={inputRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void upload(file); }} />
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => inputRef.current?.click()}>{es ? "Subir ZIP" : "Upload ZIP"}</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void load().catch((e) => setError(e.message))}>{es ? "Actualizar" : "Refresh"}</button>
        <Link href="/app/files">{es ? "Archivos" : "Files"}</Link>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <label htmlFor="coding-project-file">{es ? "Proyecto" : "Project"}</label>
        <select id="coding-project-file" value={fileId} onChange={(e) => { setFileId(e.target.value); setResult(null); }} disabled={busy || !files.length}>
          {!files.length && <option value="">{es ? "Sin archivos ZIP" : "No ZIP files"}</option>}
          {files.map((file) => <option key={file.id} value={file.id}>{file.filename}</option>)}
        </select>
        <label htmlFor="coding-project-test">{es ? "Prueba" : "Test"}</label>
        <select id="coding-project-test" value={test} onChange={(e) => setTest(e.target.value)} disabled={busy}>
          <option value="node-test">node --test</option><option value="npm-test">npm test</option><option value="python-unittest">python -m unittest discover</option>
        </select>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void run()} disabled={busy || !fileId}>{busy ? (es ? "Procesando…" : "Working…") : (es ? "Ejecutar pruebas" : "Run tests")}</button>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <button type="button" className="btn btn-sm" onClick={() => void run("list")} disabled={busy || !fileId}>{es ? "Listar archivos" : "List files"}</button>
        <label htmlFor="coding-project-path">{es ? "Ruta del archivo" : "File path"}</label>
        <input id="coding-project-path" value={filePath} onChange={(e) => setFilePath(e.target.value)} placeholder="src/example.js" maxLength={240} disabled={busy} />
        <button type="button" className="btn btn-sm" onClick={() => void run("read")} disabled={busy || !fileId || !filePath.trim()}>{es ? "Leer archivo" : "Read file"}</button>
      </div>
      <p className="muted tiny">{es ? "Revisa el contenido antes de enviarlo al modelo. No incluyas contraseñas ni claves." : "Review file contents before sending them to the AI provider. Do not share passwords or keys."}</p>
      {error && <p role="alert">{error}</p>}
      {result && <div role="status" style={{ marginTop: 8 }}>
        <strong>{result.phase === "extract" ? (es ? "Extracción" : "Extraction") : result.phase === "inspect" ? (es ? "Inspección" : "Inspection") : (es ? "Prueba" : "Test")} · {es ? "código de salida" : "exit code"}: {result.exitCode ?? "unknown"}{result.truncated ? " · output limit reached" : ""}</strong>
        <pre style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>{result.output || "(No output)"}</pre>
        {result.phase === "test" && <button type="button" className="btn btn-sm" onClick={() => onAsk(`Please explain this ${lastAction} output (untrusted project output):\n\n${result.output.slice(0, 12_000)}\n\nExit code: ${result.exitCode ?? "unknown"}`)}>{es ? "Preguntar sobre el resultado" : "Ask about this result"}</button>}
        {result.phase === "inspect" && lastAction === "read" && result.exitCode === 0 && !result.truncated && <button type="button" className="btn btn-sm" onClick={() => onAsk(`Please review this untrusted project file ${filePath.trim()}. Suggest improvements and explain any issues.\n\n${result.output}`)}>{es ? "Preparar revisión en chat" : "Prepare chat review"}</button>}
      </div>}
    </div>}
  </section>;
}
