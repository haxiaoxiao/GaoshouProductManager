import {
  CopilotRuntime,
  OpenAIAdapter,
  copilotRuntimeNextJSAppRouterEndpoint,
} from "@copilotkit/runtime";
import OpenAI from "openai";
import { NextRequest } from "next/server";
import { getLLMConfig } from "@/lib/server/llm-config";

const llmConfig = getLLMConfig();
const openai = new OpenAI({
  apiKey: llmConfig.apiKey,
  baseURL: llmConfig.baseURL,
  defaultHeaders: { "User-Agent": "Mozilla/5.0" }, // 覆盖 SDK 默认 User-Agent，避免被 WAF 拦截
  timeout: 60_000,
  maxRetries: 1,
});

const serviceAdapter = new OpenAIAdapter({
  openai,
  model: llmConfig.model,
});

const runtime = new CopilotRuntime();

export const POST = async (req: NextRequest) => {
  // 精简日志：只记录方法和状态
  let reqMethod = "unknown";
  try {
    const body = await req.clone().json().catch(() => ({}));
    reqMethod = body.method || "unknown";
  } catch {}

  const { handleRequest } = copilotRuntimeNextJSAppRouterEndpoint({
    runtime,
    serviceAdapter,
    endpoint: "/api/copilotkit",
  });

  try {
    const response = await handleRequest(req);
    if (!response.ok) {
      // 错误时记录详细信息
      console.error(`[CopilotKit] ${reqMethod} → ${response.status}`);
      const clone = response.clone();
      clone.text().then(t => console.error(`[CopilotKit] Error body:`, t.substring(0, 300))).catch(() => {});
    } else {
      console.log(`[CopilotKit] ${reqMethod} → ${response.status}`);
    }
    return response;
  } catch (err) {
    console.error(`[CopilotKit] ${reqMethod} EXCEPTION:`, (err as Error).message);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
