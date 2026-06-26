/**
 * /api/explore — 浏览器循环探索 API（集成策略引擎）
 *
 * 流程：Playwright 打开 URL → 提取页面元素 → 策略引擎决策 → 执行操作 → 循环
 * 策略引擎：已知页面跳过LLM（registry缓存），未知页面才调LLM
 * 使用 SSE (Server-Sent Events) 实时推送探索进度
 */

import { NextRequest } from "next/server";
import { chromium, Browser, Page, BrowserContext } from "playwright";
import {
  takeWindowScreenshot,
  takeSystemScreenshot,
  executeComputerAction,
  openApp,
  verifyPageChanged,
  ComputerAction,
  ComputerExploreStep,
  WindowInfo,
} from "./computer-use";
import { UIElementRegistry, PageFingerprinter, PerceptualHasher } from "./registry";
import { ExploreStrategyEngine, ExploreAction, StrategyResult } from "./strategy-engine";
import { getLLMConfig } from "@/lib/server/llm-config";
import { traceLLM } from "@/lib/server/llm-trace";

// 最大探索轮次
const MAX_ROUNDS = 10;
const DEFAULT_MAX_PAGES = 10;

type ExploreRunMode = "wander" | "targeted";

interface ExploreStep {
  round: number;
  screenshot: string; // base64
  analysis: string;
  action: ExploreAction | ComputerAction;
  pageUrl: string;
  pageTitle: string;
  source?: "registry" | "llm" | "registry_retry"; // 操作来源
}

interface FeatureNode {
  name: string;
  description?: string;
  children?: FeatureNode[];
}

function buildExploreError(err: unknown) {
  const detail = err instanceof Error ? err.message : String(err);
  const isScreenCaptureFailure =
    detail.includes("could not create image") ||
    detail.includes("screencapture") ||
    detail.includes("截图失败");

  if (isScreenCaptureFailure) {
    return {
      code: "SCREEN_CAPTURE_FAILED",
      message: "探索失败：系统截图不可用。请在 macOS「系统设置 > 隐私与安全性 > 屏幕录制」中允许当前终端/Codex/浏览器进程，然后重启服务再试。",
      detail,
    };
  }

  return {
    code: "EXPLORE_FAILED",
    message: `探索失败: ${detail}`,
    detail,
  };
}

/** 统计 FeatureNode 树的总节点数 */
function countFeatureNodes(node: FeatureNode | null): number {
  if (!node) return 0;
  let count = 1;
  if (node.children) {
    for (const child of node.children) {
      count += countFeatureNodes(child);
    }
  }
  return count;
}

function shouldTryForegroundFallback(action: ComputerAction): boolean {
  return (
    action.type === "click" ||
    action.type === "double_click" ||
    action.type === "right_click" ||
    action.type === "type" ||
    action.type === "keypress"
  );
}

// ─── 1. POST handler (browser mode SSE stream) ───────────────────────

export async function POST(req: NextRequest) {
  const {
    url,
    app,
    mode = "browser",
    targetMenu,
    existingFeatureMap,
    exploreMode = targetMenu ? "targeted" : "wander",
    maxPages = DEFAULT_MAX_PAGES,
  } = await req.json();

  if (mode === "computer") {
    // Computer Use 模式 — 窗口截图 + 后台操作
    return handleComputerUse(app || url, {
      targetMenu,
      existingFeatureMap,
      exploreMode,
      maxPages,
    });
  }

  if (!url) {
    return new Response(JSON.stringify({ error: "缺少 url 参数" }), { status: 400 });
  }

  // 从 URL 提取应用标识（用于 registry）
  const appName = new URL(url).hostname;

  // 使用 SSE 流式推送探索过程
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      let browser: Browser | null = null;
      let context: BrowserContext | null = null;
      let page: Page | null = null;

      // 初始化 registry 和策略引擎（跨轮次复用：load 已有数据）
      const registry = new UIElementRegistry();
      await registry.load(appName);
      if (registry.pageCount > 0) {
        console.log(`[Browser] Registry 已加载 ${appName}，共 ${registry.pageCount} 个已知页面`);
      }
      const strategyEngine = new ExploreStrategyEngine(registry, "browser");

      try {
        send("status", { message: "正在启动浏览器...", round: 0 });

        browser = await chromium.launch({ headless: true });
        context = await browser.newContext({
          viewport: { width: 1280, height: 720 },
        });
        page = await context.newPage();

        send("status", { message: `正在导航到 ${url}...`, round: 0 });
        await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });

        const steps: ExploreStep[] = [];
        const discoveredFeatures: string[] = [];
        let liveFeatureMap: FeatureNode | null = existingFeatureMap || null;
        if (liveFeatureMap) {
          console.log(`[ComputerUse] 使用已有 featureMap 作为基础，已有 ${countFeatureNodes(liveFeatureMap)} 个节点`);
        }
        let lastFingerprint: string | null = null;

        for (let round = 1; round <= MAX_ROUNDS; round++) {
          send("status", { message: `探索第 ${round} 轮...`, round });

          // 截图（用于前端展示）
          const screenshotBuffer = await page.screenshot({ type: "jpeg", quality: 50, scale: "css" });
          const screenshotBase64 = screenshotBuffer.toString("base64");
          const pageUrl = page.url();
          const pageTitle = await page.title();

          // 提取页面可交互元素
          const pageElements = await extractPageElements(page);

          send("screenshot", {
            round,
            image: screenshotBase64,
            url: pageUrl,
            title: pageTitle,
          });

          // ── 策略引擎决策（替代原来的 analyzePageWithText）──
          const strategyResult = await strategyEngine.decideNextAction({
            page,
            pageElements,
            pageUrl,
            pageTitle,
            discoveredFeatures,
            currentRound: round,
            maxRounds: MAX_ROUNDS,
          });

          if (!strategyResult) {
            send("status", { message: "策略分析失败，停止探索", round });
            break;
          }

          const { action, source, isNewPage, pageFingerprint } = strategyResult;

          // 发送 registry 事件
          if (source === "registry") {
            send("registry_hit", {
              round,
              pageFingerprint,
              elementCount: registry.getPageElements(pageFingerprint).length,
              unclickedCount: registry.getUnclickedElements(pageFingerprint).length,
              source: "registry",
            });
          } else if (isNewPage) {
            send("registry_miss", {
              round,
              pageFingerprint,
              source: "llm",
            });
          }

          // 保存当前页面指纹（用于操作执行后更新 registry）
          lastFingerprint = pageFingerprint;

          steps.push({
            round,
            screenshot: screenshotBase64,
            analysis: (action as ExploreAction).reason,
            action,
            pageUrl,
            pageTitle,
            source,
          });

          // 记录发现的功能
          discoveredFeatures.push(`[${pageTitle}] ${(action as ExploreAction).reason}`);

          send("action", {
            round,
            action,
            pageUrl,
            pageTitle,
            source,
          });

          // 增量更新功能地图（蚂蚁巢模式）— 保持不变
          liveFeatureMap = await mergeIntoFeatureMap(
            liveFeatureMap,
            (action as ExploreAction).reason,
            pageTitle,
            pageUrl
          );
          send("feature_map_update", { featureMap: liveFeatureMap, round });

          // 如果决定探索完成
          if ((action as ExploreAction).type === "done") {
            send("status", { message: "探索完成", round });
            break;
          }

          // 执行操作
          try {
            await executeAction(page, action as ExploreAction);
            await page.waitForTimeout(1000); // 等待页面响应

            // 操作执行后：标记元素为已点击，记录跳转页面指纹
            if (source === "registry" && strategyResult.elements) {
              // 从 registry 缓存的元素中找到被点击的那个
              const unclickedBefore = registry.getUnclickedElements(pageFingerprint);
              if (unclickedBefore.length > 0) {
                registry.markClicked(unclickedBefore[0].id);
              }
            }

            // 保存 registry
            await registry.save();
          } catch (err) {
            send("status", {
              message: `操作执行失败: ${(err as Error).message}`,
              round,
            });
            // 不中断，继续下一轮
          }
        }

        // 最终保存 registry
        await registry.save();

        // 最终功能地图就是逐步完善的 liveFeatureMap
        const featureMap = liveFeatureMap || { name: url, description: "未发现功能", children: [] };
        send("result", { featureMap, steps: steps.length });
        send("done", { message: "探索完成" });
      } catch (err) {
        send("error", { message: (err as Error).message });
      } finally {
        await context?.close();
        await browser?.close();
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

// ─── 2. extractPageElements ──────────────────────────────────────────

/**
 * 从页面提取可交互元素列表（代替截图 Vision 分析）
 */
async function extractPageElements(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const elements: string[] = [];
    // 提取导航链接
    document.querySelectorAll("nav a, header a, [role='navigation'] a").forEach((el, i) => {
      const text = (el as HTMLElement).innerText?.trim();
      const href = (el as HTMLAnchorElement).href;
      if (text && i < 20) elements.push(`[链接] "${text}" → ${href}`);
    });
    // 提取按钮
    document.querySelectorAll("button, [role='button'], input[type='submit']").forEach((el, i) => {
      const text = (el as HTMLElement).innerText?.trim() || (el as HTMLInputElement).value;
      if (text && i < 15) elements.push(`[按钮] "${text}"`);
    });
    // 提取主要链接（非导航区域）
    document.querySelectorAll("main a, .content a, article a, section a").forEach((el, i) => {
      const text = (el as HTMLElement).innerText?.trim();
      const href = (el as HTMLAnchorElement).href;
      if (text && text.length > 1 && i < 20) elements.push(`[链接] "${text}" → ${href}`);
    });
    // 提取输入框
    document.querySelectorAll("input:not([type='hidden']), textarea, select").forEach((el, i) => {
      const placeholder = (el as HTMLInputElement).placeholder || (el as HTMLInputElement).name;
      const type = (el as HTMLInputElement).type || el.tagName.toLowerCase();
      if (i < 10) elements.push(`[输入] ${type} "${placeholder}"`);
    });
    // 提取菜单项
    document.querySelectorAll("[role='menuitem'], .menu-item, .nav-item, li > a").forEach((el, i) => {
      const text = (el as HTMLElement).innerText?.trim();
      if (text && text.length > 1 && i < 15) elements.push(`[菜单] "${text}"`);
    });
    // 如果上面都没提取到，兜底提取所有可见链接
    if (elements.length < 5) {
      document.querySelectorAll("a[href]").forEach((el, i) => {
        const text = (el as HTMLElement).innerText?.trim();
        const href = (el as HTMLAnchorElement).href;
        if (text && text.length > 1 && i < 30) elements.push(`[链接] "${text}" → ${href}`);
      });
    }
    // 提取页面标题和描述
    const h1 = document.querySelector("h1")?.innerText?.trim();
    const desc = document.querySelector("meta[name='description']")?.getAttribute("content");
    let summary = `页面标题: ${document.title}`;
    if (h1) summary += `\nH1: ${h1}`;
    if (desc) summary += `\n描述: ${desc}`;
    return summary + "\n\n可交互元素:\n" + [...new Set(elements)].slice(0, 40).join("\n");
  });
}

// ─── 3. callLLM ──────────────────────────────────────────────────────

/**
 * 调用 LLM（直接用 fetch 避免 SDK User-Agent 被 WAF 拦截）
 * 注意：策略引擎内部有自己的 callLLM，这里保留给 mergeIntoFeatureMap 使用
 */
async function callLLM(messages: Array<{role: string; content: string}>, maxTokens = 300): Promise<string | null> {
  const { apiKey, baseURL, model } = getLLMConfig();

  if (!apiKey) {
    console.error("LLM API key is not configured");
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60_000);

  try {
    traceLLM("explore.mergeFeatureMap.request", { baseURL, model, maxTokens, messages });
    const resp = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.3 }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error("LLM API error:", resp.status, errText.slice(0, 200));
      traceLLM("explore.mergeFeatureMap.error", { status: resp.status, body: errText.slice(0, 1000) });
      return null;
    }

    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content || null;
    traceLLM("explore.mergeFeatureMap.response", { content });
    return content;
  } catch (err) {
    console.error("LLM fetch error:", (err as Error).message);
    traceLLM("explore.mergeFeatureMap.exception", { message: (err as Error).message });
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ─── 4. mergeIntoFeatureMap（蚂蚁巢增量地图）──────────────────────────

/**
 * 增量更新功能地图 — "蚂蚁巢"模式
 * 每轮探索后，把本轮发现的内容合并到现有地图中
 */
async function mergeIntoFeatureMap(
  currentMap: FeatureNode | null,
  roundObservation: string,
  pageTitle: string,
  pageUrl: string
): Promise<FeatureNode> {
  const currentMapJson = currentMap
    ? JSON.stringify(currentMap, null, 2)
    : '{"name": "未知产品", "children": []}';

  const content = await callLLM([
    {
      role: "system",
      content: `你是一个增量更新功能地图的工具。你会收到：
1. 当前的功能地图 JSON（可能为空或已有部分内容）
2. 本轮探索观察到的新信息

你的任务是将新观察到的内容**合并**到现有地图中：
- 如果观察到新的功能/模块，添加到地图中对应位置
- 如果观察到已有功能的更多细节，补充到已有节点的 children 中
- 如果没有新信息，返回原地图不变
- 不要删除地图中已有的内容
- 不要编造观察中没有提到的功能
- 产品名从页面标题中提取

返回更新后的完整 JSON（不要 markdown 包裹）：
{
  "name": "产品名",
  "description": "产品描述",
  "children": [
    { "name": "功能名", "description": "功能描述", "children": [...] }
  ]
 }`,
    },
    {
      role: "user",
      content: `当前功能地图:\n${currentMapJson}\n\n本轮观察（页面: ${pageTitle}, URL: ${pageUrl}）:\n${roundObservation}\n\n请合并新发现到地图中。`,
    },
  ], 800);

  if (!content) {
    return currentMap || { name: "未知产品", children: [] };
  }

  try {
    const jsonStr = content.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr) as FeatureNode;
  } catch {
    return currentMap || { name: "未知产品", children: [] };
  }
}

// ─── 5. executeAction ────────────────────────────────────────────────

/**
 * 在浏览器中执行 LLM/策略引擎 决定的操作
 */
async function executeAction(page: Page, action: ExploreAction): Promise<void> {
  switch (action.type) {
    case "click":
      if (action.coordinates) {
        await page.mouse.click(action.coordinates[0], action.coordinates[1]);
      } else if (action.target) {
        try {
          await page.click(action.target, { timeout: 5000 });
        } catch {
          const el = page.getByText(action.target, { exact: false }).first();
          await el.click({ timeout: 5000 });
        }
      }
      break;
    case "scroll":
      await page.mouse.wheel(0, 400);
      break;
    case "navigate":
      if (action.url) {
        await page.goto(action.url, { waitUntil: "networkidle", timeout: 20000 });
      }
      break;
    case "hover":
      if (action.coordinates) {
        await page.mouse.move(action.coordinates[0], action.coordinates[1]);
      } else if (action.target) {
        try {
          await page.hover(action.target, { timeout: 5000 });
        } catch {
          const el = page.getByText(action.target, { exact: false }).first();
          await el.hover({ timeout: 5000 });
        }
      }
      break;
  }
}

// ─── 6. handleComputerUse (Computer Use 模式 SSE stream) ────────────

/**
 * Computer Use 模式入口 — 窗口截图 + 策略引擎决策 + AppleScript 后台执行
 * 集成 UIElementRegistry：已知页面跳过LLM，未知页面调LLM Vision
 * 支持停止探索（cancel 回调）、跨轮次复用（registry.load）
 */
async function handleComputerUse(
  appIdentifier: string,
  options: {
    targetMenu?: string;
    existingFeatureMap?: FeatureNode | null;
    exploreMode?: ExploreRunMode;
    maxPages?: number;
  } = {}
) {
  const encoder = new TextEncoder();
  const {
    targetMenu,
    existingFeatureMap,
    exploreMode = targetMenu ? "targeted" : "wander",
    maxPages = DEFAULT_MAX_PAGES,
  } = options;
  
  // 从路径提取应用名
  let appName = appIdentifier
    .replace(/^\/Applications\//, "")
    .replace(/\.app$/, "")
    .split("/")
    .pop() || appIdentifier;

  // 推断完整应用路径
  let appPath = appIdentifier;
  if (!appIdentifier.includes("/") && !appIdentifier.endsWith(".app")) {
    appPath = `/Applications/${appIdentifier}.app`;
  } else if (!appIdentifier.startsWith("/") && appIdentifier.endsWith(".app")) {
    appPath = `/Applications/${appIdentifier}`;
  }

  // 初始化 registry 和策略引擎（跨轮次复用：load 已有数据）
  const registry = new UIElementRegistry();
  await registry.load(appName);
  if (registry.pageCount > 0) {
    console.log(`[ComputerUse] Registry 已加载 ${appName}，共 ${registry.pageCount} 个已知页面`);
  } else {
    console.log(`[ComputerUse] Registry 无缓存数据，本次为首次探索 ${appName}`);
  }
  const strategyEngine = new ExploreStrategyEngine(registry, "computer");

  // 当前窗口 bounds（由 takeWindowScreenshot 更新）
  let currentWindowBounds: WindowInfo["bounds"] | undefined;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      // 停止探索标志
      let stopped = false;

      try {
        send("status", { message: `正在打开应用 ${appPath}...`, round: 0 });

        // 打开应用（不抢焦点）
        await openApp(appPath);

        // 等待应用完全启动
        await new Promise(resolve => setTimeout(resolve, 3000));

        // 如果指定了 targetMenu，在系统提示中追加指引
        if (targetMenu) {
          console.log(`[ComputerUse] targetMenu: ${targetMenu}，将优先探索该菜单`);
        }

        let liveFeatureMap: FeatureNode | null = existingFeatureMap || null;
        if (liveFeatureMap) {
          console.log(`[ComputerUse] 使用已有 featureMap 作为基础，已有 ${countFeatureNodes(liveFeatureMap)} 个节点`);
        }
        const discoveredFeatures: string[] = [];
        const steps: ComputerExploreStep[] = [];
        const visitedPageFingerprints = new Set<string>();
        const visitedFeatureLabels = new Set<string>();
        let targetHomeFingerprint: string | null = null;
        let targetEntered = !targetMenu || exploreMode !== "targeted";
        let pendingReturnToTargetHome = false;
        let firstTargetPage = true;

        for (let round = 1; round <= MAX_ROUNDS; round++) {
          if (stopped) {
            send("status", { message: "探索已停止", round });
            break;
          }

          send("status", { message: `第 ${round}/${MAX_ROUNDS} 轮截图分析...`, round });

          // 窗口级截图（替代全屏截图）
          const screenshotResult = await takeWindowScreenshot(appName);
          if (!screenshotResult) {
            send("status", { message: `第 ${round} 轮截图失败，跳过`, round });
            continue;
          }
          const { buffer: screenshotBuffer, windowBounds } = screenshotResult;
          const screenshotBase64 = screenshotBuffer.toString("base64");

          // 更新窗口 bounds 供后续操作使用
          currentWindowBounds = windowBounds;

          // ── 策略引擎决策（替代原来的 analyzeScreenWithVision）──
          const strategyResult = await strategyEngine.decideNextAction({
            screenshotBuffer,
            appName,
            discoveredFeatures,
            currentRound: round,
            maxRounds: MAX_ROUNDS,
            targetMenu,
            windowBounds,
            visitedFeatureLabels: exploreMode === "wander" ? visitedFeatureLabels : undefined,
          });

          if (!strategyResult) {
            send("status", { message: `第 ${round} 轮策略分析失败，跳过`, round });
            continue;
          }

          const { action, source, isNewPage, pageFingerprint } = strategyResult;
          const computerAction = action as ComputerAction;
          const pageWasNew = !visitedPageFingerprints.has(pageFingerprint);
          visitedPageFingerprints.add(pageFingerprint);

          if (visitedPageFingerprints.size >= Math.max(1, Number(maxPages))) {
            send("status", { message: `已探索 ${visitedPageFingerprints.size} 个界面，达到上限 ${maxPages}，停止探索`, round });
            break;
          }

          if (exploreMode === "targeted" && targetMenu) {
            if (!targetEntered) {
              send("status", { message: `正在进入「${targetMenu}」模块...`, round });
            } else if (!targetHomeFingerprint) {
              targetHomeFingerprint = pageFingerprint;
              firstTargetPage = false;
              send("status", { message: `已定位「${targetMenu}」模块首页，开始逐个访问子功能`, round });
            } else if (pageFingerprint === targetHomeFingerprint) {
              pendingReturnToTargetHome = false;
              firstTargetPage = false;
            } else if (pageWasNew && !firstTargetPage) {
              pendingReturnToTargetHome = true;
            }
          }

          // 发送 registry 事件
          if (source === "registry") {
            send("registry_hit", {
              round,
              pageFingerprint,
              elementCount: registry.getPageElements(pageFingerprint).length,
              unclickedCount: registry.getUnclickedElements(pageFingerprint).length,
              source: "registry",
            });
          } else if (isNewPage) {
            send("registry_miss", {
              round,
              pageFingerprint,
              source: "llm",
            });
          }

          // 保存 windowBounds 到 registry
          if (currentWindowBounds && (currentWindowBounds.width > 0) && pageFingerprint) {
            registry.updatePageWindowBounds(pageFingerprint, currentWindowBounds);
          }

          const step: ComputerExploreStep = {
            round,
            screenshot: screenshotBase64,
            analysis: computerAction.reason,
            action: computerAction,
          };
          steps.push(step);

          // 发送截图事件
          send("screenshot", {
            round,
            image: screenshotBase64,
            url: `computer-use://${appName}`,
            title: `${appName} - 第${round}轮`,
          });

          // 记录发现的功能
          discoveredFeatures.push(computerAction.reason);

          // 蚂蚁巢：增量更新功能地图
          liveFeatureMap = await mergeIntoFeatureMap(
            liveFeatureMap,
            computerAction.reason,
            appName,
            `computer-use://${appName}`
          );

          send("feature_map_update", {
            round,
            featureMap: liveFeatureMap,
          });

          // 如果决定 done，结束探索
          if (computerAction.type === "done") {
            send("status", { message: "探索完成", round });
            break;
          }

          // ── 操作前：计算当前截图的 pHash（用于操作后验证页面变化）──
          const preActionPhash = await PerceptualHasher.computePhash(screenshotBuffer);

          const triedElementIds = new Set<string>();
          let attemptResult: StrategyResult | null = pendingReturnToTargetHome
            ? strategyEngine.buildBackAction(pageFingerprint, `已进入子页面，返回「${targetMenu}」模块首页继续探索其他功能`)
            : strategyResult;
          let changed = false;

          for (let attempt = 1; attempt <= 6 && attemptResult; attempt++) {
            const attemptAction = attemptResult.action as ComputerAction;
            const targetElementId = attemptResult.targetElementId;
            if (targetElementId) triedElementIds.add(targetElementId);

            console.log(
              `[ComputerUse] round=${round} attempt=${attempt} action=${attemptAction.type} coords=${attemptAction.coordinates?.join(",") ?? "-"} targetElement=${targetElementId ?? "-"} reason=${attemptAction.reason.slice(0, 120)}`
            );
            send("status", { message: `第 ${round} 轮尝试: ${attemptAction.reason.slice(0, 40)}...`, round });
            await executeComputerAction(attemptAction, appName, currentWindowBounds);

            const shouldVerify =
              attemptAction.type === "click" ||
              attemptAction.type === "double_click" ||
              attemptAction.type === "right_click" ||
              attemptAction.type === "type" ||
              attemptAction.type === "keypress";

            if (!shouldVerify) {
              if (targetElementId) registry.markClicked(targetElementId);
              break;
            }

            let verifyResult = await verifyPageChanged(appName, preActionPhash);

            if (!verifyResult.changed && shouldTryForegroundFallback(attemptAction)) {
              console.log(`[ComputerUse] 后台动作未产生变化，短暂前台重试: action=${attemptAction.type}`);
              send("status", { message: `后台操作未生效，短暂前台重试: ${attemptAction.reason.slice(0, 32)}...`, round });
              await executeComputerAction(attemptAction, appName, currentWindowBounds, {
                foregroundFallback: true,
              });
              verifyResult = await verifyPageChanged(appName, preActionPhash);
            }

            if (verifyResult.changed) {
              changed = true;
              if (targetElementId) {
                registry.markClicked(targetElementId, verifyResult.newPhash);
                if (exploreMode === "wander") {
                  const featureKey = strategyEngine.getFeatureKeyForElement(targetElementId);
                  if (featureKey) visitedFeatureLabels.add(featureKey);
                }
              }
              if (exploreMode === "targeted" && targetMenu && !targetEntered) {
                targetEntered = true;
                send("status", { message: `已进入「${targetMenu}」模块，下一轮读取模块内功能`, round });
              }
              console.log(`[ComputerUse] 第${round}轮第${attempt}次尝试后页面变化`);
              break;
            }

            if (targetElementId) {
              const retryCount = registry.incrementRetryCount(targetElementId, 1);
              console.log(`[ComputerUse] 第${round}轮第${attempt}次尝试无变化，跳过元素 retry=${retryCount}`);
            } else {
              console.log(`[ComputerUse] 第${round}轮第${attempt}次尝试无变化，且未匹配 registry 元素`);
            }

            attemptResult = await strategyEngine.buildNextCachedAction(
              pageFingerprint,
              {
                screenshotBuffer,
                appName,
                discoveredFeatures,
                currentRound: round,
                maxRounds: MAX_ROUNDS,
                targetMenu,
                windowBounds: currentWindowBounds,
                visitedFeatureLabels: exploreMode === "wander" ? visitedFeatureLabels : undefined,
              },
              triedElementIds
            );
          }

          if (!changed) {
            send("status", { message: `第 ${round} 轮当前界面可尝试入口未产生页面变化，进入下一轮识别...`, round });
          }

          // 保存 registry
          await registry.save();
        }

        // 最终保存 registry
        await registry.save();

        // 发送最终结果
        send("result", {
          featureMap: liveFeatureMap || { name: appName, description: "探索完成", children: [] },
          steps: steps.length,
        });
      } catch (err) {
        const error = buildExploreError(err);
        console.error("Computer Use explore error:", error.detail);
        send("error", error);
      }

      controller.close();
    },

    // 前端断开连接时触发 — 保存 registry 并退出
    cancel() {
      console.log("[ComputerUse] 前端断开连接，保存 registry 并退出");
      registry.save().catch(err => {
        console.error("[ComputerUse] 保存 registry 失败:", err);
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
