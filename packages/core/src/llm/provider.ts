import type { VisualAttachment } from "@tarsila/shared-schema";
import { globalMetrics } from "../observability/metrics.js";
import { CircuitBreaker, withRetry } from "../resilience/resilience.js";

export type LlmProviderName = "gemini" | "anthropic" | "openai" | "offline-heuristic";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
  attachments?: VisualAttachment[];
}

export interface LlmProvider {
  readonly name: LlmProviderName;
  readonly model: string;
  completeJson<T>(messages: LlmMessage[]): Promise<T>;
}

const llmCircuit = new CircuitBreaker({
  name: "tarsila-llm",
  failureThreshold: 4,
  resetTimeoutMs: 20_000,
});

export class ResilientLlmProvider implements LlmProvider {
  readonly name: LlmProviderName;
  readonly model: string;
  private readonly inner: LlmProvider;

  constructor(inner: LlmProvider) {
    this.inner = inner;
    this.name = inner.name;
    this.model = inner.model;
  }

  async completeJson<T>(messages: LlmMessage[]): Promise<T> {
    const start = Date.now();
    globalMetrics.inc("tarsila_llm_calls_total");
    try {
      return await llmCircuit.execute(() =>
        withRetry(() => this.inner.completeJson<T>(messages), {
          maxAttempts: 3,
          baseDelayMs: 250,
          shouldRetry: (err) => {
            const msg = err instanceof Error ? err.message : String(err);
            return /\b(429|500|502|503|504|timeout|fetch failed)\b/i.test(msg);
          },
        })
      );
    } catch (err) {
      globalMetrics.inc("tarsila_llm_errors_total");
      throw err;
    } finally {
      globalMetrics.observeDuration("tarsila_llm_duration_ms", Date.now() - start);
      globalMetrics.setGauge("tarsila_llm_circuit_open", llmCircuit.getState() === "OPEN" ? 1 : 0);
    }
  }
}

function extractJsonBlock(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start !== -1 && end > start) return raw.slice(start, end + 1);
  return raw.trim();
}

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini" as const;
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model = process.env.TARSILA_MODEL || "gemini-2.5-flash") {
    this.apiKey = apiKey;
    this.model = model;
  }

  async completeJson<T>(messages: LlmMessage[]): Promise<T> {
    const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        const parts: Array<Record<string, unknown>> = [{ text: m.content }];
        for (const att of m.attachments ?? []) {
          parts.push({
            inlineData: { mimeType: att.mimeType, data: att.dataBase64 },
          });
        }
        return {
          role: m.role === "assistant" ? "model" : "user",
          parts,
        };
      });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: systemMsg ? { parts: [{ text: systemMsg }] } : undefined,
        contents,
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Gemini API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return JSON.parse(extractJsonBlock(text)) as T;
  }
}

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic" as const;
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model = process.env.TARSILA_MODEL || "claude-sonnet-4-20250514") {
    this.apiKey = apiKey;
    this.model = model;
  }

  async completeJson<T>(messages: LlmMessage[]): Promise<T> {
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const nonSystem = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        if (!m.attachments || m.attachments.length === 0) {
          return { role: m.role, content: m.content };
        }
        return {
          role: m.role,
          content: [
            ...m.attachments.map((att) => ({
              type: "image",
              source: {
                type: "base64",
                media_type: att.mimeType,
                data: att.dataBase64,
              },
            })),
            { type: "text", text: m.content },
          ],
        };
      });

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        system,
        messages: nonSystem,
      }),
    });

    if (!res.ok) {
      throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    const text = data.content?.[0]?.text ?? "";
    return JSON.parse(extractJsonBlock(text)) as T;
  }
}

export class OpenAiProvider implements LlmProvider {
  readonly name = "openai" as const;
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model = process.env.TARSILA_MODEL || "gpt-4o-mini") {
    this.apiKey = apiKey;
    this.model = model;
  }

  async completeJson<T>(messages: LlmMessage[]): Promise<T> {
    const formattedMessages = messages.map((m) => {
      if (!m.attachments || m.attachments.length === 0) {
        return { role: m.role, content: m.content };
      }
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...m.attachments.map((att) => ({
            type: "image_url",
            image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` },
          })),
        ],
      };
    });

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        response_format: { type: "json_object" },
        messages: formattedMessages,
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return JSON.parse(extractJsonBlock(text)) as T;
  }
}

export function detectLlmProvider(): LlmProvider | null {
  const preferred = process.env.TARSILA_PROVIDER?.toLowerCase();
  if (preferred === "offline" || preferred === "mock") return null;

  if ((preferred === "gemini" || !preferred) && process.env.GEMINI_API_KEY) {
    return new ResilientLlmProvider(new GeminiProvider(process.env.GEMINI_API_KEY));
  }
  if ((preferred === "anthropic" || !preferred) && process.env.ANTHROPIC_API_KEY) {
    return new ResilientLlmProvider(new AnthropicProvider(process.env.ANTHROPIC_API_KEY));
  }
  if ((preferred === "openai" || !preferred) && process.env.OPENAI_API_KEY) {
    return new ResilientLlmProvider(new OpenAiProvider(process.env.OPENAI_API_KEY));
  }
  return null;
}
