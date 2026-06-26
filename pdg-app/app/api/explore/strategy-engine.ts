/**
 * ExploreStrategyEngine — 探索策略引擎
 *
 * 替代"每轮都调 LLM"的循环，根据页面已知/未知状态决定操作策略：
 * - 已知页面 → 从 registry 取未点击元素直接执行，无需 LLM
 * - 未知页面 → 调 LLM 分析，结果写入 registry
 * - 歧义情况（全已点击等）→ LLM 辅助判断
 */

import { Page } from "playwright";
import {
  UIElementRegistry,
  PageFingerprinter,
  PerceptualHasher,
  UIElement,
  PageRecord,
} from "./registry";
import {
  ComputerAction,
  analyzeScreenWithVision,
} from "./computer-use";
import { getLLMConfig } from "@/lib/server/llm-config";
import { traceLLM } from "@/lib/server/llm-trace";

// ─── 类型定义 ──────────────────────────────────────────────────────

export type ExploreMode = "browser" | "computer";

export interface ExploreAction {
  type: "click" | "scroll" | "navigate" | "hover" | "done";
  target?: string;
  coordinates?: [number, number];
  url?: string;
  reason: string;
}

export interface StrategyResult {
  action: ExploreAction | ComputerAction;
  source: "registry" | "llm" | "registry_retry"; // 操作来源：registry_retry = 用存档坐标重试
  isNewPage: boolean; // 是否新发现的页面
  pageFingerprint: string; // 页面指纹
  elements?: UIElement[]; // 当前页面的元素（用于 route 层记录）
  targetElementId?: string; // 被操作的元素ID（用于 route 层更新 registry）
}

interface StrategyContext {
  // browser 模式
  page?: Page;
  pageElements?: string; // extractPageElements 的输出
  pageUrl?: string;
  pageTitle?: string;
  // computer 模式
  screenshotBuffer?: Buffer;
  appName?: string;
  windowBounds?: { x: number; y: number; width: number; height: number };
  // 通用
  discoveredFeatures: string[];
  currentRound: number;
  maxRounds: number;
  targetMenu?: string; // 用户指定要优先探索的菜单/区域
  visitedFeatureLabels?: Set<string>; // 闲逛模式中已访问过的功能标签
}

// ─── ExploreStrategyEngine 类 ───────────────────────────────────────

export class ExploreStrategyEngine {
  private registry: UIElementRegistry;
  private mode: ExploreMode;
  private lastPageFingerprint: string | null = null;
  private currentWindowBounds: StrategyContext["windowBounds"];

  constructor(registry: UIElementRegistry, mode: ExploreMode) {
    this.registry = registry;
    this.mode = mode;
  }

  /**
   * 核心方法：决定下一步操作
   */
  async decideNextAction(context: StrategyContext): Promise<StrategyResult | null> {
    this.currentWindowBounds = context.windowBounds;
    if (this.mode === "browser") {
      return this.decideBrowserAction(context);
    } else {
      return this.decideComputerAction(context);
    }
  }

  /**
   * 构造一个用存档坐标重试的操作（不截图、不调LLM）
   * route 层在操作后验证发现页面未变化时调用
   */
  buildRetryAction(
    elementId: string,
    pageFingerprint: string
  ): StrategyResult | null {
    const element = this.registry.findElement(elementId);
    const scaledElement = this.registry.getElementForBounds(elementId, this.currentWindowBounds);
    if (!element || !scaledElement?.coordinates) return null;

    console.log(
      `[strategy] registry_retry: retrying element "${element.label}" at [${scaledElement.coordinates}]`
    );

    const action: ComputerAction = {
      type: "click",
      coordinates: scaledElement.coordinates,
      reason: `重试点击 "${element.label}"（上次点击后页面未变化，用存档坐标重试）`,
    };

    return {
      action,
      source: "registry_retry",
      isNewPage: false,
      pageFingerprint,
      targetElementId: elementId,
    };
  }

  buildBackAction(pageFingerprint: string, reason: string): StrategyResult {
    return {
      action: {
        type: "keypress",
        key: "command-left",
        reason,
      },
      source: "registry",
      isNewPage: false,
      pageFingerprint,
    };
  }

  async buildNextCachedAction(
    pageFingerprint: string,
    context: StrategyContext,
    excludeElementIds: Set<string>
  ): Promise<StrategyResult | null> {
    this.currentWindowBounds = context.windowBounds;
    const page = this.registry.findPage(pageFingerprint);
    if (!page) return null;

    const candidates = this.registry
      .getUnclickedElements(pageFingerprint)
      .filter((element) => !excludeElementIds.has(element.id))
      .filter((element) => !context.visitedFeatureLabels?.has(this.featureKey(element)));

    if (candidates.length === 0) return null;

    const target = this.selectNextElement(candidates, context.targetMenu);
    const action = await this.actionForElement(target, page, context);

    return {
      action,
      source: "registry",
      isNewPage: false,
      pageFingerprint,
      elements: page.elements,
      targetElementId: target.id,
    };
  }

  /**
   * 获取上一次的页面指纹
   */
  getLastPageFingerprint(): string | null {
    return this.lastPageFingerprint;
  }

  // ─── browser 模式策略 ────────────────────────────────────────────

  private async decideBrowserAction(
    context: StrategyContext
  ): Promise<StrategyResult | null> {
    const { pageElements, pageUrl, pageTitle } = context;
    if (!pageElements) return null;

    // 1. 计算页面 DOM 指纹
    const fingerprint = PageFingerprinter.computeDOMFingerprint(pageElements);
    this.lastPageFingerprint = fingerprint;

    // 2. 查找 registry 中是否有该页面
    const existingPage = this.registry.findPage(fingerprint);

    if (existingPage) {
      // 已知页面
      return this.handleKnownPage(existingPage, fingerprint, context);
    } else {
      // 未知页面 → 调 LLM
      return this.handleUnknownBrowserPage(context, fingerprint);
    }
  }

  // ─── computer 模式策略 ───────────────────────────────────────────

  private async decideComputerAction(
    context: StrategyContext
  ): Promise<StrategyResult | null> {
    const { screenshotBuffer, appName } = context;
    if (!screenshotBuffer) return null;

    // 步骤 1：pHash 预筛 — 先算感知哈希，与 registry 中已有页面比对
    const phash = await PerceptualHasher.computePhash(screenshotBuffer);
    const matchedPage = this.registry.findPageByPhash(phash);

    if (matchedPage) {
      // pHash 命中 → 已知页面，完全不调 Vision LLM ✅
      console.log(`[strategy] phash_hit: page "${matchedPage.pageTitle}" (distance check passed)`);
      this.lastPageFingerprint = matchedPage.fingerprint;

      const unclicked = this.registry.getUnclickedElements(matchedPage.fingerprint);
      if (unclicked.length > 0) {
        // 有未点击元素 → 直接构造 click action
        return this.handleKnownComputerPage(matchedPage, matchedPage.fingerprint, context);
      } else {
        // 全部已点击 → 返回 scroll 或 done
        return this.handleComputerAmbiguity(context, matchedPage, matchedPage.fingerprint);
      }
    }

    // 步骤 2：pHash 未命中 → 未知页面，调 Vision LLM
    console.log(`[strategy] phash_miss: new screen, calling Vision LLM`);
    const visionResult = await analyzeScreenWithVision(
      screenshotBuffer,
      appName || "unknown",
      context.discoveredFeatures,
      context.currentRound,
      context.maxRounds,
      context.targetMenu
    );

    if (!visionResult) return null;

    // 从 Vision 结果中提取元素列表
    const identifiedElements = this.parseElementsFromVisionResult(visionResult);

    // 计算元素集合指纹（作为页面结构标识）
    const fingerprint = PageFingerprinter.computeElementSetFingerprint(identifiedElements);
    this.lastPageFingerprint = fingerprint;

    // 写入 registry（包含 phash 值）
    this.writeElementsToRegistry(fingerprint, identifiedElements, context);
    this.registry.updatePagePhash(fingerprint, phash);
    console.log(`[strategy] registry_write: new page (fingerprint=${fingerprint}, phash=${phash.substring(0, 8)}...)`);

    return {
      action: visionResult,
      source: "llm",
      isNewPage: true,
      pageFingerprint: fingerprint,
      elements: identifiedElements.map((e, i) => ({
        id: `${appName || "unknown"}_${fingerprint}_${i}`,
        type: e.type as UIElement["type"],
        label: e.label,
        coordinates: e.coordinates || [0, 0],
        screenshot_hash: fingerprint,
        parent_context: appName || "unknown",
        appName: appName,
        clicked: false,
        createdAt: Date.now(),
      })),
      targetElementId: this.findMatchingElementId(fingerprint, visionResult),
    };
  }

  // ─── 已知页面处理 ────────────────────────────────────────────────

  private handleKnownPage(
    pageRecord: PageRecord,
    fingerprint: string,
    context: StrategyContext
  ): StrategyResult {
    const unclicked = this.registry
      .getUnclickedElements(fingerprint)
      .filter((element) => !context.visitedFeatureLabels?.has(this.featureKey(element)));

    if (unclicked.length > 0) {
      // 有未点击元素 → 直接构造 click action
      const target = this.selectNextElement(unclicked, context.targetMenu);
      console.log(
        `[strategy] registry_hit: page "${pageRecord.pageTitle}", clicking unclicked element "${target.label}"`
      );

      this.registry.updatePageMeta(fingerprint, context.pageTitle || pageRecord.pageTitle, context.pageUrl || pageRecord.pageUrl);

      const action: ExploreAction = {
        type: "click",
        target: target.selector || target.label,
        coordinates: target.coordinates,
        reason: `已知页面 "${pageRecord.pageTitle}"，直接点击未探索元素 "${target.label}"（registry缓存）`,
      };

      return {
        action,
        source: "registry",
        isNewPage: false,
        pageFingerprint: fingerprint,
        elements: pageRecord.elements,
        targetElementId: target.id,
      };
    } else {
      // 全部已点击 → 调 LLM 判断（滚动/返回/done）
      console.log(
        `[strategy] registry_hit: page "${pageRecord.pageTitle}", all elements clicked, asking LLM`
      );
      return this.handleAmbiguity(context, pageRecord, fingerprint);
    }
  }

  private async handleKnownComputerPage(
    pageRecord: PageRecord,
    fingerprint: string,
    context: StrategyContext
  ): Promise<StrategyResult | null> {
    const unclicked = this.registry
      .getUnclickedElements(pageRecord.fingerprint)
      .filter((element) => !context.visitedFeatureLabels?.has(this.featureKey(element)));

    if (unclicked.length === 0) {
      return this.handleComputerAmbiguity(context, pageRecord, fingerprint);
    }

    // 有未点击元素 → 直接构造 click action（使用存档坐标，无需截图+LLM）
    const target = this.selectNextElement(unclicked, context.targetMenu);
    console.log(
      `[strategy] registry_hit: page "${pageRecord.pageTitle}", clicking unclicked element "${target.label}" at [${target.coordinates}]`
    );

    const action = this.actionForElementSync(target, pageRecord, context);

    return {
      action,
      source: "registry",
      isNewPage: false,
      pageFingerprint: fingerprint,
      elements: pageRecord.elements,
      targetElementId: target.id, // 返回被操作的元素ID
    };
  }

  /**
   * computer 模式歧义处理：已知页面但所有元素已点击
   * 不再只返回 scroll，而是调 Vision LLM 重新分析发现新元素
   */
  private async handleComputerAmbiguity(
    context: StrategyContext,
    pageRecord: PageRecord,
    fingerprint: string
  ): Promise<StrategyResult | null> {
    const { screenshotBuffer, appName, currentRound, maxRounds } = context;

    // 最后1轮 → 直接 done
    if (currentRound >= maxRounds) {
      return {
        action: {
          type: "done",
          reason: `已知页面 "${pageRecord.pageTitle}" 所有元素已探索，且已达最大轮次`,
        },
        source: "registry",
        isNewPage: false,
        pageFingerprint: fingerprint,
        elements: pageRecord.elements,
      };
    }

    // 已知页面全已点击 → 调 Vision LLM 重新分析（可能发现之前漏掉的元素）
    console.log(`[strategy] registry_hit_all_clicked: page "${pageRecord.pageTitle}", all clicked → re-analyze with Vision LLM`);
    
    if (!screenshotBuffer) return null;
    
    const visionResult = await analyzeScreenWithVision(
      screenshotBuffer,
      appName || "unknown",
      context.discoveredFeatures,
      currentRound,
      maxRounds,
      context.targetMenu
    );

    if (!visionResult) {
      // Vision LLM 失败 → fallback scroll
      return {
        action: {
          type: "scroll",
          direction: "down",
          reason: `已知页面 "${pageRecord.pageTitle}" Vision 分析失败，尝试滚动查看更多内容`,
        },
        source: "registry",
        isNewPage: false,
        pageFingerprint: fingerprint,
        elements: pageRecord.elements,
      };
    }

    // Vision LLM 返回了新的操作 → 更新 registry 中该页面的元素
    const newElements = this.parseElementsFromVisionResult(visionResult);
    if (newElements.length > 0) {
      this.writeElementsToRegistry(fingerprint, newElements, context);
      this.registry.updatePagePhash(fingerprint, pageRecord.phash || "");
      console.log(`[strategy] registry_update: added ${newElements.length} elements to existing page`);
    }

    return {
      action: visionResult,
      source: "llm",  // 标记为 llm 来源，确保功能地图更新
      isNewPage: false,
      pageFingerprint: fingerprint,
      elements: [...(pageRecord.elements || []), ...newElements.map((e, i) => ({
        id: `${appName || "unknown"}_${fingerprint}_${(pageRecord.elements?.length || 0) + i}`,
        type: e.type as UIElement["type"],
        label: e.label,
        coordinates: e.coordinates || [0, 0],
        coordinateSpace: context.windowBounds,
        screenshot_hash: fingerprint,
        parent_context: appName || "unknown",
        appName: appName,
        clicked: false,
        createdAt: Date.now(),
      }))],
      targetElementId: this.findMatchingElementId(fingerprint, visionResult),
    };
  }

  // ─── 未知页面处理 ────────────────────────────────────────────────

  private async handleUnknownBrowserPage(
    context: StrategyContext,
    fingerprint: string
  ): Promise<StrategyResult | null> {
    console.log(`[strategy] registry_miss: new page (fingerprint=${fingerprint}), calling LLM`);

    // 调用 LLM 文本分析
    const action = await analyzePageWithText(
      context.pageElements!,
      context.pageUrl || "",
      context.pageTitle || "",
      context.discoveredFeatures,
      context.currentRound,
      context.maxRounds
    );

    if (!action) return null;

    // 从 LLM 返回的 action 和 pageElements 中提取元素，写入 registry
    const elements = this.parseElementsFromBrowserResult(
      context.pageElements!,
      action
    );
    this.writeElementsToRegistry(fingerprint, elements, context);

    return {
      action,
      source: "llm",
      isNewPage: true,
      pageFingerprint: fingerprint,
      elements: elements.map((e, i) => ({
        id: `${context.pageUrl || "unknown"}_${fingerprint}_${i}`,
        type: e.type as UIElement["type"],
        label: e.label,
        coordinates: e.coordinates || [0, 0],
        coordinateSpace: context.windowBounds,
        screenshot_hash: fingerprint,
        parent_context: context.pageUrl || "unknown",
        pageUrl: context.pageUrl,
        clicked: false,
        createdAt: Date.now(),
      })),
    };
  }

  // ─── 歧义处理（全部已点击但探索未完成）──────────────────────────

  private handleAmbiguity(
    context: StrategyContext,
    pageRecord: PageRecord,
    fingerprint: string
  ): StrategyResult {
    // 全部已点击，让 LLM 决定下一步（滚动/返回/done）
    // 注意：这里不调 LLM（保持同步），返回 scroll 或 done
    // 后续如果需要更智能的判断，可以让 route 层调 LLM

    const { currentRound, maxRounds } = context;

    if (currentRound >= maxRounds - 1) {
      return {
        action: {
          type: "done",
          reason: `已知页面 "${pageRecord.pageTitle}" 所有元素已探索，且已达最大轮次`,
        },
        source: "registry",
        isNewPage: false,
        pageFingerprint: fingerprint,
      };
    }

    // 尝试滚动看是否有更多内容
    return {
      action: {
        type: "scroll",
        reason: `已知页面 "${pageRecord.pageTitle}" 所有元素已探索，尝试滚动查看更多内容`,
      },
      source: "registry",
      isNewPage: false,
      pageFingerprint: fingerprint,
    };
  }

  // ─── 元素解析辅助 ────────────────────────────────────────────────

  /**
   * 从 browser 模式的 pageElements 文本中解析元素
   */
  private parseElementsFromBrowserResult(
    pageElements: string,
    action: ExploreAction
  ): { label: string; type: string; coordinates?: [number, number] }[] {
    const elements: { label: string; type: string; coordinates?: [number, number] }[] = [];
    const lines = pageElements.split("\n");

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // 匹配 [链接], [按钮], [输入], [菜单] 等类型
      const typeMatch = trimmed.match(/^\[(链接|按钮|输入|菜单)\]\s*"?(.+?)"?\s*(?:→\s*(.+))?$/);
      if (typeMatch) {
        const typeMap: Record<string, string> = {
          "链接": "link",
          "按钮": "button",
          "输入": "input",
          "菜单": "menu",
        };
        const type = typeMap[typeMatch[1]] || "other";
        const label = typeMatch[2].trim();
        elements.push({ label, type });
      }
    }

    return elements;
  }

  /**
   * 从 computer 模式的 Vision 结果中解析元素
   * 优先从 visible_elements 数组中提取（包含坐标），
   * 如果没有则从 action.reason 中提取可见元素列表
   */
  private parseElementsFromVisionResult(
    action: ComputerAction
  ): { label: string; type: string; coordinates?: [number, number] }[] {
    const elements: { label: string; type: string; coordinates?: [number, number] }[] = [];

    // 优先：从 visible_elements 数组中提取（LLM 返回的元素列表，含坐标）
    const visionResult = action as any;
    if (visionResult.visible_elements && Array.isArray(visionResult.visible_elements)) {
      for (const el of visionResult.visible_elements) {
        if (el.label && el.coordinates && Array.isArray(el.coordinates) && el.coordinates.length === 2) {
          elements.push({
            label: el.label,
            type: el.type || "other",
            coordinates: el.coordinates as [number, number],
          });
        }
      }
      // 如果 visible_elements 有数据，直接返回，不再从 reason 中解析
      if (elements.length > 0) return elements;
    }

    // fallback：从 reason 字段中提取元素（格式："看到[具体元素]，点击[具体目标]以探索其功能"）
    const reason = action.reason;

    // 提取"看到"后面的元素列表
    const seeMatch = reason.match(/看到[：:]\s*(.+?)(?:[，,]|$)/);
    if (seeMatch) {
      const items = seeMatch[1].split(/[、;；]/);
      for (const item of items) {
        const trimmed = item.trim();
        if (trimmed.length > 0 && trimmed.length < 50) {
          let type = "other";
          if (/按钮/.test(trimmed)) type = "button";
          else if (/菜单/.test(trimmed)) type = "menu";
          else if (/输入|文本框/.test(trimmed)) type = "input";
          else if (/链接/.test(trimmed)) type = "link";

          elements.push({ label: trimmed, type });
        }
      }
    }

    // 把当前 action 的目标也加进去
    if (action.coordinates && action.type === "click") {
      const targetLabel = reason.match(/点击[：:]?\s*(.+?)(?:以|来|探索)/)?.[1]?.trim();
      if (targetLabel) {
        elements.push({
          label: targetLabel,
          type: "button",
          coordinates: action.coordinates,
        });
      }
    }

    return elements;
  }

  /**
   * 将元素写入 registry
   */
  private writeElementsToRegistry(
    fingerprint: string,
    elements: { label: string; type: string; coordinates?: [number, number] }[],
    context: StrategyContext
  ): void {
    for (const el of elements) {
      this.registry.addElement(fingerprint, {
        type: el.type as UIElement["type"],
        label: el.label,
        coordinates: el.coordinates || [0, 0],
        coordinateSpace: context.windowBounds,
        screenshot_hash: fingerprint,
        parent_context: context.pageUrl || context.appName || "unknown",
        appName: context.appName,
        pageUrl: context.pageUrl,
        clicked: false,
      });
    }
  }

  private actionForElementSync(
    element: UIElement,
    pageRecord: PageRecord,
    context: StrategyContext
  ): ComputerAction {
    const coordinates = this.scaleElementCoordinates(element, context.windowBounds);
    if (element.type === "input") {
      return {
        type: "type",
        coordinates,
        text: this.defaultInputForElement(element),
        submit: true,
        submitKey: "return",
        reason: `已知页面 "${pageRecord.pageTitle}"，在输入框 "${element.label}" 输入测试内容并提交（registry缓存）`,
      };
    }

    return {
      type: "click",
      coordinates,
      reason: `已知页面 "${pageRecord.pageTitle}"，直接点击未探索元素 "${element.label}"（pHash缓存，跳过LLM）`,
    };
  }

  private async actionForElement(
    element: UIElement,
    pageRecord: PageRecord,
    context: StrategyContext
  ): Promise<ComputerAction> {
    if (element.type !== "input") {
      return this.actionForElementSync(element, pageRecord, context);
    }

    const text = await generateInputValueForElement(element, pageRecord, context.targetMenu);
    return {
      type: "type",
      coordinates: this.scaleElementCoordinates(element, context.windowBounds),
      text: text || this.defaultInputForElement(element),
      submit: true,
      submitKey: "return",
      reason: `已知页面 "${pageRecord.pageTitle}"，在输入框 "${element.label}" 输入合适测试内容并提交（registry缓存）`,
    };
  }

  private defaultInputForElement(element: UIElement): string {
    const label = PageFingerprinter.sanitizeLabel(element.label);
    if (/搜索|search/.test(label)) return "AI 创作";
    if (/邮箱|email/.test(label)) return "test@example.com";
    if (/手机|电话|phone/.test(label)) return "13800138000";
    if (/标题|名称|name/.test(label)) return "测试标题";
    return "请帮我生成一个产品宣传文案";
  }

  private selectNextElement(elements: UIElement[], targetMenu?: string): UIElement {
    const actionable = elements.filter((element) => this.isActionableElement(element));
    const candidates = actionable.length > 0 ? actionable : elements;

    if (targetMenu) {
      const target = PageFingerprinter.sanitizeLabel(targetMenu);
      const exact = candidates.find((element) => PageFingerprinter.sanitizeLabel(element.label) === target);
      if (exact) return exact;

      const partial = candidates.find((element) => {
        const label = PageFingerprinter.sanitizeLabel(element.label);
        return label.includes(target) || target.includes(label);
      });
      if (partial) return partial;
    }

    return [...candidates].sort((a, b) => this.elementPriority(a) - this.elementPriority(b))[0];
  }

  getFeatureKeyForElement(elementId: string): string | null {
    const element = this.registry.findElement(elementId);
    return element ? this.featureKey(element) : null;
  }

  private featureKey(element: UIElement): string {
    return PageFingerprinter.sanitizeLabel(element.label);
  }

  private isActionableElement(element: UIElement): boolean {
    const label = PageFingerprinter.sanitizeLabel(element.label);
    const lowValuePatterns = [
      /^(jingleai|返回|后退|前进|窗口关闭|窗口最小化|窗口最大化)$/,
      /(头像|账号|用户菜单|用户头像|下拉|取消固定|状态|主人)/,
      /(任务记录|任务列表项|历史|消息气泡|文件变更|配置变更|复制|删除)/,
      /(麦克风|语音输入|发送|运行|附件|引用|提示词|模型选择|默认目录|执行模式)/,
    ];

    if (lowValuePatterns.some((pattern) => pattern.test(label))) return false;
    if (element.coordinates[1] < 85 && !/(ai|创作|视觉|数据|快应用|知识|技能)/i.test(label)) return false;

    return true;
  }

  private elementPriority(element: UIElement): number {
    const label = PageFingerprinter.sanitizeLabel(element.label);
    let score = 1000;

    if (element.type === "menu" || element.type === "tab") score -= 400;
    if (element.type === "button") score -= 180;
    if (/(ai|创作|视觉|数据分析|快应用|知识库|技能|自动化|浏览器|文件|格式转换|产品工作台)/i.test(label)) score -= 300;
    if (element.coordinates[0] < 180 && element.coordinates[1] >= 100) score -= 220;
    if (element.coordinates[0] >= 450 && element.coordinates[1] >= 520) score -= 80;

    score += Math.max(0, element.retryCount || 0) * 120;
    score += element.coordinates[1] / 100;

    return score;
  }

  private scaleElementCoordinates(
    element: UIElement,
    currentBounds?: StrategyContext["windowBounds"]
  ): [number, number] {
    if (
      !currentBounds ||
      !element.coordinateSpace ||
      element.coordinateSpace.width <= 0 ||
      element.coordinateSpace.height <= 0 ||
      currentBounds.width <= 0 ||
      currentBounds.height <= 0
    ) {
      return element.coordinates;
    }

    return [
      Math.round((element.coordinates[0] * currentBounds.width) / element.coordinateSpace.width),
      Math.round((element.coordinates[1] * currentBounds.height) / element.coordinateSpace.height),
    ];
  }

  private findMatchingElementId(fingerprint: string, action: ComputerAction): string | undefined {
    if (!action.coordinates) return undefined;

    const elements = this.registry.getPageElements(fingerprint);
    let best: { id: string; distance: number } | null = null;

    for (const element of elements) {
      const dx = element.coordinates[0] - action.coordinates[0];
      const dy = element.coordinates[1] - action.coordinates[1];
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance <= 40 && (!best || distance < best.distance)) {
        best = { id: element.id, distance };
      }
    }

    return best?.id;
  }
}

// ─── 复用的 LLM 调用（从 route.ts 移出）─────────────────────────────

/**
 * 调用 LLM（直接用 fetch 避免 SDK User-Agent 被 WAF 拦截）
 */
async function callLLM(
  messages: Array<{ role: string; content: string }>,
  maxTokens = 300
): Promise<string | null> {
  const { apiKey, baseURL, model } = getLLMConfig();

  if (!apiKey) {
    console.error("LLM API key is not configured");
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60_000);

  try {
    traceLLM("explore.browserStrategy.request", { baseURL, model, maxTokens, messages });
    const resp = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.3,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error("LLM API error:", resp.status, errText.slice(0, 200));
      traceLLM("explore.browserStrategy.error", { status: resp.status, body: errText.slice(0, 1000) });
      return null;
    }

    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content || null;
    traceLLM("explore.browserStrategy.response", { content });
    return content;
  } catch (err) {
    console.error("LLM fetch error:", (err as Error).message);
    traceLLM("explore.browserStrategy.exception", { message: (err as Error).message });
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 调用 LLM 文本分析页面元素，决定下一步操作
 * （从 route.ts 中移出的 analyzePageWithText）
 */
async function analyzePageWithText(
  pageElements: string,
  pageUrl: string,
  pageTitle: string,
  discoveredFeatures: string[],
  currentRound: number,
  maxRounds: number
): Promise<ExploreAction | null> {
  const discoveredStr =
    discoveredFeatures.length > 0
      ? `\n已发现的功能:\n${discoveredFeatures.map((f, i) => `${i + 1}. ${f}`).join("\n")}`
      : "\n尚未发现任何功能。";

  const systemPrompt = `你是一个产品分析专家，正在通过浏览器探索一个产品的功能。
你会收到当前页面的可交互元素列表（链接、按钮、输入框、菜单等）。
你的任务是：
1. 根据元素列表，列出当前页面实际存在的功能入口
2. 决定下一步要探索哪个功能（点击某个链接/按钮/菜单）
3. 当你认为已经充分了解产品的主要功能时，返回 "done"

关键约束：
- reason 中只能描述元素列表中实际出现的内容
- 禁止说"通常有"、"应该有"、"可能包含"等推测性描述
- reason 格式："当前页面有[列出实际元素]；选择点击[目标]探索该功能"
- 优先探索主导航菜单、核心功能入口
- 每轮选择一个最有探索价值的元素
- 避免重复探索已发现的功能
- 点击时使用元素的文本内容作为 target
- 这是第 ${currentRound}/${maxRounds} 轮，${currentRound >= maxRounds - 1 ? "请尽快总结并返回done" : "合理规划探索路径"}
${discoveredStr}

返回纯 JSON（不要 markdown 包裹）：
{
  "type": "click" | "scroll" | "navigate" | "done",
  "target": "要点击的元素文本（用于click，必须是元素列表中实际出现的文本）",
  "url": "完整URL（仅navigate时使用，必须是元素列表中实际出现的链接）",
  "reason": "当前页面有: [实际元素]; 选择: [操作目标及原因]"
}`;

  try {
    const content = await callLLM(
      [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `当前页面: ${pageTitle} (${pageUrl})\n\n${pageElements}\n\n请分析页面元素并决定下一步操作。`,
        },
      ],
      300
    );

    if (!content) return null;

    const jsonStr = content
      .replace(/```json?\n?/g, "")
      .replace(/```/g, "")
      .trim();
    return JSON.parse(jsonStr) as ExploreAction;
  } catch (err) {
    console.error("LLM analyze error:", (err as Error).message);
    return null;
  }
}

async function generateInputValueForElement(
  element: UIElement,
  pageRecord: PageRecord,
  targetMenu?: string
): Promise<string | null> {
  const prompt = `你正在探索一个产品功能界面，需要给输入框填入一段安全、通用、能触发功能的测试内容。

页面: ${pageRecord.pageTitle}
目标区域: ${targetMenu || "未指定"}
输入框: ${element.label}

要求：
- 只返回要输入的内容，不要解释
- 不要包含敏感信息、真实账号、违法内容
- 如果是搜索框，返回一个短查询词
- 如果是创作/对话/提示词输入框，返回一句中文任务描述
- 如果不确定，返回一句通用中文测试需求`;

  const content = await callLLM(
    [
      { role: "system", content: "你只返回输入框测试内容，不要返回 JSON 或解释。" },
      { role: "user", content: prompt },
    ],
    80
  );

  return content?.trim().replace(/^["“]|["”]$/g, "") || null;
}
