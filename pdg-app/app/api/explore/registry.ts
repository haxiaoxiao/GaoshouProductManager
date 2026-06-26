/**
 * UIElementRegistry + PageFingerprinter + PerceptualHasher
 *
 * UI元素记录系统：记录探索过程中遇到的每个UI元素，持久化存储
 * 页面指纹识别：browser模式用DOM结构签名，computer模式用pHash预筛+元素集合匹配
 * 截图感知哈希：computer模式用pHash快速判断页面是否已知，跳过Vision LLM
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// ─── 接口定义 ──────────────────────────────────────────────────────

export interface UIElement {
  id: string; // 唯一标识，格式：{appName}_{pageHash}_{index}
  type: "button" | "input" | "menu" | "dialog" | "link" | "tab" | "icon" | "other";
  label: string; // 元素文本描述
  coordinates: [number, number]; // 像素坐标 [x, y]
  coordinateSpace?: { width: number; height: number }; // 记录坐标时的窗口尺寸，用于缩放换算
  selector?: string; // CSS 选择器（browser 模式）
  screenshot_hash: string; // 所属页面的结构指纹
  parent_context: string; // 所属页面 URL 或 appName
  appName?: string; // 应用名
  pageUrl?: string; // 页面 URL
  clicked: boolean; // 是否已点击探索过
  clickResult?: string; // 点击后跳转到的页面指纹
  retryCount?: number; // 点击后页面未变化时的重试次数（最多2次）
  createdAt: number; // 创建时间戳
}

export interface PageRecord {
  fingerprint: string; // 页面结构指纹
  elements: UIElement[]; // 该页面的所有元素
  pageTitle: string; // 页面标题
  pageUrl: string; // 页面 URL
  appName?: string; // 应用名
  phash?: string; // computer 模式的感知哈希值（16位十六进制，64 bit）
  windowBounds?: { x: number; y: number; width: number; height: number }; // 截图时的窗口位置（调试用）
  visitedAt: number; // 最后访问时间
}

// registry 文件结构
interface RegistryData {
  appName: string;
  pages: Record<string, PageRecord>; // key = fingerprint
  updatedAt: number;
}

// ─── UIElementRegistry 类 ───────────────────────────────────────────

export class UIElementRegistry {
  private dataDir = "/tmp/pdg_registry";
  private appName = "";
  private data: RegistryData | null = null;
  private dirty = false; // 是否有未保存的修改

  /**
   * 加载指定应用的注册表（从 JSON 文件）
   */
  async load(appName: string): Promise<void> {
    this.appName = appName;
    const filePath = this.getFilePath();

    if (existsSync(filePath)) {
      try {
        const raw = readFileSync(filePath, "utf-8");
        this.data = JSON.parse(raw) as RegistryData;
        console.log(`[registry] Loaded ${Object.keys(this.data.pages).length} pages for ${appName}`);
      } catch {
        console.warn(`[registry] Failed to parse ${filePath}, starting fresh`);
        this.data = { appName, pages: {}, updatedAt: Date.now() };
      }
    } else {
      this.data = { appName, pages: {}, updatedAt: Date.now() };
    }
    this.dirty = false;
  }

  /**
   * 保存到 JSON 文件
   */
  async save(): Promise<void> {
    if (!this.data || !this.dirty) return;

    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    this.data.updatedAt = Date.now();

    const filePath = this.getFilePath();
    writeFileSync(filePath, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    this.dirty = false;
  }

  /**
   * 查找页面（按指纹）
   */
  findPage(fingerprint: string): PageRecord | null {
    if (!this.data) return null;
    return this.data.pages[fingerprint] || null;
  }

  /**
   * 获取已知页面数量
   */
  get pageCount(): number {
    if (!this.data) return 0;
    return Object.keys(this.data.pages).length;
  }

  /**
   * 添加元素（自动去重：相同 label + 坐标附近 + 同一页面）
   */
  addElement(
    pageFingerprint: string,
    element: Omit<UIElement, "id" | "createdAt">
  ): UIElement {
    if (!this.data) throw new Error("Registry not loaded");

    // 确保页面记录存在
    if (!this.data.pages[pageFingerprint]) {
      this.data.pages[pageFingerprint] = {
        fingerprint: pageFingerprint,
        elements: [],
        pageTitle: element.pageUrl || element.appName || "unknown",
        pageUrl: element.pageUrl || "",
        appName: element.appName,
        visitedAt: Date.now(),
      };
    }

    const page = this.data.pages[pageFingerprint];

    // 去重检查
    const existing = page.elements.find((e) => this.isDuplicate(e, element));
    if (existing) {
      // 更新坐标（可能微调）
      if (element.coordinates) {
        existing.coordinates = element.coordinates;
      }
      existing.coordinateSpace = element.coordinateSpace;
      this.dirty = true;
      return existing;
    }

    // 生成新元素
    const newElement: UIElement = {
      ...element,
      id: `${this.appName}_${pageFingerprint}_${page.elements.length}`,
      createdAt: Date.now(),
    };

    page.elements.push(newElement);
    page.visitedAt = Date.now();
    this.dirty = true;
    return newElement;
  }

  /**
   * 标记元素为已点击
   */
  markClicked(elementId: string, resultFingerprint?: string): void {
    if (!this.data) return;

    for (const page of Object.values(this.data.pages)) {
      const el = page.elements.find((e) => e.id === elementId);
      if (el) {
        el.clicked = true;
        if (resultFingerprint) {
          el.clickResult = resultFingerprint;
        }
        this.dirty = true;
        return;
      }
    }
  }

  /**
   * 增加元素的重试计数（点击后页面未变化时调用）
   * 返回更新后的重试次数。超过 MAX_RETRY 则自动标记为 clicked（跳过该元素）
   */
  incrementRetryCount(elementId: string, maxRetry = 2): number {
    if (!this.data) return 0;

    for (const page of Object.values(this.data.pages)) {
      const el = page.elements.find((e) => e.id === elementId);
      if (el) {
        el.retryCount = (el.retryCount || 0) + 1;
        if (el.retryCount >= maxRetry) {
          // 重试次数达到上限，标记为已点击（跳过）
          el.clicked = true;
          el.clickResult = "click_no_change";
          console.log(`[registry] 元素 "${el.label}" 重试${el.retryCount}次后页面仍未变化，标记为已点击（跳过）`);
        }
        this.dirty = true;
        return el.retryCount;
      }
    }
    return 0;
  }

  /**
   * 获取页面中未点击的元素
   */
  getUnclickedElements(pageFingerprint: string): UIElement[] {
    if (!this.data) return [];
    const page = this.data.pages[pageFingerprint];
    if (!page) return [];
    return page.elements.filter((e) => !e.clicked);
  }

  /**
   * 获取指定应用的所有页面
   */
  getAllPages(): PageRecord[] {
    if (!this.data) return [];
    return Object.values(this.data.pages);
  }

  /**
   * 获取指定页面的元素
   */
  getPageElements(pageFingerprint: string): UIElement[] {
    if (!this.data) return [];
    const page = this.data.pages[pageFingerprint];
    return page?.elements || [];
  }

  /**
   * 查找元素 by ID
   */
  findElement(elementId: string): UIElement | null {
    if (!this.data) return null;
    for (const page of Object.values(this.data.pages)) {
      const el = page.elements.find((e) => e.id === elementId);
      if (el) return el;
    }
    return null;
  }

  /**
   * 获取元素，并根据当前窗口尺寸将相对坐标换算到当前窗口。
   * 窗口移动不会影响坐标；窗口缩放时按宽高比例换算。
   */
  getElementForBounds(
    elementId: string,
    currentBounds?: { width: number; height: number }
  ): UIElement | null {
    const element = this.findElement(elementId);
    if (!element) return null;

    const space = element.coordinateSpace;
    if (
      !currentBounds ||
      !space ||
      space.width <= 0 ||
      space.height <= 0 ||
      currentBounds.width <= 0 ||
      currentBounds.height <= 0
    ) {
      return element;
    }

    return {
      ...element,
      coordinates: [
        Math.round((element.coordinates[0] * currentBounds.width) / space.width),
        Math.round((element.coordinates[1] * currentBounds.height) / space.height),
      ],
    };
  }

  /**
   * 删除元素
   */
  deleteElement(elementId: string): boolean {
    if (!this.data) return false;

    for (const page of Object.values(this.data.pages)) {
      const idx = page.elements.findIndex((e) => e.id === elementId);
      if (idx >= 0) {
        page.elements.splice(idx, 1);
        this.dirty = true;
        return true;
      }
    }
    return false;
  }

  /**
   * 更新页面标题和URL
   */
  updatePageMeta(pageFingerprint: string, title: string, url: string): void {
    if (!this.data) return;
    const page = this.data.pages[pageFingerprint];
    if (page) {
      page.pageTitle = title;
      page.pageUrl = url;
      page.visitedAt = Date.now();
      this.dirty = true;
    }
  }

  /**
   * 更新页面的 pHash 值
   */
  updatePagePhash(fingerprint: string, phash: string): void {
    if (!this.data) return;
    const page = this.data.pages[fingerprint];
    if (page) {
      page.phash = phash;
      this.dirty = true;
    }
  }

  /**
   * 更新页面的窗口位置（调试用）
   */
  updatePageWindowBounds(
    fingerprint: string,
    bounds: { x: number; y: number; width: number; height: number }
  ): void {
    if (!this.data) return;
    const page = this.data.pages[fingerprint];
    if (page) {
      page.windowBounds = bounds;
      this.dirty = true;
    }
  }

  /**
   * 根据 pHash 查找匹配的页面（汉明距离 ≤ threshold）
   * 遍历所有页面，找汉明距离最小且 ≤ threshold 的页面
   */
  findPageByPhash(phash: string, threshold = 10): PageRecord | null {
    if (!this.data) return null;

    let bestMatch: PageRecord | null = null;
    let bestDistance = Infinity;

    for (const page of Object.values(this.data.pages)) {
      if (!page.phash) continue;
      const distance = PerceptualHasher.hammingDistance(phash, page.phash);
      if (distance <= threshold && distance < bestDistance) {
        bestDistance = distance;
        bestMatch = page;
      }
    }

    if (bestMatch) {
      console.log(`[registry] pHash match: distance=${bestDistance}, page="${bestMatch.pageTitle}"`);
    }
    return bestMatch;
  }

  /**
   * 去重逻辑：相同 label + 坐标距离 < 30px + 同一页面 → 视为同一元素
   */
  private isDuplicate(
    existing: UIElement,
    newElement: Omit<UIElement, "id" | "createdAt">
  ): boolean {
    // label 相同（忽略大小写和空格）
    const existingLabel = existing.label.trim().toLowerCase();
    const newLabel = newElement.label.trim().toLowerCase();
    if (existingLabel !== newLabel) return false;

    // 同一页面
    if (existing.screenshot_hash !== newElement.screenshot_hash) return false;

    // 坐标距离 < 30px
    if (existing.coordinates && newElement.coordinates) {
      const dx = existing.coordinates[0] - newElement.coordinates[0];
      const dy = existing.coordinates[1] - newElement.coordinates[1];
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 30) return false;
    }

    return true;
  }

  private getFilePath(): string {
    const safeName = this.appName.replace(/[^a-zA-Z0-9_-]/g, "_");
    return join(this.dataDir, `${safeName}.json`);
  }
}

// ─── PageFingerprinter 类 ───────────────────────────────────────────

export class PageFingerprinter {
  /**
   * browser 模式：DOM 结构签名
   * 提取关键元素（nav, h1, button, a）的 tag + class(前20字符) + text(前30字符)
   * 拼接后做 SHA-256 hash 的前 16 位
   */
  static computeDOMFingerprint(domElements: string): string {
    // 从 extractPageElements 的输出中提取结构性信息
    // 格式如："页面标题: xxx\nH1: xxx\n\n可交互元素:\n[链接] xxx\n[按钮] xxx"
    const lines = domElements.split("\n");
    const structuralParts: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // 提取元素类型和文本（忽略动态数字和URL中的查询参数）
      const sanitized = this.sanitizeLabel(trimmed);
      if (sanitized.length > 2) {
        structuralParts.push(sanitized);
      }
    }

    // 只取结构性的关键部分（前30个元素足够识别页面）
    const key = structuralParts.slice(0, 30).join("|");
    return createHash("sha256").update(key).digest("hex").substring(0, 16);
  }

  /**
   * computer 模式：元素集合指纹
   * 将识别到的元素（label 去动态内容后）排序拼接，做 SHA-256 hash 前 16 位
   */
  static computeElementSetFingerprint(
    elements: { label: string; type: string }[]
  ): string {
    const sanitizedLabels = elements
      .map((e) => this.sanitizeLabel(e.label))
      .filter((l) => l.length > 0)
      .sort();

    const key = sanitizedLabels.join("|");
    return createHash("sha256").update(key).digest("hex").substring(0, 16);
  }

  /**
   * computer 模式：元素集合匹配
   * 比对当前识别到的元素集合与 registry 中已有页面的元素集合
   * 重叠率 = 交集/并集，超过阈值（默认 60%）判定为已知页面
   */
  static matchElementSet(
    currentElements: { label: string; type: string }[],
    recordedPages: PageRecord[],
    threshold = 0.6
  ): PageRecord | null {
    if (currentElements.length === 0 || recordedPages.length === 0) return null;

    // 清洗当前元素标签
    const currentLabels = new Set(
      currentElements.map((e) => this.sanitizeLabel(e.label)).filter((l) => l.length > 0)
    );

    if (currentLabels.size === 0) return null;

    let bestMatch: PageRecord | null = null;
    let bestScore = 0;

    for (const page of recordedPages) {
      // 先按元素数量粗筛（差距过大跳过）
      const pageElementCount = page.elements.length;
      if (
        pageElementCount < currentLabels.size * 0.3 ||
        pageElementCount > currentLabels.size * 3
      ) {
        continue;
      }

      const recordedLabels = new Set(
        page.elements.map((e) => this.sanitizeLabel(e.label)).filter((l) => l.length > 0)
      );

      // 计算 Jaccard 重叠率
      let intersection = 0;
      for (const label of currentLabels) {
        if (recordedLabels.has(label)) intersection++;
      }

      const union = new Set([...currentLabels, ...recordedLabels]).size;
      const score = union > 0 ? intersection / union : 0;

      if (score > bestScore) {
        bestScore = score;
        bestMatch = page;
      }
    }

    return bestScore >= threshold ? bestMatch : null;
  }

  /**
   * 清洗动态内容：移除数字、时间格式、未读数等
   * 保留结构性文本，去除易变的数值信息
   */
  static sanitizeLabel(label: string): string {
    return label
      .replace(/\(\d+\)/g, "") // 移除括号中的数字，如 (3), (12)
      .replace(/\[\d+\]/g, "") // 移除方括号中的数字
      .replace(/\d{1,2}:\d{2}/g, "") // 移除时间格式
      .replace(/\d{4}-\d{2}-\d{2}/g, "") // 移除日期格式
      .replace(/\d+/g, "") // 移除剩余的纯数字
      .replace(/\s+/g, " ") // 合并空格
      .trim()
      .toLowerCase();
  }
}

// ─── PerceptualHasher 类 ───────────────────────────────────────────

/**
 * 截图感知哈希（pHash）
 * 使用 DCT（离散余弦变换）计算截图的结构指纹
 * 对微小视觉变化鲁棒（时间戳、光标位置），对结构变化敏感（页面切换、弹窗）
 */
export class PerceptualHasher {
  /**
   * 计算截图的感知哈希（pHash）
   * 算法：缩放到 32×32 灰度图 → DCT 变换 → 取 8×8 低频系数 → 64 bit 哈希
   * 返回 16 位十六进制字符串
   */
  static async computePhash(screenshotBuffer: Buffer): Promise<string> {
    const sharp = await getSharpModule();
    if (!sharp) {
      // fallback：用 buffer 的 SHA-256 前 16 位（不如 pHash 鲁棒，但保证不报错）
      return createHash("sha256").update(screenshotBuffer).digest("hex").substring(0, 16);
    }

    // 1. 缩放到 32×32 灰度图
    const { data, info } = await sharp(screenshotBuffer)
      .resize(32, 32, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 2. 构建灰度矩阵（32×32）
    const pixels = new Float64Array(32 * 32);
    for (let i = 0; i < 32 * 32; i++) {
      pixels[i] = data[i];
    }

    // 3. 对 32×32 矩阵做 DCT 变换
    const dct = this.dct2d(pixels, 32, 32);

    // 4. 取左上角 8×8 低频 DCT 系数
    const lowFreq = new Float64Array(64);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        lowFreq[row * 8 + col] = dct[row * 32 + col];
      }
    }

    // 5. 计算均值（排除 DC 分量 [0][0]，它代表整体亮度）
    let sum = 0;
    for (let i = 1; i < 64; i++) {
      sum += lowFreq[i];
    }
    const mean = sum / 63;

    // 6. 生成 64 bit 哈希：系数 >= 均值为 1，否则为 0
    // 使用两个 32 bit 整数避免 BigInt（TS target < ES2020）
    let hashHigh = 0; // 高 32 bit
    let hashLow = 0;  // 低 32 bit
    for (let i = 0; i < 32; i++) {
      if (lowFreq[i] >= mean) {
        hashHigh |= (1 << (31 - i));
      }
    }
    for (let i = 32; i < 64; i++) {
      if (lowFreq[i] >= mean) {
        hashLow |= (1 << (63 - i));
      }
    }

    // 转为 16 位十六进制字符串
    return (hashHigh >>> 0).toString(16).padStart(8, "0") +
           (hashLow >>> 0).toString(16).padStart(8, "0");
  }

  /**
   * 计算两个 pHash 的汉明距离
   * 距离越小表示两张截图越相似
   */
  static hammingDistance(phash1: string, phash2: string): number {
    // 将 16 位十六进制拆分为高 32 bit 和低 32 bit
    const high1 = parseInt(phash1.substring(0, 8), 16) >>> 0;
    const low1 = parseInt(phash1.substring(8, 16), 16) >>> 0;
    const high2 = parseInt(phash2.substring(0, 8), 16) >>> 0;
    const low2 = parseInt(phash2.substring(8, 16), 16) >>> 0;

    // XOR 后计算 1 的位数（popcount）
    const xorHigh = (high1 ^ high2) >>> 0;
    const xorLow = (low1 ^ low2) >>> 0;

    return this.popcount32(xorHigh) + this.popcount32(xorLow);
  }

  /**
   * 判断两个 pHash 是否匹配（汉明距离 ≤ threshold）
   */
  static isMatch(phash1: string, phash2: string, threshold = 10): boolean {
    return this.hammingDistance(phash1, phash2) <= threshold;
  }

  /**
   * 32 位整数的 popcount（计算二进制中 1 的位数）
   */
  private static popcount32(n: number): number {
    // Brian Kernighan 算法
    let count = 0;
    while (n !== 0) {
      n &= (n - 1) >>> 0;
      count++;
    }
    return count;
  }

  /**
   * 2D DCT（离散余弦变换）
   * 先对每行做 1D DCT，再对每列做 1D DCT
   */
  private static dct2d(data: Float64Array, rows: number, cols: number): Float64Array {
    const result = new Float64Array(rows * cols);

    // 先对每行做 1D DCT
    const rowDct = new Float64Array(rows * cols);
    for (let i = 0; i < rows; i++) {
      const row = new Float64Array(cols);
      for (let j = 0; j < cols; j++) {
        row[j] = data[i * cols + j];
      }
      const dctRow = this.dct1d(row);
      for (let j = 0; j < cols; j++) {
        rowDct[i * cols + j] = dctRow[j];
      }
    }

    // 再对每列做 1D DCT
    for (let j = 0; j < cols; j++) {
      const col = new Float64Array(rows);
      for (let i = 0; i < rows; i++) {
        col[i] = rowDct[i * cols + j];
      }
      const dctCol = this.dct1d(col);
      for (let i = 0; i < rows; i++) {
        result[i * cols + j] = dctCol[i];
      }
    }

    return result;
  }

  /**
   * 1D DCT-II 变换
   * X[k] = sum_n x[n] * cos(pi * (2n+1) * k / (2N))
   */
  private static dct1d(data: Float64Array): Float64Array {
    const N = data.length;
    const result = new Float64Array(N);

    for (let k = 0; k < N; k++) {
      let sum = 0;
      for (let n = 0; n < N; n++) {
        sum += data[n] * Math.cos((Math.PI * (2 * n + 1) * k) / (2 * N));
      }
      result[k] = sum;
    }

    return result;
  }
}

// ─── Sharp 模块动态加载 ────────────────────────────────────────────

let sharpModule: any = undefined;
async function getSharpModule(): Promise<any> {
  if (sharpModule !== undefined) return sharpModule;
  try {
    sharpModule = (await import("sharp")).default;
    return sharpModule;
  } catch {
    sharpModule = null;
    return null;
  }
}
