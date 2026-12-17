import type { Classification } from "../types";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
  image?: { mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string };
}

export interface LlmRequest {
  provider: string;
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  purpose: string;
  /** Pre-send classification after minimisation. */
  classification: Classification;
  correlationId?: string;
}

export interface LlmResponse {
  content: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
  /** True when produced locally without any network call. */
  offline: boolean;
}

export interface LlmProvider {
  readonly id: string;
  readonly label: string;
  readonly offline: boolean;
  readonly models: string[];
  chat(req: LlmRequest): Promise<LlmResponse>;
}

export interface ProviderEnv {
  [key: string]: string | undefined;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Trim upstream messages to the last `limit` conversation turns plus the system prompt. */
function windowMessages(messages: LlmMessage[], limit = 20): LlmMessage[] {
  const system = messages.filter((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  return [...system, ...rest.slice(-limit)];
}

// ---------------------------------------------------------------------------
// Offline deterministic provider — used in demo mode. Never makes a network call.
// ---------------------------------------------------------------------------
export class OfflineProvider implements LlmProvider {
  readonly id = "offline";
  readonly label = "Offline deterministic provider (demo)";
  readonly offline = true;
  readonly models = ["cletus-local-1"];

  async chat(req: LlmRequest): Promise<LlmResponse> {
    if (req.messages.some((m) => m.image)) throw new Error("Image review is unavailable in offline demo mode");
    const lastUser = [...req.messages].reverse().find((m) => m.role === "user");
    const prompt = lastUser?.content?.trim() || "";
    const lower = prompt.toLowerCase();
    const content = this.compose(prompt, lower, req);
    return {
      content,
      provider: this.id,
      model: req.model || this.models[0],
      inputTokens: estimateTokens(req.messages.map((m) => m.content).join("\n")),
      outputTokens: estimateTokens(content),
      finishReason: "stop",
      offline: true,
    };
  }

  private compose(prompt: string, lower: string, req: LlmRequest): string {
    const language = /\b(hola|gracias|por favor|cómo|qué|cuándo|español)\b/i.test(prompt) ? "es" : "en";
    // Reasoning-partner style: compare options, state assumptions and uncertainty.
    if (/\b(compare|comparar|vs\.?|versus|options?|opciones?|should i|debería)\b/i.test(lower)) {
      return language === "es"
        ? [
            "Comparación (modo demo, proveedor local sin red):",
            "1. Opción A — ventajas: sencilla y reversible; riesgos: alcance limitado.",
            "2. Opción B — ventajas: mayor impacto; riesgos: más coste y coordinación.",
            "Suposiciones: no tengo datos personales tuyos en este contexto.",
            "Incertidumbre: si me das criterios de coste, tiempo y riesgo puedo afinar la recomendación.",
            "Sugerencia: elige la opción con menor coste de reversión si la información es incompleta.",
          ].join("\n")
        : [
            "Comparison (demo mode, local deterministic model, no network):",
            "1. Option A — advantages: simple and reversible; risks: limited scope.",
            "2. Option B — advantages: higher upside; risks: more cost and coordination.",
            "Assumptions: I have no personal data from you in this context.",
            "Uncertainty: give me cost, time and risk weights and I can sharpen the recommendation.",
            "Suggestion: pick the option with the lowest reversal cost while information is incomplete.",
          ].join("\n");
    }
    if (/\b(challenge|assumption|weak argument|devil'?s advocate|critique|cuestiona)\b/i.test(lower)) {
      return language === "es"
        ? "Desafío de suposiciones: ¿qué evidencia respalda la conclusión principal? ¿Qué ocurriría si la suposición clave fuese falsa? Declaro mi incertidumbre: este es un análisis local sin datos externos."
        : "Challenging assumptions: what evidence supports the main conclusion? What if the key assumption were false? I'm stating uncertainty explicitly: this is a local analysis with no external data.";
    }
    if (/\b(plan|steps?|planificar|planifica|workflow|tarea|task)\b/i.test(lower)) {
      return language === "es"
        ? "Plan propuesto:\n1. Aclarar el objetivo y los límites.\n2. Reunir la información autorizada necesaria.\n3. Ejecutar los cambios reversibles primero.\n4. Verificar el resultado y reportar éxito, fallo o resultado parcial."
        : "Proposed plan:\n1. Clarify the goal and constraints.\n2. Gather only the authorised information needed.\n3. Take reversible changes first.\n4. Verify the outcome and report success, failure or partial completion.";
    }
    if (/\b(hello|hi|hey|hola|buenos)\b/i.test(lower) && prompt.length < 60) {
      return language === "es"
        ? "Hola. Soy Cletus en modo demo (modelo local, sin red). Puedo razonar, planificar y recordar lo que apruebes. ¿En qué te ayudo?"
        : "Hello. I'm Cletus in demo mode (local model, no network). I can reason, plan and work with what you approve. What can I help you with?";
    }
    if (/\b(who are you|what can you do|quién eres|qué puedes hacer)\b/i.test(lower)) {
      return language === "es"
        ? "Soy Cletus, un asistente personal con control de permisos. En modo demo respondo localmente; en modo nube, las llamadas a modelos externos pasan por la puerta de privacidad approve_sensitive."
        : "I'm Cletus, a permission-governed personal assistant. In demo mode I answer locally; in cloud mode, external model calls pass through the approve_sensitive privacy gateway.";
    }
    const excerpt = prompt.length > 240 ? `${prompt.slice(0, 240)}…` : prompt;
    return language === "es"
      ? `Respuesta (demo local) sobre: «${excerpt}»\n\nEsto es una respuesta determinista del proveedor sin conexión. No se envió nada a un proveedor externo. Puntos clave:\n- Objetivo registrado.\n- Suposiciones: ninguna añadida.\n- Siguiente paso: dime si quieres un plan detallado, una comparación o una tarea ejecutable.`
      : `Response (local demo) re: "${excerpt}"\n\nThis is a deterministic offline provider response. Nothing was sent to an external provider. Key points:\n- Goal captured.\n- Assumptions: none added.\n- Next step: tell me if you want a detailed plan, a comparison or an executable task.`;
  }
}

// ---------------------------------------------------------------------------
// OpenAI-compatible provider (OpenAI and OpenRouter)
// ---------------------------------------------------------------------------
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly id: string;
  readonly label: string;
  readonly offline = false;
  readonly models: string[];
  private baseUrl: string;
  private apiKey: string;

  constructor(opts: { id: string; label: string; baseUrl: string; apiKey: string; models: string[] }) {
    this.id = opts.id;
    this.label = opts.label;
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.apiKey = opts.apiKey;
    this.models = opts.models;
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    const messages = windowMessages(req.messages);
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...(this.id === "openrouter" ? { "HTTP-Referer": "https://cletus.local", "X-Title": "Cletus" } : {}),
      },
      body: JSON.stringify({
        model: req.model || this.models[0],
        messages: messages.map((m) => m.image ? {
          role: m.role,
          content: [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: `data:${m.image.mediaType};base64,${m.image.data}` } }],
        } : { role: m.role, content: m.content }),
        temperature: req.temperature ?? 0.3,
        max_tokens: req.maxTokens ?? 1200,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`provider ${this.id} failed: ${res.status}${messages.some((m) => m.image) ? "" : ` ${text.slice(0, 200)}`}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = data.choices?.[0]?.message?.content || "";
    return {
      content,
      provider: this.id,
      model: req.model || this.models[0],
      inputTokens: data.usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join("\n")),
      outputTokens: data.usage?.completion_tokens ?? estimateTokens(content),
      finishReason: data.choices?.[0]?.finish_reason,
      offline: false,
    };
  }
}

// ---------------------------------------------------------------------------
// Anthropic provider (Messages API)
// ---------------------------------------------------------------------------
export class AnthropicProvider implements LlmProvider {
  readonly id = "anthropic";
  readonly label = "Anthropic";
  readonly offline = false;
  readonly models: string[];
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey: string; models: string[]; baseUrl?: string }) {
    this.apiKey = opts.apiKey;
    this.models = opts.models;
    this.baseUrl = (opts.baseUrl || "https://api.anthropic.com/v1").replace(/\/$/, "");
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    const messages = windowMessages(req.messages);
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    const convo = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role,
      content: m.image ? [{ type: "text", text: m.content }, { type: "image", source: { type: "base64", media_type: m.image.mediaType, data: m.image.data } }] : m.content,
    }));
    const res = await fetch(`${this.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: req.model || this.models[0],
        system: system || undefined,
        messages: convo,
        max_tokens: req.maxTokens ?? 1200,
        temperature: req.temperature ?? 0.3,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`provider anthropic failed: ${res.status}${messages.some((m) => m.image) ? "" : ` ${text.slice(0, 200)}`}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      stop_reason?: string;
    };
    const content = (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
    return {
      content,
      provider: this.id,
      model: req.model || this.models[0],
      inputTokens: data.usage?.input_tokens ?? estimateTokens(messages.map((m) => m.content).join("\n")),
      outputTokens: data.usage?.output_tokens ?? estimateTokens(content),
      finishReason: data.stop_reason,
      offline: false,
    };
  }
}

/** Build the provider registry from environment configuration. */
export function buildProviders(env: ProviderEnv = process.env): Map<string, LlmProvider> {
  const map = new Map<string, LlmProvider>();
  map.set("offline", new OfflineProvider());
  if (env.OPENAI_API_KEY) {
    map.set(
      "openai",
      new OpenAiCompatibleProvider({
        id: "openai",
        label: "OpenAI",
        baseUrl: env.OPENAI_BASE_URL || "https://api.openai.com/v1",
        apiKey: env.OPENAI_API_KEY,
        models: [env.OPENAI_MODEL || "gpt-4o-mini"],
      }),
    );
  }
  if (env.ANTHROPIC_API_KEY) {
    map.set(
      "anthropic",
      new AnthropicProvider({
        apiKey: env.ANTHROPIC_API_KEY,
        models: [env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest"],
        baseUrl: env.ANTHROPIC_BASE_URL,
      }),
    );
  }
  if (env.OPENROUTER_API_KEY) {
    map.set(
      "openrouter",
      new OpenAiCompatibleProvider({
        id: "openrouter",
        label: "OpenRouter",
        baseUrl: env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
        apiKey: env.OPENROUTER_API_KEY,
        models: [env.OPENROUTER_MODEL || "openai/gpt-4o-mini"],
      }),
    );
  }
  return map;
}

export function estimateCostUsd(provider: string, model: string, inputTokens: number, outputTokens: number): number {
  // Planning estimates only (USD per 1M tokens). Owner should confirm current prices.
  const table: Record<string, { in: number; out: number }> = {
    offline: { in: 0, out: 0 },
    openai: { in: 0.15, out: 0.6 },
    anthropic: { in: 0.8, out: 4.0 },
    openrouter: { in: 0.2, out: 0.8 },
  };
  const p = table[provider] || table.openai;
  return (inputTokens / 1_000_000) * p.in + (outputTokens / 1_000_000) * p.out;
}
