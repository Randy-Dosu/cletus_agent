import Link from "next/link";

export default function AppPlaceholder() {
  return (
    <main className="container" style={{ paddingTop: 32 }}>
      <div className="card">
        <div className="phase">Workspace</div>
        <h1>Cletus workspace</h1>
        <p className="muted">The authenticated workspace lands in Phase 2–3.</p>
        <Link href="/" className="btn">Home</Link>
      </div>
    </main>
  );
}
