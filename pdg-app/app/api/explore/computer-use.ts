/**
 * Computer Use 模式 — 窗口级截图 + 后台鼠标键盘模拟 + LLM Vision
 * 适用于桌面应用（如 jingai.app）
 * 
 * 流程：窗口截图 → LLM Vision 识别元素坐标 → AppleScript 后台执行操作 → 循环
 * 
 * 关键设计：
 * - 截图只截目标窗口（screencapture -l），不截全屏
 * - Vision LLM 返回的坐标天然是窗口相对坐标
 * - 操作时通过 AppleScript 将窗口相对坐标转为屏幕绝对坐标
 * - 不抢焦点，应用可在后台运行
 */

import { exec } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { getLLMConfig } from "@/lib/server/llm-config";
import { summarizeVisionMessages, traceLLM } from "@/lib/server/llm-trace";

const execAsync = promisify(exec);

export interface ComputerAction {
  type: "click" | "double_click" | "right_click" | "scroll" | "type" | "keypress" | "drag" | "done";
  coordinates?: [number, number];
  text?: string;       // for type action
  key?: string;        // for keypress (e.g., "return", "escape", "tab")
  submit?: boolean;    // for type action: press return after typing
  submitKey?: string;  // for type action: return/enter/tab etc.
  direction?: "up" | "down";  // for scroll
  reason: string;
}

export interface ComputerExploreStep {
  round: number;
  screenshot: string; // base64
  analysis: string;
  action: ComputerAction;
}

export interface ActionExecutionResult {
  waitMs: number;
  method: "background" | "foreground";
}

/** 窗口信息：ID + bounds */
export interface WindowInfo {
  windowId: number;
  bounds: { x: number; y: number; width: number; height: number };
}

// ─── 窗口信息获取 ────────────────────────────────────────────

/**
 * 通过 macOS CGWindowList API 获取应用窗口 ID 和 bounds
 * 使用 Swift 脚本调用 CoreGraphics，兼容所有应用（包括不支持 AppleScript id of window 的应用）
 * 
 * 逻辑：找到应用最大非隐藏窗口（layer=0），获取其 CGWindowID 和 bounds
 * 返回最前面的窗口信息
 */
export async function getAppWindowInfo(appName: string): Promise<WindowInfo | null> {
  try {
    // 使用 CGWindowListCopyWindowInfo 获取窗口信息（比 AppleScript 更可靠）
    // Swift 脚本输出格式: windowId,x,y,width,height
    const swiftScript = `
import Cocoa
let windows = CGWindowListCopyWindowInfo(.optionAll, kCGNullWindowID) as! [[String: Any]]
var bestWindow: [String: Any]? = nil
var bestArea = 0
for w in windows {
  guard let owner = w["kCGWindowOwnerName"] as? String, owner == "${appName}" else { continue }
  guard let layer = w["kCGWindowLayer"] as? Int, layer == 0 else { continue }
  guard let bounds = w["kCGWindowBounds"] as? [String: Int] else { continue }
  let width = bounds["Width"] ?? 0
  let height = bounds["Height"] ?? 0
  let area = width * height
  if area > bestArea {
    bestArea = area
    bestWindow = w
  }
}
if let bw = bestWindow {
  let wid = bw["kCGWindowNumber"] as! Int
  let b = bw["kCGWindowBounds"] as! [String: Int]
  let bx = b["X"] ?? 0
  let by = b["Y"] ?? 0
  let bw2 = b["Width"] ?? 0
  let bh = b["Height"] ?? 0
  print("\\(wid),\\(bx),\\(by),\\(bw2),\\(bh)")
} else {
  print("")
}
`;
    const tmpSwift = `/tmp/pdg_window_${Date.now()}.swift`;
    writeFileSync(tmpSwift, swiftScript);
    const { stdout } = await execAsync(`swift ${tmpSwift}`);
    try { unlinkSync(tmpSwift); } catch { /* ignore */ }
    
    const output = stdout.trim();
    if (output && output.includes(",")) {
      const parts = output.split(",").map(Number);
      if (parts.length === 5 && parts.every(n => !isNaN(n) && n > 0)) {
        console.log(`[getAppWindowInfo] ${appName}: windowId=${parts[0]}, bounds=(${parts[1]},${parts[2]},${parts[3]}x${parts[4]})`);
        return {
          windowId: parts[0],
          bounds: { x: parts[1], y: parts[2], width: parts[3], height: parts[4] },
        };
      }
    }
    console.warn(`getAppWindowInfo: 未找到 ${appName} 的窗口`);
    return null;
  } catch (err) {
    console.error(`getAppWindowInfo failed for "${appName}":`, (err as Error).message);
    return null;
  }
}

// ─── 窗口级截图 ──────────────────────────────────────────────

/**
 * 窗口级截图（macOS screencapture -l）
 * 只截取目标应用窗口，返回窗口 Buffer 和 bounds 信息
 * 
 * 相比全屏截图：
 * 1. Vision LLM 返回的坐标天然是窗口相对坐标
 * 2. 不受其他窗口遮挡干扰
 * 3. 截图体积更小
 */
export async function takeWindowScreenshot(appName: string): Promise<{ buffer: Buffer; windowBounds: WindowInfo["bounds"] } | null> {
  const windowInfo = await getAppWindowInfo(appName);
  if (!windowInfo) {
    // fallback: 全屏截图
    console.warn(`takeWindowScreenshot: 无法获取 ${appName} 窗口信息，回退全屏截图`);
    const buffer = await takeSystemScreenshot();
    return { buffer, windowBounds: { x: 0, y: 0, width: 0, height: 0 } };
  }

  const tmpFile = `/tmp/pdg_cu_${Date.now()}.png`;
  try {
    // screencapture -l {windowid} 截取指定窗口
    await execAsync(`screencapture -x -l ${windowInfo.windowId} ${tmpFile}`);
    const buffer = readFileSync(tmpFile);
    unlinkSync(tmpFile);
    return { buffer, windowBounds: windowInfo.bounds };
  } catch (err) {
    // fallback: 全屏截图
    console.warn(`takeWindowScreenshot: 窗口截图失败，回退全屏截图:`, (err as Error).message);
    try { unlinkSync(tmpFile); } catch { /* ignore */ }
    const buffer = await takeSystemScreenshot();
    return { buffer, windowBounds: windowInfo.bounds };
  }
}

/**
 * 系统级全屏截图（fallback 用）
 */
export async function takeSystemScreenshot(): Promise<Buffer> {
  const tmpFile = `/tmp/pdg_cu_${Date.now()}.png`;
  try {
    await execAsync(`screencapture -x ${tmpFile}`);
    const buffer = readFileSync(tmpFile);
    unlinkSync(tmpFile);
    return buffer;
  } catch (err) {
    throw new Error(`截图失败: ${(err as Error).message}`);
  }
}

// ─── 后台操作：AppleScript ───────────────────────────────────

/**
 * 执行 AppleScript 脚本
 * 写入临时文件再执行，避免 osascript -e 单行模式下的语法问题
 * （AppleScript 的 tell/end tell 块需要换行分隔，空格分隔会语法错误）
 */
async function runAppleScript(script: string): Promise<string> {
  const tmpFile = `/tmp/pdg_as_${Date.now()}.applescript`;
  writeFileSync(tmpFile, script);
  try {
    const { stdout } = await execAsync(`osascript ${tmpFile}`);
    return stdout;
  } finally {
    try { unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}

function toScreenCoordinates(
  coords: [number, number],
  windowBounds: WindowInfo["bounds"]
): [number, number] {
  return [windowBounds.x + coords[0], windowBounds.y + coords[1]];
}

async function getFrontmostAppName(): Promise<string | null> {
  const script = `
tell application "System Events"
  name of first application process whose frontmost is true
end tell`;
  try {
    const stdout = await runAppleScript(script);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function restoreFrontmostApp(appName: string | null): Promise<void> {
  if (!appName) return;
  await execAsync(`open -a ${shellQuote(appName)}`).catch(() => {});
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function swiftStringLiteral(value: string): string {
  return JSON.stringify(value);
}

async function pressAccessibleElementAt(
  screenX: number,
  screenY: number,
  appName: string
): Promise<boolean> {
  const swiftScript = `
import Cocoa
import ApplicationServices

let targetName = ${swiftStringLiteral(appName)}
let targetX = Float(${screenX})
let targetY = Float(${screenY})

guard AXIsProcessTrusted() else {
  print("accessibility_not_trusted")
  exit(0)
}

let targetApp = NSWorkspace.shared.runningApplications.first { app in
  app.localizedName == targetName ||
  app.bundleURL?.deletingPathExtension().lastPathComponent == targetName
}

guard let app = targetApp else {
  print("app_not_found")
  exit(0)
}

let systemWideElement = AXUIElementCreateSystemWide()
var element: AXUIElement?
let copyError = AXUIElementCopyElementAtPosition(systemWideElement, targetX, targetY, &element)

guard copyError == .success, let axElement = element else {
  print("element_not_found:\\(copyError.rawValue)")
  exit(0)
}

var elementPid: pid_t = 0
AXUIElementGetPid(axElement, &elementPid)

guard elementPid == app.processIdentifier else {
  print("pid_mismatch:\\(elementPid)")
  exit(0)
}

let pressError = AXUIElementPerformAction(axElement, kAXPressAction as CFString)
if pressError == .success {
  print("pressed")
} else {
  print("press_failed:\\(pressError.rawValue)")
}
`;
  const tmpSwift = `/tmp/pdg_axpress_${Date.now()}.swift`;
  writeFileSync(tmpSwift, swiftScript);
  try {
    const { stdout } = await execAsync(`swift ${shellQuote(tmpSwift)}`);
    const result = stdout.trim();
    if (result === "pressed") {
      console.log(`[AXPress] pressed target element at ${screenX},${screenY}`);
      return true;
    }
    if (result) {
      console.log(`[AXPress] skipped: ${result}`);
    }
    return false;
  } catch (err) {
    console.log(`[AXPress] failed: ${(err as Error).message}`);
    return false;
  } finally {
    try { unlinkSync(tmpSwift); } catch { /* ignore */ }
  }
}

/**
 * AppleScript 后台点击（窗口相对坐标）
 * 不抢焦点，在应用窗口内指定位置点击
 */
export async function clickInWindow(
  coords: [number, number],
  appName: string,
  windowBounds: WindowInfo["bounds"]
): Promise<void> {
  // 窗口相对坐标 → 屏幕绝对坐标
  const [screenX, screenY] = toScreenCoordinates(coords, windowBounds);

  if (await pressAccessibleElementAt(screenX, screenY, appName)) {
    return;
  }

  const script = `
tell application "System Events"
  tell application process "${appName}"
    click at {${screenX}, ${screenY}}
  end tell
end tell`;
  await runAppleScript(script);
}

/**
 * AppleScript 后台双击（窗口相对坐标）
 */
export async function doubleClickInWindow(
  coords: [number, number],
  appName: string,
  windowBounds: WindowInfo["bounds"]
): Promise<void> {
  const [screenX, screenY] = toScreenCoordinates(coords, windowBounds);

  const script = `
tell application "System Events"
  tell application process "${appName}"
    double click at {${screenX}, ${screenY}}
  end tell
end tell`;
  await runAppleScript(script);
}

/**
 * AppleScript 后台右键点击（窗口相对坐标）
 */
export async function rightClickInWindow(
  coords: [number, number],
  appName: string,
  windowBounds: WindowInfo["bounds"]
): Promise<void> {
  const [screenX, screenY] = toScreenCoordinates(coords, windowBounds);

  // System Events 不直接支持右键点击 at，使用 cliclick fallback
  try {
    await execAsync(`cliclick rc:${screenX},${screenY}`);
  } catch {
    // fallback: 尝试控制点击
    const ctrlScript = `
tell application "System Events"
  tell application process "${appName}"
    control click at {${screenX}, ${screenY}}
  end tell
end tell`;
    await runAppleScript(ctrlScript).catch(() => {
      console.warn("右键点击失败，跳过");
    });
  }
}

/**
 * AppleScript 后台输入文本
 * 使用 keystroke 逐字符输入，不抢焦点
 */
export async function typeInWindow(text: string, appName: string): Promise<void> {
  const escaped = text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script = `
tell application "System Events"
  tell application process "${appName}"
    keystroke "${escaped}"
  end tell
end tell`;
  await runAppleScript(script);
}

/**
 * AppleScript 后台按键
 */
export async function keypressInWindow(key: string, appName: string): Promise<void> {
  const normalizedKey = key.toLowerCase();
  if (normalizedKey === "command-left" || normalizedKey === "cmd-left" || normalizedKey === "back") {
    const script = `
tell application "System Events"
  tell application process "${appName}"
    keystroke "[" using command down
  end tell
end tell`;
    await runAppleScript(script);
    return;
  }

  // AppleScript key code 映射
  const keyMap: Record<string, string> = {
    "return": "key code 36",
    "enter": "key code 36",
    "escape": "key code 53",
    "tab": "key code 48",
    "space": "key code 49",
    "delete": "key code 51",
    "backspace": "key code 51",
    "up": "key code 126",
    "down": "key code 125",
    "left": "key code 123",
    "right": "key code 124",
    "page-up": "key code 116",
    "page-down": "key code 121",
    "home": "key code 115",
    "end": "key code 119",
    "command": "key code 55",
    "cmd": "key code 55",
    "shift": "key code 56",
    "control": "key code 59",
    "option": "key code 58",
  };

  const keyAction = keyMap[normalizedKey] ?? `key code ${key}`;
  const script = `
tell application "System Events"
  tell application process "${appName}"
    ${keyAction}
  end tell
end tell`;
  await runAppleScript(script);
}

/**
 * AppleScript 后台滚动
 */
export async function scrollInWindow(
  direction: "up" | "down",
  appName: string,
  coords?: [number, number],
  windowBounds?: WindowInfo["bounds"]
): Promise<void> {
  // 先移动鼠标到目标位置（可选）
  if (coords && windowBounds) {
    const [screenX, screenY] = toScreenCoordinates(coords, windowBounds);
    try {
      const moveScript = `
tell application "System Events"
  tell application process "${appName}"
    click at {${screenX}, ${screenY}}
  end tell
end tell`;
      await runAppleScript(moveScript);
    } catch { /* ignore */ }
  }

  // 滚动：使用 key code 模拟
  const scrollKey = direction === "up" ? 126 : 125; // up/down arrow
  const repeatCount = 5;
  const script = `
tell application "System Events"
  tell application process "${appName}"
    repeat ${repeatCount} times
      key code ${scrollKey}
    end repeat
  end tell
end tell`;
  await runAppleScript(script).catch(async () => {
    // fallback: page-up/page-down
    const pageKey = direction === "up" ? 116 : 121;
    const fbScript = `
tell application "System Events"
  tell application process "${appName}"
    key code ${pageKey}
  end tell
end tell`;
    await runAppleScript(fbScript).catch(() => {
      console.warn(`滚动失败: ${direction}`);
    });
  });
}

// ─── 统一操作执行 ───────────────────────────────────────────

/**
 * 执行 Computer Use 操作（后台模式）
 * 接收 appName，使用 AppleScript 后台操作
 * coordinates 视为窗口相对坐标
 * 返回操作后实际等待的毫秒数
 */
export async function executeComputerAction(
  action: ComputerAction,
  appName: string,
  windowBounds?: WindowInfo["bounds"],
  options: { foregroundFallback?: boolean } = {}
): Promise<ActionExecutionResult> {
  const liveWindowInfo = await getAppWindowInfo(appName);
  const bounds = liveWindowInfo?.bounds ?? windowBounds ?? { x: 0, y: 0, width: 0, height: 0 };
  const method = options.foregroundFallback ? "foreground" : "background";

  if (options.foregroundFallback) {
    await executeForegroundAction(action, appName, bounds);
  } else {
    switch (action.type) {
      case "click":
        if (action.coordinates) {
          await clickInWindow(action.coordinates, appName, bounds);
        }
        break;

      case "double_click":
        if (action.coordinates) {
          await doubleClickInWindow(action.coordinates, appName, bounds);
        }
        break;

      case "right_click":
        if (action.coordinates) {
          await rightClickInWindow(action.coordinates, appName, bounds);
        }
        break;

      case "type":
        if (action.coordinates) {
          await clickInWindow(action.coordinates, appName, bounds);
          await new Promise(resolve => setTimeout(resolve, 300));
        }
        if (action.text) {
          await typeInWindow(action.text, appName);
        }
        if (action.submit !== false) {
          await new Promise(resolve => setTimeout(resolve, 200));
          await keypressInWindow(action.submitKey || "return", appName);
        }
        break;

      case "keypress":
        if (action.key) {
          await keypressInWindow(action.key, appName);
        }
        break;

      case "scroll":
        await scrollInWindow(
          action.direction ?? "down",
          appName,
          action.coordinates,
          bounds
        );
        break;

      case "drag":
        // 暂不实现
        break;

      case "done":
        break;
    }
  }

  // 操作后等待 UI 响应 — 根据操作类型动态等待
  let waitMs = 1500; // 默认等待 1500ms（从 800ms 提升）
  if (action.type === "click" || action.type === "double_click") {
    waitMs = 2000; // 点击操作可能触发页面切换，等待更久
  } else if (action.type === "scroll") {
    waitMs = 1000; // 滚动操作通常很快
  } else if (action.type === "type" || action.type === "keypress") {
    waitMs = 800; // 键盘输入响应较快
  }
  await new Promise(resolve => setTimeout(resolve, waitMs));
  return { waitMs, method };
}

async function executeForegroundAction(
  action: ComputerAction,
  appName: string,
  bounds: WindowInfo["bounds"]
): Promise<void> {
  const previousApp = await getFrontmostAppName();
  await execAsync(`open -a ${shellQuote(appName)}`);
  await new Promise(resolve => setTimeout(resolve, 350));

  try {
    switch (action.type) {
      case "click":
        if (action.coordinates) {
          const [x, y] = toScreenCoordinates(action.coordinates, bounds);
          await execAsync(`cliclick c:${x},${y}`);
        }
        break;
      case "double_click":
        if (action.coordinates) {
          const [x, y] = toScreenCoordinates(action.coordinates, bounds);
          await execAsync(`cliclick dc:${x},${y}`);
        }
        break;
      case "right_click":
        if (action.coordinates) {
          const [x, y] = toScreenCoordinates(action.coordinates, bounds);
          await execAsync(`cliclick rc:${x},${y}`);
        }
        break;
      case "type":
        if (action.coordinates) {
          const [x, y] = toScreenCoordinates(action.coordinates, bounds);
          await execAsync(`cliclick c:${x},${y}`);
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (action.text) {
          await execAsync(`cliclick ${shellQuote(`t:${action.text}`)}`);
        }
        if (action.submit !== false) {
          await execAsync(`cliclick kp:${action.submitKey || "return"}`);
        }
        break;
      case "keypress":
        if (action.key === "command-left" || action.key === "cmd-left" || action.key === "back") {
          await execAsync(`osascript -e 'tell application "System Events" to keystroke "[" using command down'`);
        } else if (action.key) {
          await execAsync(`cliclick kp:${action.key}`);
        }
        break;
      case "scroll":
        if (action.coordinates) {
          const [x, y] = toScreenCoordinates(action.coordinates, bounds);
          await execAsync(`cliclick m:${x},${y}`);
        }
        await execAsync(`cliclick kp:${action.direction === "up" ? "page-up" : "page-down"}`).catch(() => {});
        break;
      case "drag":
      case "done":
        break;
    }
  } finally {
    await restoreFrontmostApp(previousApp);
  }
}

/**
 * 操作后验证页面是否发生变化
 * 截取当前窗口截图，计算 pHash 并与操作前的 pHash 对比
 * 
 * @returns true = 页面已变化，false = 页面未变化（操作可能无效）
 */
export async function verifyPageChanged(
  appName: string,
  preActionPhash: string,
  phashThreshold = 10
): Promise<{ changed: boolean; newPhash: string; screenshotBuffer: Buffer }> {
  // 等待一小段时间让 UI 完全稳定
  await new Promise(resolve => setTimeout(resolve, 500));
  
  const screenshotResult = await takeWindowScreenshot(appName);
  if (!screenshotResult) {
    // 截图失败，无法判断，假设未变化
    return { changed: false, newPhash: preActionPhash, screenshotBuffer: Buffer.alloc(0) };
  }

  const { buffer: screenshotBuffer } = screenshotResult;
  
  // 动态导入 PerceptualHasher 避免循环依赖
  const { PerceptualHasher } = await import("./registry");
  const newPhash = await PerceptualHasher.computePhash(screenshotBuffer);
  const distance = PerceptualHasher.hammingDistance(preActionPhash, newPhash);
  const changed = distance > phashThreshold;

  console.log(`[verifyPageChanged] phash距离=${distance}, 变化=${changed} (阈值=${phashThreshold})`);
  return { changed, newPhash, screenshotBuffer };
}

/**
 * @deprecated 使用 executeComputerAction(action, appName, windowBounds) 代替
 * 保留旧签名兼容，内部使用 cliclick（屏幕绝对坐标，会抢焦点）
 */
export async function executeComputerActionLegacy(action: ComputerAction): Promise<void> {
  switch (action.type) {
    case "click":
      if (action.coordinates) {
        const [x, y] = action.coordinates;
        await execAsync(`cliclick c:${x},${y}`);
      }
      break;

    case "double_click":
      if (action.coordinates) {
        const [x, y] = action.coordinates;
        await execAsync(`cliclick dc:${x},${y}`);
      }
      break;

    case "right_click":
      if (action.coordinates) {
        const [x, y] = action.coordinates;
        await execAsync(`cliclick rc:${x},${y}`);
      }
      break;

    case "type":
      if (action.text) {
        const escaped = action.text.replace(/"/g, '\\"');
        await execAsync(`cliclick t:"${escaped}"`);
      }
      break;

    case "keypress":
      if (action.key) {
        await execAsync(`cliclick kp:${action.key}`);
      }
      break;

    case "scroll":
      if (action.coordinates) {
        const [x, y] = action.coordinates;
        await execAsync(`cliclick m:${x},${y}`);
      }
      const scrollDir = action.direction === "up" ? "5" : "-5";
      await execAsync(
        `osascript -e 'tell application "System Events" to scroll area 1 of scroll area 1 to scroll position {0, ${scrollDir}}'`
      ).catch(() => {
        if (action.direction === "down") {
          execAsync(`cliclick kp:page-down`);
        } else {
          execAsync(`cliclick kp:page-up`);
        }
      });
      break;

    case "drag":
      break;

    case "done":
      break;
  }

  await new Promise(resolve => setTimeout(resolve, 800));
}

/**
 * 调用 LLM Vision 分析屏幕截图，决定下一步操作
 * 截图需要压缩后发送（避免被 WAF 拦截）
 */
export async function analyzeScreenWithVision(
  screenshotBuffer: Buffer,
  appName: string,
  discoveredFeatures: string[],
  currentRound: number,
  maxRounds: number,
  targetMenu?: string
): Promise<ComputerAction | null> {
  const { apiKey, baseURL, model } = getLLMConfig();

  if (!apiKey) {
    console.error("LLM API key is not configured");
    return null;
  }

  const discoveredStr =
    discoveredFeatures.length > 0
      ? `\n已发现的功能:\n${discoveredFeatures.map((f, i) => `${i + 1}. ${f}`).join("\n")}`
      : "\n尚未发现任何功能。";

  const targetMenuHint = targetMenu
    ? `\n**重要：用户指定了要优先探索的区域：「${targetMenu}」。请优先在截图中寻找与「${targetMenu}」相关的菜单/按钮/入口，优先点击进入该区域进行探索。**`
    : "";

  const systemPrompt = `你是一个产品分析专家，正在通过 Computer Use 模式探索桌面应用 "${appName}" 的功能。
你会收到当前屏幕的截图。
${targetMenuHint}

你的任务是：
1. **精确描述**你在截图中实际看到的 UI 元素（只描述可见的，不要推测看不到的内容）
2. 决定下一步要操作的元素，并提供精确的像素坐标
3. **必须返回所有可见元素的坐标**，以便系统存档复用

关键约束：
- reason 字段中只能描述截图中实际可见的文字、按钮、图标、菜单项
- 禁止说"通常有"、"应该有"、"可能包含"等推测性描述
- 格式："看到[具体元素]，点击[具体目标]以探索其功能"
- 优先探索主导航、侧边栏、顶部菜单等核心入口
- 每轮选择一个最有探索价值的元素
- 避免重复探索已发现的功能
- 坐标格式为 [x, y] 像素值（基于窗口截图的窗口相对坐标，左上角为 [0,0]）
- **visible_elements 数组必须包含截图中所有可见的交互元素及其坐标**，每个元素格式：{"label": "元素名称", "type": "button|menu|link|input|tab|icon|other", "coordinates": [x, y]}
- 这是第 ${currentRound}/${maxRounds} 轮，${currentRound >= maxRounds - 1 ? "请尽快总结并返回done" : "合理规划探索路径"}
${discoveredStr}

返回纯 JSON（不要 markdown 包裹）：
{
  "type": "click" | "double_click" | "right_click" | "scroll" | "type" | "keypress" | "done",
  "coordinates": [x, y],
  "text": "要输入的文本（仅type时）",
  "key": "按键名（仅keypress时，如 return/escape/tab）",
  "direction": "up或down（仅scroll时）",
  "reason": "实际看到: [列出截图中可见的UI元素]; 操作: [选择的操作及原因]",
  "visible_elements": [
    {"label": "元素名称", "type": "button", "coordinates": [x, y]},
    ...
  ]
}`;

  // 将截图转为 base64 — 使用 JPEG 压缩减小体积
  const sharp = await getSharp();
  let imageBase64: string;
  if (sharp) {
    // 压缩为 JPEG，降低分辨率到 1280 宽度
    const compressed = await sharp(screenshotBuffer)
      .resize(1280, null, { fit: "inside" })
      .jpeg({ quality: 60 })
      .toBuffer();
    imageBase64 = compressed.toString("base64");
  } else {
    // 没有 sharp，直接用 PNG（可能较大）
    imageBase64 = screenshotBuffer.toString("base64");
  }

  const imageMediaType = sharp ? "image/jpeg" : "image/png";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 90_000);

  try {
    const messages = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: "请分析当前屏幕截图，决定下一步操作。" },
          {
            type: "image_url",
            image_url: {
              url: `data:${imageMediaType};base64,${imageBase64}`,
              detail: "high",
            },
          },
        ],
      },
    ];
    traceLLM("explore.visionStrategy.request", {
      baseURL,
      model,
      imageMediaType,
      messages: summarizeVisionMessages(messages),
    });

    const resp = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: 500,
        temperature: 0.3,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error("Vision LLM error:", resp.status, errText.slice(0, 300));
      traceLLM("explore.visionStrategy.error", { status: resp.status, body: errText.slice(0, 1000) });
      return null;
    }

    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;

    const jsonStr = content.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    traceLLM("explore.visionStrategy.response", { content: jsonStr });
    return JSON.parse(jsonStr) as ComputerAction;
  } catch (err) {
    console.error("Vision LLM fetch error:", (err as Error).message);
    traceLLM("explore.visionStrategy.exception", { message: (err as Error).message });
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 动态加载 sharp（可能未安装）
 */
let sharpModule: any = undefined;
async function getSharp(): Promise<any> {
  if (sharpModule !== undefined) return sharpModule;
  try {
    sharpModule = (await import("sharp")).default;
    return sharpModule;
  } catch {
    sharpModule = null;
    return null;
  }
}

/**
 * 打开指定应用（macOS open 命令）
 */
export async function openApp(appNameOrPath: string): Promise<void> {
  try {
    const inferredName = appNameOrPath
      .replace(/^\/Applications\//, "")
      .replace(/\.app$/, "")
      .split("/")
      .pop() || appNameOrPath;

    if (!appNameOrPath.includes("://")) {
      const existing = await getAppWindowInfo(inferredName);
      if (existing) {
        console.log(`[openApp] ${inferredName} 已有窗口，静默复用，不切换前台`);
        return;
      }
    }

    // 尝试作为 .app 路径或应用名
    if (appNameOrPath.endsWith(".app") || appNameOrPath.startsWith("/")) {
      await execAsync(`open -g "${appNameOrPath}"`);
    } else if (appNameOrPath.includes("://")) {
      // URL scheme
      await execAsync(`open -g "${appNameOrPath}"`);
    } else {
      // 应用名
      await execAsync(`open -g -a "${appNameOrPath}"`);
    }
    // 等待应用启动
    await new Promise(resolve => setTimeout(resolve, 2000));
  } catch (err) {
    throw new Error(`无法打开应用 "${appNameOrPath}": ${(err as Error).message}`);
  }
}

/**
 * @deprecated 不再需要激活窗口抢焦点，后台操作模式不依赖焦点
 * 保留函数以兼容旧调用
 */
export async function activateApp(appName: string): Promise<void> {
  // 后台模式：不再 activate，空操作
  console.warn(`activateApp("${appName}") 已废弃，后台模式不需要激活窗口`);
}
