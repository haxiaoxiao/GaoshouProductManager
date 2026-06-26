import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const TRACE_PATH = "/tmp/pdg_llm_trace.jsonl";

type TracePayload = Record<string, unknown>;

function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]");
  }

  if (Array.isArray(value)) return value.map(redact);

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => {
        if (key.toLowerCase().includes("authorization") || key.toLowerCase().includes("apikey")) {
          return [key, "[REDACTED]"];
        }
        return [key, redact(item)];
      })
    );
  }

  return value;
}

export function traceLLM(scope: string, payload: TracePayload) {
  try {
    mkdirSync(dirname(TRACE_PATH), { recursive: true });
    const safePayload = redact(payload) as TracePayload;
    appendFileSync(
      TRACE_PATH,
      JSON.stringify({
        ts: new Date().toISOString(),
        scope,
        ...safePayload,
      }) + "\n",
      "utf-8"
    );
  } catch (err) {
    console.warn("[LLMTrace] failed:", (err as Error).message);
  }
}

export function summarizeVisionMessages(messages: unknown[]) {
  return messages.map((message) => {
    const msg = message as { role?: string; content?: unknown };
    if (!Array.isArray(msg.content)) return msg;

    return {
      ...msg,
      content: msg.content.map((part) => {
        const item = part as Record<string, unknown>;
        if (item.type !== "image_url") return item;

        const imageUrl = item.image_url as { url?: string; detail?: string } | undefined;
        return {
          type: "image_url",
          image_url: {
            detail: imageUrl?.detail,
            bytesApprox: imageUrl?.url?.length ?? 0,
            url: "[image omitted]",
          },
        };
      }),
    };
  });
}
