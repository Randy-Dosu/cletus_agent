import type { Lang } from "./i18n";

export function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/** Minutes until an ISO timestamp (at least 0). */
export function minutesUntil(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 60000));
}

export function isPast(iso: string, now = Date.now()): boolean {
  return Date.parse(iso) <= now;
}

function locale(lang: Lang) {
  return lang === "es" ? "es-ES" : "en-GB";
}

export function fmtTime(iso: string, lang: Lang): string {
  try {
    return new Date(iso).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso.slice(11, 16);
  }
}

export function fmtDate(iso: string, lang: Lang, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  try {
    return new Date(iso).toLocaleDateString(locale(lang), opts);
  } catch {
    return iso.slice(0, 10);
  }
}

export function fmtDateTime(iso: string, lang: Lang): string {
  try {
    return new Date(iso).toLocaleString(locale(lang), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/** Start of the local day for grouping Today / This week / Earlier. */
export function startOfLocalDay(d: Date): number {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

/** End of the current local week (coming Sunday, 23:59:59). */
export function endOfLocalWeek(now = new Date()): number {
  const x = new Date(now);
  x.setHours(23, 59, 59, 999);
  x.setDate(x.getDate() + (7 - x.getDay()));
  return x.getTime();
}

export function dayBucket(iso: string, lang: Lang, now = new Date()): "today" | "yesterday" | "earlier" {
  const today = startOfLocalDay(now);
  const t = Date.parse(iso);
  if (t >= today) return "today";
  if (t >= today - 86400_000) return "yesterday";
  return "earlier";
}

const CATEGORY_WORDS: Record<string, { en: string; es: string }> = {
  contact_details: { en: "contact details", es: "datos de contacto" },
  personal_context: { en: "personal context", es: "contexto personal" },
  personal_finance: { en: "financial details", es: "datos financieros" },
  health: { en: "health details", es: "datos de salud" },
  identity_document: { en: "identity document details", es: "datos de documentos de identidad" },
  private_correspondence: { en: "private correspondence", es: "correspondencia privada" },
  account_data: { en: "account details", es: "datos de cuenta" },
  work_confidential: { en: "work-confidential details", es: "datos confidenciales de trabajo" },
  credentials: { en: "credentials", es: "credenciales" },
  unknown_content: { en: "private text", es: "texto privado" },
  external_write: { en: "an external action", es: "una acción externa" },
};

export function plainCategories(categories: string[], lang: Lang): string {
  const words = categories.map((c) => CATEGORY_WORDS[c]?.[lang] || c.replace(/_/g, " "));
  return Array.from(new Set(words)).join(lang === "es" ? ", " : ", ");
}

export interface ApprovalLike {
  id: string;
  kind: string;
  status: string;
  purpose: string;
  provider: string | null;
  model: string | null;
  expiresAt: string;
  createdAt: string;
  dataSummary: { classification: string; categories: string[]; sourceItems: string[]; minimizedPreview: string; preview?: string; redactions?: number };
}

/** Plain-language title for an approval (never exposes internal codes like "gateway" or "restricted_secret"). */
export function approvalTitle(a: Pick<ApprovalLike, "purpose" | "kind" | "provider">, lang: Lang): string {
  const p = a.purpose || "";
  if (p === "chat.reply") {
    return lang === "es" ? "Enviar este texto privado al proveedor de IA" : "Send this private text to the AI provider";
  }
  if (p.startsWith("task_step:") || p.startsWith("task")) {
    return lang === "es" ? "Enviar texto de la tarea al proveedor de IA" : "Send task text to the AI provider";
  }
  if (p === "files.ask" || p === "files.summarize" || p.startsWith("file")) {
    return lang === "es" ? "Enviar contenido del archivo al proveedor de IA" : "Send file content to the AI provider";
  }
  if (p === "external.calendar.create_event") return lang === "es" ? "Crear un evento en el calendario" : "Create a calendar event";
  if (p === "external.gmail.send_message") return lang === "es" ? "Enviar un correo electrónico" : "Send an email";
  if (p === "external.github.create_issue") return lang === "es" ? "Crear una incidencia en GitHub" : "Create a GitHub issue";
  if (p === "external.github.create_comment") return lang === "es" ? "Publicar un comentario en GitHub" : "Post a GitHub comment";
  if (a.kind === "llm_call") return lang === "es" ? "Enviar texto privado al proveedor de IA" : "Send private text to the AI provider";
  return p.replace(/\./g, " ");
}

/** One-line "What" summary: categories, excerpts and hidden items. */
export function approvalWhat(a: Pick<ApprovalLike, "purpose" | "dataSummary">, lang: Lang): string {
  const { categories, sourceItems, redactions } = a.dataSummary;
  const parts: string[] = [];
  const cats = plainCategories(categories.length ? categories : ["unknown_content"], lang);
  parts.push(cats);
  const excerpts = Math.max(sourceItems.length, 1);
  parts.push(lang === "es" ? `${excerpts} fragmento${excerpts === 1 ? "" : "s"}` : `${excerpts} excerpt${excerpts === 1 ? "" : "s"}`);
  if (redactions && redactions > 0) {
    parts.push(lang === "es" ? `${redactions} dato${redactions === 1 ? "" : "s"} oculto${redactions === 1 ? "" : "s"}` : `${redactions} detail${redactions === 1 ? "" : "s"} hidden`);
  }
  return parts.join(", ");
}

/** Plain-language retention line. Cletus cannot know the provider's terms, so it says so. */
export function approvalRetention(provider: string | null, purpose: string, lang: Lang): string {
  if (purpose.startsWith("external.")) {
    return lang === "es" ? "No aplica (es una acción, no una consulta al modelo)" : "Not applicable (this is an action, not a model request)";
  }
  return lang === "es"
    ? `La fija ${provider || "el proveedor"}; confírmala en tu cuenta del proveedor`
    : `Set by ${provider || "the provider"}; confirm it in your provider account`;
}

export function providerLabel(provider: string | null, model: string | null): string {
  const p = provider || "provider";
  const pretty = p === "offline" ? "Offline demo model" : p.charAt(0).toUpperCase() + p.slice(1);
  return model ? `${pretty} · ${model}` : pretty;
}
