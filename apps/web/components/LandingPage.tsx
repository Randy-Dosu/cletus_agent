"use client";
import Link from "next/link";
import { ArrowDown, ArrowRight, BookOpen, Check, FileText, GraduationCap, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { BrandMark } from "@/components/BrandMark";

function Landing() {
  const { lang } = usePrefs();
  const es = lang === "es";
  const features = es ? [
    { icon: BookOpen, number: "01", title: "Aprende a tu manera", text: "Convierte tus apuntes y diapositivas en lecciones claras y fáciles de repasar." },
    { icon: Sparkles, number: "02", title: "Ponlo a prueba", text: "Practica con cuestionarios y recibe explicaciones para reforzar lo que sabes." },
    { icon: MessageCircle, number: "03", title: "Pregunta sin parar", text: "Explora tus dudas, explica lo aprendido y descubre una nueva perspectiva." },
  ] : [
    { icon: BookOpen, number: "01", title: "Make it make sense", text: "Turn your notes and slides into clear, approachable lessons worth coming back to." },
    { icon: Sparkles, number: "02", title: "Put it into practice", text: "Test what you know with quizzes and explanations that help the ideas stick." },
    { icon: MessageCircle, number: "03", title: "Stay curious", text: "Ask questions, explain what you have learned, and explore a fresh perspective." },
  ];
  return <main className="landing">
    <div className="landing-wrap">
      <header className="landing-nav">
        <Link href="/" className="landing-brand" aria-label="Cletus home"><BrandMark /><span>Cletus<small>BY RANCLE TECHNOLOGIES</small></span></Link>
        <nav className="landing-links" aria-label={es ? "Sitio" : "Site"}>
          <a href="#how-it-works">{es ? "Cómo funciona" : "How it works"}</a><Link href="/security">{es ? "Seguridad" : "Security"}</Link><Link href="/login" className="landing-signin">{es ? "Iniciar sesión" : "Sign in"} <ArrowRight size={15} aria-hidden="true" /></Link>
        </nav>
      </header>
      <section className="landing-hero">
        <div className="landing-copy">
          <div className="landing-kicker"><span className="landing-kicker-dot" /> {es ? "TU ESPACIO PARA APRENDER" : "YOUR SPACE TO LEARN"}</div>
          <h1>{es ? <>Las buenas ideas <em>empiezan aquí.</em></> : <>Good things happen when you <em>get curious.</em></>}</h1>
          <p>{es ? "Aprende, investiga y da sentido a nuevas ideas con un compañero creado para tu curiosidad." : "Learn something new, make sense of the complex, and take your curiosity a little further."}</p>
          <div className="landing-actions"><Link href="/register" className="landing-cta">{es ? "Empieza a aprender" : "Start learning"} <ArrowRight size={18} aria-hidden="true" /></Link><Link href="/login" className="landing-secondary">{es ? "Ya tengo una cuenta" : "I already have an account"}</Link></div>
          <div className="landing-trust"><ShieldCheck size={17} aria-hidden="true" /> {es ? "Tus materiales, bajo tu control." : "Your study materials, under your control."}</div>
        </div>
        <div className="landing-visual" aria-label={es ? "Ejemplo ilustrativo del espacio de estudio" : "Illustration of a study workspace"}>
          <div className="visual-orbit visual-orbit-one" /><div className="visual-orbit visual-orbit-two" />
          <div className="visual-top"><span><span className="visual-dot" /> CLETUS PREP</span><span>01 / 03</span></div>
          <div className="visual-heading">{es ? <>Una pequeña idea.<br /><em>Un gran comienzo.</em></> : <>One little idea.<br /><em>A world of possibility.</em></>}</div>
          <div className="visual-card"><div className="visual-card-head"><span className="visual-icon"><FileText size={18} aria-hidden="true" /></span><span><b>{es ? "Tu espacio de estudio" : "Your study space"}</b><small>{es ? "Aprende a tu ritmo" : "Learn at your own pace"}</small></span><span className="visual-stars"><Sparkles size={17} aria-hidden="true" /></span></div><div className="visual-lines"><i /><i /><i /></div><div className="visual-chip"><Check size={13} aria-hidden="true" /> {es ? "Listo para explorar" : "Ready to explore"}</div></div>
          <div className="visual-bottom"><GraduationCap size={20} aria-hidden="true" /><span>{es ? "UN POCO CADA DÍA" : "A LITTLE MORE EVERY DAY"}</span><span>✳</span></div>
        </div>
      </section>
      <div className="landing-divider"><span>{es ? "HECHO PARA MENTES CURIOSAS" : "MADE FOR CURIOUS MINDS"}</span><ArrowDown size={16} aria-hidden="true" /></div>
      <section className="landing-features" id="how-it-works"><div className="landing-features-intro"><span className="landing-eyebrow">{es ? "APRENDER, A TU MANERA" : "LEARNING, ON YOUR TERMS"}</span><h2>{es ? <>De la curiosidad<br /><em>a la claridad.</em></> : <>From curious<br /><em>to confident.</em></>}</h2><p>{es ? "Todo lo que necesitas para seguir haciendo preguntas." : "A thoughtful place for all the questions you haven't asked yet."}</p></div><div className="landing-feature-grid">{features.map(({ icon: Icon, number, title, text }) => <article className="landing-feature" key={number}><div className="landing-feature-top"><span><Icon size={20} aria-hidden="true" /></span><small>{number} / 03</small></div><h3>{title}</h3><p>{text}</p></article>)}</div></section>
      <footer className="landing-footer"><span>© {new Date().getFullYear()} Cletus · Rancle Technologies</span><div><Link href="/privacy">{es ? "Privacidad" : "Privacy"}</Link><Link href="/security">{es ? "Seguridad" : "Security"}</Link></div></footer>
    </div>
  </main>;
}
export default function LandingPage() { return <PrefsProvider><Landing /></PrefsProvider>; }
