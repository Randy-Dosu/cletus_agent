"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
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
  const { lang } = usePrefs();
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
          <div className="phase">{pageLabel("Library", lang)}</div>
          <h1 className="page-title">{pageLabel("Document library", lang)}</h1>
          <div className="page-sub">{pageLabel("Your retained knowledge base. Upload, search and process files from the Files page.", lang)}</div>
        </div>
        <input className="inline-input" placeholder={pageLabel("Search filenames…", lang)} value={filter} onChange={(e) => setFilter(e.target.value)} style={{ minWidth: 220 }} />
      </div>

      <div className="card">
        {!files ? <p className="muted">{pageLabel("Loading…", lang)}</p> : visible.length === 0 ? <p className="muted small">{pageLabel("No retained documents.", lang)}</p> : (
          <table>
            <thead><tr><th>{pageLabel("Document", lang)}</th><th>{pageLabel("Kind", lang)}</th><th>{pageLabel("Pages", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Classification", lang)}</th><th>{pageLabel("Added", lang)}</th></tr></thead>
            <tbody>
              {visible.map((f) => (
                <tr key={f.id}>
                  <td><a href="/app/files">{f.filename}</a></td>
                  <td><span className="badge">{uiLabel(f.kind, lang)}</span></td>
                  <td>{f.pageCount ?? "—"}</td>
                  <td><span className={`badge ${f.status === "parsed" ? "badge-ok" : "badge-warn"}`}>{uiLabel(f.status, lang)}</span></td>
                  <td><span className="badge">{uiLabel(f.classification, lang)}</span></td>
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
