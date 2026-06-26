/**
 * /api/functions — 统一功能接口 REST API
 *
 * GET  ?name=click → 查询指定功能的 Schema
 * GET              → 列出所有已注册功能及 Schema
 * POST             → 执行功能 { name, params }
 */

import { NextRequest, NextResponse } from "next/server";
import { getFunctionRegistry } from "../explore/function-registry";

// GET — 列出功能或查询单个功能 Schema
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");
  const registry = getFunctionRegistry();

  if (name) {
    const func = registry.get(name);
    if (!func) {
      return NextResponse.json({ error: `功能 "${name}" 不存在` }, { status: 404 });
    }
    return NextResponse.json({ function: func });
  }

  // 列出所有功能
  const functions = registry.list();
  return NextResponse.json({
    functions,
    total: functions.length,
  });
}

// POST — 执行功能
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { name, params = {} } = body;

  if (!name) {
    return NextResponse.json({ error: "缺少 name 参数" }, { status: 400 });
  }

  const registry = getFunctionRegistry();
  const result = await registry.execute(name, params);
  return NextResponse.json(result);
}