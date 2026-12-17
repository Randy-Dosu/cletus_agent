"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Flame, GraduationCap, MessageCircle, Sparkles, Target } from "lucide-react";
import { ChatAnswer } from "@/components/ChatAnswer";
import { ApprovalCard, type PendingApprovalView } from "@/components/ApprovalCard";
import "./prep.css";

type Mode = "lesson" | "quiz" | "ask" | "teach";
type Summary = { files: { id: string; filename: string }[]; own: { id: string; title: string; shared: boolean }[]; shared: { id: string; title: string }[]; streak: number; completed: number; average: number | null };
type Quiz = { id: string; title: string; shared: boolean; questions: { question: string; options: string[] }[] };
type Review = { correct: number; total: number; review: { correct: boolean; answer: number; explanation: string }[] };
type RequestData = { action: "generate"; fileId: string; mode: Mode; text: string; approvalId?: string };
const modes: { id: Mode; title: string; desc: string; icon: typeof BookOpen }[] = [
  { id: "lesson", icon: BookOpen, title: "Build a lesson", desc: "Turn your material into a guided lesson." },
  { id: "quiz", icon: Sparkles, title: "Practice quiz", desc: "Test your understanding with questions." },
  { id: "teach", icon: GraduationCap, title: "Teach Cletus", desc: "Explain a topic and get feedback." },
  { id: "ask", icon: MessageCircle, title: "Ask your material", desc: "Ask a question grounded in your slides." },
];
export default function PrepPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [fileId, setFileId] = useState(""); const [mode, setMode] = useState<Mode>("lesson"); const [text, setText] = useState("");
  const [answer, setAnswer] = useState(""); const [quiz, setQuiz] = useState<Quiz | null>(null); const [answers, setAnswers] = useState<number[]>([]); const [review, setReview] = useState<Review | null>(null);
  const [leaderboard, setLeaderboard] = useState<{ label: string; correct: number; total: number }[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [approval, setApproval] = useState<PendingApprovalView | null>(null); const [pending, setPending] = useState<RequestData | null>(null);
  const [shareTarget, setShareTarget] = useState<{ id: string; title: string } | null>(null);
  const load = useCallback(async () => {
    const res = await fetch("/api/prep"); const json = await res.json();
    if (!res.ok) { setError(json.error?.message || "Could not load your study dashboard."); return; }
    setData(json); setFileId((current) => json.files.some((f: { id: string }) => f.id === current) ? current : (json.files[0]?.id || ""));
  }, []);
  useEffect(() => { void load().catch(() => setError("Could not load your study dashboard.")); }, [load]);
  async function request(payload: object) {
    const res = await fetch("/api/prep", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const json = await res.json(); if (!res.ok) throw new Error(json.error?.message || "Request failed."); return json;
  }
  function showQuiz(q: Quiz, leaders: typeof leaderboard = []) { setQuiz(q); setReview(null); setAnswers(Array(q.questions.length).fill(-1)); setLeaderboard(leaders); setAnswer(""); }
  async function generate(payload: RequestData) {
    setBusy(true); setError("");
    try {
      const out = await request(payload);
      if (out.status === "approval_required") { setApproval(out.approval); setPending(payload); }
      else { setApproval(null); setPending(null); if (out.status === "quiz") showQuiz(out.quiz); else { setQuiz(null); setAnswer(out.answer); } await load(); }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not start this activity."); }
    finally { setBusy(false); }
  }
  async function approve() {
    if (!approval || !pending) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/approvals/${approval.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve" }) });
      const result = await res.json(); if (!res.ok) throw new Error(result.error?.message || "Approval failed.");
      await generate({ ...pending, approvalId: approval.id });
    } catch (e) { setError(e instanceof Error ? e.message : "Approval failed."); setBusy(false); }
  }
  async function decline() {
    if (!approval) return; setBusy(true);
    try { const res = await fetch(`/api/approvals/${approval.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reject" }) }); if (!res.ok) throw new Error("Could not decline approval."); setApproval(null); setPending(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed."); } finally { setBusy(false); }
  }
  async function openQuiz(id: string) {
    setBusy(true); setError("");
    try { const res = await fetch(`/api/prep?quiz=${encodeURIComponent(id)}`); const json = await res.json(); if (!res.ok) throw new Error(json.error?.message || "Could not load quiz."); showQuiz(json.quiz, json.leaderboard); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load quiz."); } finally { setBusy(false); }
  }
  async function submit() {
    if (!quiz) return; setBusy(true); setError("");
    try { const out = await request({ action: "submit", quizId: quiz.id, answers }); setReview(out); await load(); if (quiz.shared) { const res = await fetch(`/api/prep?quiz=${encodeURIComponent(quiz.id)}`); if (res.ok) setLeaderboard((await res.json()).leaderboard); } }
    catch (e) { setError(e instanceof Error ? e.message : "Could not submit quiz."); } finally { setBusy(false); }
  }
  async function setSharing(id: string, shared: boolean) {
    setBusy(true); setError("");
    try { await request({ action: "share", quizId: id, shared }); setShareTarget(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update sharing."); } finally { setBusy(false); }
  }
  return <div className="prep-page">
    <header className="prep-header"><span className="prep-eyebrow">LEARN WITH PURPOSE</span><h1>Cletus Prep</h1><p>by Rancle Technologies · Your space to learn, practise, and grow.</p></header>
    {error && <div className="banner banner-danger" role="alert">{error}</div>}
    <section className="prep-stats" aria-label="Study dashboard">
      <div><Flame aria-hidden="true" /><strong>{data?.streak ?? "—"}</strong><span>day streak <small>(UTC)</small></span></div>
      <div><GraduationCap aria-hidden="true" /><strong>{data?.completed ?? "—"}</strong><span>quizzes completed</span></div>
      <div><Target aria-hidden="true" /><strong>{data?.average == null ? "—" : `${data.average}%`}</strong><span>average score</span></div>
    </section>
    <div className="prep-grid"><main>
      <section className="card prep-section"><div className="prep-section-heading"><div><span className="prep-eyebrow">YOUR STUDY SPACE</span><h2>What are you learning?</h2></div><Link href="/app/files" className="btn">Upload &amp; process files</Link></div>
        <p className="muted">Upload and process a PDF, PowerPoint, document, or text in Files, then choose it here. Your original file is not shared with other learners.</p>
        <label htmlFor="prep-file">Study material</label><select id="prep-file" value={fileId} onChange={(e) => setFileId(e.target.value)} disabled={busy || !!approval}><option value="">Select a processed file</option>{data?.files.map((f) => <option key={f.id} value={f.id}>{f.filename}</option>)}</select>
        <div className="prep-modes">{modes.map((m) => <button key={m.id} type="button" className={`prep-mode ${mode === m.id ? "selected" : ""}`} onClick={() => setMode(m.id)} aria-pressed={mode === m.id} disabled={busy || !!approval}><span className="prep-mode-icon"><m.icon size={19} aria-hidden="true" /></span><span className="prep-mode-copy"><strong>{m.title}</strong><span>{m.desc}</span></span><ArrowUpRight className="prep-mode-arrow" size={16} aria-hidden="true" /></button>)}</div>
        {(mode === "ask" || mode === "teach") && <div className="field"><label htmlFor="prep-text">{mode === "ask" ? "Your question" : "Explain what you learned"}</label><textarea id="prep-text" maxLength={4000} rows={4} value={text} onChange={(e) => setText(e.target.value)} disabled={busy || !!approval} /></div>}
        <p className="tiny muted">Study activities use up to the first 18,000 characters of your processed file. Content may be sent to your configured AI provider after any required approval. Check generated material against your sources.</p>
        <button type="button" className="btn btn-primary" disabled={busy || !!approval || !fileId || ((mode === "ask" || mode === "teach") && !text.trim())} onClick={() => generate({ action: "generate", fileId, mode, text })}>{busy ? "Working…" : modes.find((m) => m.id === mode)?.title}</button>
        {approval && <ApprovalCard approval={approval} busy={busy} onSend={approve} onDecline={decline} />}
      </section>
      {answer && <section className="card prep-section"><h2>Your study notes</h2><ChatAnswer content={answer} /></section>}
      {quiz && <section className="card prep-section"><span className="prep-eyebrow">PRACTICE</span><h2>{quiz.title}</h2>{review && <p className="prep-score" role="status">You scored {review.correct} / {review.total}</p>}
        {quiz.questions.map((q, index) => <fieldset className="prep-question" key={index}><legend>{index + 1}. {q.question}</legend>{q.options.map((option, i) => <label key={i} className="prep-option"><input type="radio" name={`question-${index}`} checked={answers[index] === i} disabled={!!review || busy} onChange={() => setAnswers((prev) => prev.map((v, j) => j === index ? i : v))} /> {option}</label>)}{review && <div className="prep-feedback"><strong>{review.review[index].correct ? "Correct" : `Correct answer: ${q.options[review.review[index].answer]}`}</strong><p>{review.review[index].explanation}</p></div>}</fieldset>)}
        {!review ? <button type="button" className="btn btn-primary" disabled={busy || answers.some((a) => a < 0)} onClick={submit}>Submit answers</button> : <button type="button" className="btn" onClick={() => showQuiz(quiz, leaderboard)}>Try again</button>}
        {quiz.shared && <div className="prep-leaders"><h3>Shared quiz leaderboard</h3><p className="muted tiny">Pseudonymous best scores; retries are allowed. Not a proctored exam.</p>{leaderboard.length ? <ol>{leaderboard.map((entry, i) => <li key={i}>{entry.label} — {entry.correct}/{entry.total}</li>)}</ol> : <p>No attempts yet.</p>}</div>}
      </section>}
    </main><aside>
      <section className="card prep-section"><span className="prep-eyebrow">YOUR COLLECTION</span><h2>My quizzes</h2>{data?.own.length ? data.own.map((q) => <div className="prep-list-row" key={q.id}><button className="btn-link" onClick={() => openQuiz(q.id)} disabled={busy}>{q.title}</button><button className="btn btn-sm" disabled={busy} onClick={() => q.shared ? setSharing(q.id, false) : setShareTarget(q)}>{q.shared ? "Unshare" : "Share"}</button></div>) : <p className="muted">Your generated quizzes will appear here.</p>}
      {shareTarget && <div className="prep-share" role="alert"><strong>Share “{shareTarget.title}”?</strong><p>All signed-in Cletus users can see its questions, options, answers after submitting, and explanations. They may contain information from your file. Review the quiz first; the original file is not shared.</p><div className="row"><button className="btn btn-primary" disabled={busy} onClick={() => setSharing(shareTarget.id, true)}>Publish quiz</button><button className="btn" onClick={() => setShareTarget(null)}>Cancel</button></div></div>}</section>
      <section className="card prep-section"><span className="prep-eyebrow">LEARN TOGETHER</span><h2>Shared quizzes</h2>{data?.shared.length ? data.shared.map((q) => <div className="prep-list-row" key={q.id}><button className="btn-link" disabled={busy} onClick={() => openQuiz(q.id)}>{q.title}</button></div>) : <p className="muted">No shared quizzes yet.</p>}</section>
    </aside></div>
  </div>;
}
