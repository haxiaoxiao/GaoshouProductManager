import { NextResponse } from "next/server";
import OpenAI from "openai";
import { getLLMConfig, maskKey } from "@/lib/server/llm-config";

export async function POST() {
  const config = getLLMConfig();
  if (!config.apiKey) {
    return NextResponse.json({
      status: "error",
      message: "LLM API Key 未配置。请在 .env.local 或设置页 config.toml 中填写 api_key。",
      source: config.source,
      baseURL: config.baseURL,
      model: config.model,
    });
  }

  try {
    const openai = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      defaultHeaders: { "User-Agent": "Mozilla/5.0" },
      timeout: 60_000,
      maxRetries: 1,
    });
    const resp = await openai.chat.completions.create({
      model: config.model,
      messages: [{ role: "user", content: "回复 OK" }],
      max_tokens: 10,
    });
    const content = resp.choices?.[0]?.message?.content || "";
    return NextResponse.json({
      status: "ok",
      response: content,
      source: config.source,
      baseURL: config.baseURL,
      model: config.model,
      key: maskKey(config.apiKey),
    });
  } catch (err) {
    return NextResponse.json({
      status: "error",
      message: (err as Error).message,
      source: config.source,
      baseURL: config.baseURL,
      model: config.model,
      key: maskKey(config.apiKey),
    });
  }
}
