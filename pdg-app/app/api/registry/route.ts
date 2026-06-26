/**
 * /api/registry — UI元素注册表 REST API
 *
 * GET    ?appName=xxx                     → 列出应用的所有页面和元素
 * GET    ?appName=xxx&pageFingerprint=yyy → 查询指定页面的元素
 * POST                                      → 注册新元素
 * PUT                                       → 更新元素
 * DELETE  ?elementId=xxx                   → 删除指定元素
 */

import { NextRequest, NextResponse } from "next/server";
import { UIElementRegistry } from "../explore/registry";

// 获取 registry 实例（按 appName 缓存）
const registryCache = new Map<string, UIElementRegistry>();

async function getRegistry(appName: string): Promise<UIElementRegistry> {
  let registry = registryCache.get(appName);
  if (!registry) {
    registry = new UIElementRegistry();
    await registry.load(appName);
    registryCache.set(appName, registry);
  }
  return registry;
}

// GET — 查询
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const appName = searchParams.get("appName");
  const pageFingerprint = searchParams.get("pageFingerprint");

  if (!appName) {
    return NextResponse.json({ error: "缺少 appName 参数" }, { status: 400 });
  }

  const registry = await getRegistry(appName);

  if (pageFingerprint) {
    // 查询指定页面的元素
    const page = registry.findPage(pageFingerprint);
    if (!page) {
      return NextResponse.json({ error: "页面不存在", elements: [] }, { status: 404 });
    }
    return NextResponse.json({ page, elements: page.elements });
  }

  // 列出所有页面
  const pages = registry.getAllPages();
  return NextResponse.json({
    appName,
    pages: pages.map((p) => ({
      fingerprint: p.fingerprint,
      pageTitle: p.pageTitle,
      pageUrl: p.pageUrl,
      elementCount: p.elements.length,
      unclickedCount: p.elements.filter((e) => !e.clicked).length,
      visitedAt: p.visitedAt,
    })),
    totalPages: pages.length,
    totalElements: pages.reduce((sum, p) => sum + p.elements.length, 0),
  });
}

// POST — 注册新元素
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { appName, pageFingerprint, element } = body;

  if (!appName || !pageFingerprint || !element) {
    return NextResponse.json(
      { error: "缺少必要参数: appName, pageFingerprint, element" },
      { status: 400 }
    );
  }

  const registry = await getRegistry(appName);
  const result = registry.addElement(pageFingerprint, {
    type: element.type || "other",
    label: element.label || "",
    coordinates: element.coordinates || [0, 0],
    selector: element.selector,
    screenshot_hash: pageFingerprint,
    parent_context: element.parent_context || appName,
    appName,
    pageUrl: element.pageUrl,
    clicked: element.clicked || false,
  });

  await registry.save();
  return NextResponse.json({ element: result, created: true });
}

// PUT — 更新元素
export async function PUT(req: NextRequest) {
  const body = await req.json();
  const { elementId, updates, appName } = body;

  if (!elementId || !appName) {
    return NextResponse.json(
      { error: "缺少必要参数: elementId, appName" },
      { status: 400 }
    );
  }

  const registry = await getRegistry(appName);
  const element = registry.findElement(elementId);

  if (!element) {
    return NextResponse.json({ error: "元素不存在" }, { status: 404 });
  }

  // 如果要标记为已点击
  if (updates?.clicked) {
    registry.markClicked(elementId, updates.clickResult);
  }

  await registry.save();
  return NextResponse.json({ element: registry.findElement(elementId), updated: true });
}

// DELETE — 删除元素
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const elementId = searchParams.get("elementId");
  const appName = searchParams.get("appName");

  if (!elementId || !appName) {
    return NextResponse.json(
      { error: "缺少必要参数: elementId, appName" },
      { status: 400 }
    );
  }

  const registry = await getRegistry(appName);
  const deleted = registry.deleteElement(elementId);

  if (!deleted) {
    return NextResponse.json({ error: "元素不存在" }, { status: 404 });
  }

  await registry.save();
  return NextResponse.json({ deleted: true });
}