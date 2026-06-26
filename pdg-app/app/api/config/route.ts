import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { resolve } from "path";

const CONFIG_PATH = resolve(process.cwd(), "../product-demo-generator/config.toml");
type ConfigValue = string | number | boolean;
type ConfigData = Record<string, Record<string, ConfigValue>>;

function parseValue(raw: string): ConfigValue {
  let val: string | number | boolean = raw.trim().replace(/\s+#.*$/, "");
  if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
  else if (val === "true") val = true;
  else if (val === "false") val = false;
  else if (!isNaN(Number(val))) val = Number(val);
  return val;
}

function setNestedSection(config: ConfigData, section: string, key: string, value: ConfigValue) {
  const parts = section.split(".");
  let cursor = config as Record<string, unknown>;

  for (const part of parts) {
    cursor[part] = cursor[part] || {};
    cursor = cursor[part] as Record<string, unknown>;
  }

  cursor[key] = value;
}

function parseToml(text: string): ConfigData {
  const config: ConfigData = {};
  let section = "app";

  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const secMatch = trimmed.match(/^\[(.+)]$/);
    if (secMatch) {
      section = secMatch[1];
      continue;
    }

    const kvMatch = trimmed.match(/^([\w-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;

    setNestedSection(config, section, kvMatch[1], parseValue(kvMatch[2]));
  }

  return config;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function serializeSection(section: string, values: Record<string, unknown>): string {
  let toml = `[${section}]\n`;

  for (const [key, val] of Object.entries(values)) {
    if (isPlainObject(val)) continue;
    if (typeof val === "string") toml += `${key} = "${val}"\n`;
    else if (typeof val === "boolean" || typeof val === "number") toml += `${key} = ${val}\n`;
  }

  toml += "\n";

  for (const [key, val] of Object.entries(values)) {
    if (isPlainObject(val)) toml += serializeSection(`${section}.${key}`, val);
  }

  return toml;
}

function serializeToml(body: Record<string, unknown>): string {
  let toml = "# PDG Config (auto-saved from settings UI)\n\n";

  for (const [section, values] of Object.entries(body)) {
    if (isPlainObject(values)) toml += serializeSection(section, values);
  }

  return toml;
}

export async function GET() {
  try {
    if (!existsSync(CONFIG_PATH)) {
      return NextResponse.json({ config: {} });
    }
    const text = await readFile(CONFIG_PATH, "utf-8");
    return NextResponse.json({ config: parseToml(text) });
  } catch (err) {
    return NextResponse.json({ config: {}, error: (err as Error).message });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    await writeFile(CONFIG_PATH, serializeToml(body), "utf-8");
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
