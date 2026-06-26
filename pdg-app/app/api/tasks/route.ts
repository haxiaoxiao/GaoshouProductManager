import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join, resolve } from "path";
import { chromium } from "playwright";

// In-memory task store (persists within server process)
interface TaskRecord {
  id: string;
  status: "created" | "running" | "completed" | "error" | "stopped";
  url?: string;
  appPath?: string;
  target?: string;
  mode?: string;
  outputs?: string;
  docs?: string[];
  source?: string;
  pathDraftId?: string;
  progress: number;
  message: string;
  stage: string;
  steps: Array<{
    name: string;
    status: "pending" | "running" | "done" | "error";
    detail?: string;
    startedAt?: number;
    endedAt?: number;
  }>;
  result?: { manualPath?: string; videoPath?: string; screenshots?: string[] };
  demoFlow?: DemoFlowStep[];
  error?: string;
  createdAt: number;
}

const tasks = new Map<string, TaskRecord>();
const OUTPUT_ROOT = resolve(process.cwd(), "output");

interface DemoFlowStep {
  id?: string;
  order?: number;
  action: string;
  target?: string;
  description?: string;
  value?: string;
  highlight?: boolean;
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const id = randomUUID();
  const task: TaskRecord = {
    id,
    status: "created",
    url: body.url,
    appPath: body.appPath,
    target: body.url || body.appPath,
    mode: body.mode || "auto",
    outputs: body.outputs || "both",
    docs: body.docs,
    source: body.source,
    pathDraftId: body.pathDraftId,
    demoFlow: Array.isArray(body.demoFlow) ? body.demoFlow : undefined,
    progress: 0,
    message: "任务已创建",
    stage: "init",
    steps: [],
    createdAt: Date.now(),
  };
  tasks.set(id, task);

  void runTask(task);

  return NextResponse.json({ id, status: "created" });
}

export async function GET() {
  return NextResponse.json({
    tasks: Array.from(tasks.values()).sort((a, b) => b.createdAt - a.createdAt),
  });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  if (!tasks.has(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  tasks.delete(id);
  return NextResponse.json({ success: true });
}

async function runTask(task: TaskRecord) {
  try {
    updateTask(task.id, {
      status: "running",
      progress: 5,
      stage: "init",
      message: "正在准备输出目录...",
    });

    const outputDir = join(OUTPUT_ROOT, task.id);
    const screenshotsDir = join(outputDir, "screenshots");
    await mkdir(screenshotsDir, { recursive: true });

    if (task.url) {
      await runBrowserTask(task, outputDir, screenshotsDir);
    } else {
      await runAppPlaceholderTask(task, outputDir);
    }
  } catch (err) {
    updateTask(task.id, {
      status: "error",
      stage: "error",
      progress: -1,
      message: "任务失败",
      error: (err as Error).message,
    });
  }
}

async function runBrowserTask(task: TaskRecord, outputDir: string, screenshotsDir: string) {
  const screenshots: string[] = [];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  const wantsManual = task.outputs === "manual" || task.outputs === "both" || !task.outputs;
  const wantsVideo = task.outputs === "video" || task.outputs === "both";

  pushStep(task.id, "启动浏览器", "running");
  browser = await chromium.launch({ headless: true });
  updateLastStep(task.id, "done");

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

    pushStep(task.id, "打开目标页面", "running", task.url);
    updateTask(task.id, { progress: 25, stage: "interaction", message: `正在打开 ${task.url}...` });
    await page.goto(task.url!, { waitUntil: "networkidle", timeout: 30000 });
    updateLastStep(task.id, "done");

    const flow = normalizeFlow(task.demoFlow, task.url!);
    for (let i = 0; i < flow.length; i++) {
      const step = flow[i];
      pushStep(task.id, step.description || `${step.action}: ${step.target || ""}`, "running", step.target);
      updateTask(task.id, {
        progress: Math.min(30 + Math.round((i / Math.max(flow.length, 1)) * 40), 70),
        stage: "interaction",
        message: `执行步骤 ${i + 1}/${flow.length}: ${step.description || step.action}`,
      });
      await executeFlowStep(page, step, task.url!);
      const shotPath = join(screenshotsDir, `step_${String(i + 1).padStart(2, "0")}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      screenshots.push(shotPath);
      updateLastStep(task.id, "done");
    }

    updateTask(task.id, { progress: 50, stage: "understanding", message: "正在分析页面结构..." });
    const summary = await page.evaluate(() => {
      const title = document.title || "未命名页面";
      const h1 = document.querySelector("h1")?.textContent?.trim() || "";
      const links = Array.from(document.querySelectorAll("a"))
        .map((el) => (el.textContent || "").trim())
        .filter(Boolean)
        .slice(0, 12);
      const buttons = Array.from(document.querySelectorAll("button, [role='button'], input[type='submit']"))
        .map((el) => ((el as HTMLInputElement).value || el.textContent || "").trim())
        .filter(Boolean)
        .slice(0, 12);
      const inputs = Array.from(document.querySelectorAll("input:not([type='hidden']), textarea, select"))
        .map((el) => (el as HTMLInputElement).placeholder || (el as HTMLInputElement).name || el.tagName.toLowerCase())
        .filter(Boolean)
        .slice(0, 8);
      return { title, h1, links, buttons, inputs };
    });

    let manualPath: string | undefined;
    if (wantsManual) {
      pushStep(task.id, "生成演示手册", "running");
      updateTask(task.id, { progress: wantsVideo ? 75 : 90, stage: "manual-generation", message: "正在生成手册..." });
      manualPath = join(outputDir, "manual.md");
      await writeFile(manualPath, renderManual(task.url!, summary, screenshots, flow), "utf-8");
      updateLastStep(task.id, "done");
    }

    let finalMessage = "任务完成";
    if (wantsVideo) {
      pushStep(task.id, "生成演示视频", "error", "视频生成尚未接入 Next.js 任务通道");
      finalMessage = wantsManual ? "任务完成，视频生成待接入" : "视频生成尚未接入";
    }

    updateTask(task.id, {
      status: wantsVideo && !wantsManual ? "error" : "completed",
      progress: 100,
      stage: wantsVideo && !wantsManual ? "error" : "complete",
      message: finalMessage,
      error: wantsVideo && !wantsManual ? "当前仅视频输出尚未接入，请选择「仅手册」或「全部」生成可下载手册。" : undefined,
      result: { manualPath, screenshots },
    });
  } finally {
    await browser?.close();
  }
}

async function runAppPlaceholderTask(task: TaskRecord, outputDir: string) {
  const wantsManual = task.outputs === "manual" || task.outputs === "both" || !task.outputs;
  const wantsVideo = task.outputs === "video" || task.outputs === "both";
  pushStep(task.id, "创建桌面应用任务摘要", "running", task.appPath);
  updateTask(task.id, {
    progress: 65,
    stage: "manual-generation",
    message: "正在生成桌面应用任务摘要...",
  });

  const manualPath = join(outputDir, "manual.md");
  if (wantsManual) {
    await writeFile(
      manualPath,
      `# 桌面应用演示任务\n\n目标应用：${task.appPath || "未指定"}\n\n当前 Next.js 任务通道已创建结果文件。真实桌面探索请优先使用右侧 AI 助手的 Computer Use 探索能力。\n`,
      "utf-8"
    );
  }
  updateLastStep(task.id, "done");
  if (wantsVideo) {
    pushStep(task.id, "生成演示视频", "error", "Computer Use 视频录制尚未接入 Next.js 任务通道");
  }
  updateTask(task.id, {
    status: wantsVideo && !wantsManual ? "error" : "completed",
    progress: 100,
    stage: wantsVideo && !wantsManual ? "error" : "complete",
    message: wantsVideo ? "任务完成，视频生成待接入" : "任务完成",
    error: wantsVideo && !wantsManual ? "当前仅视频输出尚未接入，请选择「仅手册」或「全部」生成可下载手册。" : undefined,
    result: { manualPath: wantsManual ? manualPath : undefined, screenshots: [] },
  });
}

function renderManual(
  url: string,
  summary: { title: string; h1: string; links: string[]; buttons: string[]; inputs: string[] },
  screenshots: string[],
  flow: DemoFlowStep[]
) {
  const lines = [
    `# ${summary.title || "产品演示手册"}`,
    "",
    `目标地址：${url}`,
    summary.h1 ? `页面主标题：${summary.h1}` : "",
    "",
    "## 页面入口",
    "",
    ...summary.links.map((item) => `- 链接：${item}`),
    ...summary.buttons.map((item) => `- 按钮：${item}`),
    ...summary.inputs.map((item) => `- 输入：${item}`),
    "",
    "## 演示流程",
    "",
    ...flow.map((step, index) => `${index + 1}. ${step.description || step.action}${step.target ? `（${step.target}）` : ""}`),
    "",
    "## 截图",
    "",
    ...screenshots.map((path, index) => `![步骤 ${index + 1}](${path})`),
    "",
    "_由 PDG 自动生成_",
  ];
  return lines.filter((line) => line !== "").join("\n");
}

function normalizeFlow(flow: DemoFlowStep[] | undefined, url: string): DemoFlowStep[] {
  const usable = (flow || [])
    .filter((step) => step && typeof step.action === "string")
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  if (usable.length > 0) {
    return usable;
  }

  return [
    { action: "navigate", target: url, description: "打开目标页面" },
    { action: "wait", description: "等待页面稳定", value: "800" },
  ];
}

async function executeFlowStep(
  page: Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>>,
  step: DemoFlowStep,
  fallbackUrl: string
) {
  const action = step.action.toLowerCase();
  const target = step.target || "";
  const value = step.value || "";

  switch (action) {
    case "navigate":
      await page.goto(target.startsWith("http") ? target : fallbackUrl, { waitUntil: "networkidle", timeout: 30000 });
      break;
    case "click":
      if (target) {
        await clickByTextOrSelector(page, target);
      }
      break;
    case "input":
    case "type":
      if (target) {
        const locator = page.locator(target).first();
        await locator.fill(value, { timeout: 3000 }).catch(async () => {
          await page.getByPlaceholder(target, { exact: false }).first().fill(value, { timeout: 3000 });
        });
      } else if (value) {
        await page.keyboard.type(value);
      }
      break;
    case "scroll":
      await page.mouse.wheel(0, 500);
      break;
    case "hover":
      if (target) {
        await page.locator(target).first().hover({ timeout: 3000 }).catch(async () => {
          await page.getByText(target, { exact: false }).first().hover({ timeout: 3000 });
        });
      }
      break;
    case "keypress":
      await page.keyboard.press(value || target || "Enter");
      break;
    case "wait":
      await page.waitForTimeout(Number(value || 1000));
      break;
    default:
      await page.waitForTimeout(500);
  }
}

async function clickByTextOrSelector(
  page: Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>>,
  target: string
) {
  await page.locator(target).first().click({ timeout: 3000 }).catch(async () => {
    await page.getByRole("button", { name: target, exact: false }).first().click({ timeout: 3000 }).catch(async () => {
      await page.getByText(target, { exact: false }).first().click({ timeout: 3000 });
    });
  });
}

function updateTask(id: string, patch: Partial<TaskRecord>) {
  const task = tasks.get(id);
  if (!task) return;
  tasks.set(id, { ...task, ...patch });
}

function pushStep(taskId: string, name: string, status: TaskRecord["steps"][number]["status"], detail?: string) {
  const task = tasks.get(taskId);
  if (!task) return;
  task.steps.push({ name, status, detail, startedAt: Date.now() });
  tasks.set(taskId, { ...task });
}

function updateLastStep(taskId: string, status: TaskRecord["steps"][number]["status"], detail?: string) {
  const task = tasks.get(taskId);
  if (!task || task.steps.length === 0) return;
  const last = task.steps[task.steps.length - 1];
  task.steps[task.steps.length - 1] = { ...last, status, detail: detail ?? last.detail, endedAt: Date.now() };
  tasks.set(taskId, { ...task });
}
