"use client";
import { useCallback, useEffect, useState } from "react";

interface FileRow {
  id: string;
  filename: string;
  kind: string;
  size: number;
  status: string;
  classification: string;
  pageCount: number | null;
  retained: boolean;
  createdAt: string;
}

export default function LibraryPage() {
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/files");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setFiles(data.files);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = (files || []).filter((f) => !filter || f.filename.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Library</div>
          <h1 className="page-title">Document library</h1>
          <div className="page-sub">Your retained knowledge base. Upload, search and process files from the Files page.</div>
        </div>
        <input className="inline-input" placeholder="Search filenames…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ minWidth: 220 }} />
      </div>

      <div className="card">
        {!files ? <p className="muted">Loading…</p> : visible.length === 0 ? <p className="muted small">No retained documents.</p> : (
          <table>
            <thead><tr><th>Document</th><th>Kind</th><th>Pages</th><th>Status</th><th>Classification</th><th>Added</th></tr></thead>
            <tbody>
              {visible.map((f) => (
                <tr key={f.id}>
                  <td><a href="/app/files">{f.filename}</a></td>
                  <td><span className="badge">{f.kind}</span></td>
                  <td>{f.pageCount ?? "—"}</td>
                  <td><span className={`badge ${f.status === "parsed" ? "badge-ok" : "badge-warn"}`}>{f.status}</span></td>
                  <td><span className="badge">{f.classification}</span></td>
                  <td className="tiny">{new Date(f.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
