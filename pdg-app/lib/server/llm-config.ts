import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface LLMConfig {
  apiKey?: string;
  baseURL: string;
  model: string;
  source: "env" | "config.toml" | "default";
}

const CONFIG_PATH = resolve(process.cwd(), "../product-demo-generator/config.toml");
const DEFAULT_BASE_URL = "https://api.0029.org/v1";
const DEFAULT_MODEL = "gpt-5.5";

function cleanValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1);
  return trimmed;
}

function readTomlSection(text: string, sectionName: string): Record<string, string> {
  const result: Record<string, string> = {};
  let active = false;

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const sectionMatch = line.match(/^\[(.+)]$/);
    if (sectionMatch) {
      active = sectionMatch[1] === sectionName;
      continue;
    }

    if (!active) continue;

    const kvMatch = line.match(/^([\w-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;

    const valueWithoutComment = kvMatch[2].replace(/\s+#.*$/, "");
    const value = cleanValue(valueWithoutComment);
    if (value) result[kvMatch[1]] = value;
  }

  return result;
}

function readConfigToml(): Partial<LLMConfig> {
  if (!existsSync(CONFIG_PATH)) return {};

  try {
    const text = readFileSync(CONFIG_PATH, "utf-8");
    const section = readTomlSection(text, "llm.default");

    return {
      apiKey: section.api_key,
      baseURL: section.base_url || DEFAULT_BASE_URL,
      model: section.model_name || DEFAULT_MODEL,
    };
  } catch (err) {
    console.warn("[LLMConfig] Failed to read config.toml:", (err as Error).message);
    return {};
  }
}

export function getLLMConfig(): LLMConfig {
  const envApiKey = cleanValue(process.env.OPENAI_API_KEY);
  const envBaseURL = cleanValue(process.env.OPENAI_BASE_URL);
  const envModel = cleanValue(process.env.LLM_MODEL);
  const fileConfig = readConfigToml();

  if (fileConfig.apiKey || fileConfig.baseURL || fileConfig.model) {
    return {
      apiKey: fileConfig.apiKey || envApiKey,
      baseURL: fileConfig.baseURL || envBaseURL || DEFAULT_BASE_URL,
      model: fileConfig.model || envModel || DEFAULT_MODEL,
      source: "config.toml",
    };
  }

  if (envApiKey || envBaseURL || envModel) {
    return {
      apiKey: envApiKey,
      baseURL: envBaseURL || DEFAULT_BASE_URL,
      model: envModel || DEFAULT_MODEL,
      source: "env",
    };
  }

  return {
    baseURL: DEFAULT_BASE_URL,
    model: DEFAULT_MODEL,
    source: "default",
  };
}

export function maskKey(apiKey?: string): string {
  if (!apiKey) return "not set";
  if (apiKey.length <= 12) return "***";
  return `${apiKey.slice(0, 6)}...${apiKey.slice(-4)}`;
}
