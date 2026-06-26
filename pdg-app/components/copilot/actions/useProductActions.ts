"use client";

import { useCopilotAction, useCopilotReadable } from "@copilotkit/react-core";
import { useAppStore, type FeatureNode, type Task } from "@/lib/store/useAppStore";

export function useProductActions() {
  const target = useAppStore((s) => s.target);
  const setTarget = useAppStore((s) => s.setTarget);
  const featureMap = useAppStore((s) => s.featureMap);
  const setFeatureMap = useAppStore((s) => s.setFeatureMap);
  const demoFlow = useAppStore((s) => s.demoFlow);
  const setDemoFlow = useAppStore((s) => s.setDemoFlow);
  const mode = useAppStore((s) => s.mode);
  const outputs = useAppStore((s) => s.outputs);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const addTask = useAppStore((s) => s.addTask);
  const setCurrentTaskId = useAppStore((s) => s.setCurrentTaskId);
  const tasks = useAppStore((s) => s.tasks);
  const updateTask = useAppStore((s) => s.updateTask);
  const addExploreScreenshot = useAppStore((s) => s.addExploreScreenshot);
  const clearExploreScreenshots = useAppStore((s) => s.clearExploreScreenshots);
  const setExploreAbortController = useAppStore((s) => s.setExploreAbortController);
  const stopExplore = useAppStore((s) => s.stopExplore);
  const removeFeatureNode = useAppStore((s) => s.removeFeatureNode);
  const deleteTask = useAppStore((s) => s.deleteTask);
  const setMode = useAppStore((s) => s.setMode);

  // 暴露产品状态给 AI
  useCopilotReadable({ description: "当前目标产品（URL 或应用名）", value: target || "未设置" });
  useCopilotReadable({ description: "操作模式", value: mode });
  useCopilotReadable({ description: "产出类型", value: outputs });
  useCopilotReadable({
    description: "产品功能地图（JSON 树，null=未探索）",
    value: featureMap ? JSON.stringify(featureMap) : "未探索",
  });
  useCopilotReadable({
    description: "演示流程步骤",
    value: demoFlow.length > 0
      ? demoFlow.map((s) => `${s.order}. [${s.action}] ${s.target} - ${s.description}${s.highlight ? " ⭐" : ""}`).join("\n")
      : "未生成",
  });
  useCopilotReadable({
    description: "当前任务列表摘要",
    value: tasks.length > 0
      ? tasks.slice(0, 5).map((t) => `${t.id.slice(0, 8)}: ${t.target || t.url || "未命名"} (${t.status}, ${t.progress}%)`).join("\n")
      : "无任务",
  });

  // 设置目标产品
  useCopilotAction({
    name: "setTarget",
    description: "设置要演示的目标产品。当用户提到产品 URL 或应用名时调用。",
    parameters: [
      { name: "target", type: "string", description: "产品 URL 或应用名", required: true },
    ],
    handler: async ({ target: t }) => {
      setTarget(t);
      setActivePanel("home");
      return `目标已设为「${t}」。说"探索"来分析功能结构。`;
    },
  });

  // 清空功能地图
  useCopilotAction({
    name: "clearFeatureMap",
    description: "清空当前的功能地图。当用户说'清空地图/重置地图/删除地图/清除功能地图'时调用。",
    parameters: [],
    handler: async () => {
      setFeatureMap(null);
      return "功能地图已清空。说\"探索\"重新开始探索。";
    },
  });

  // 探索产品功能（真正的浏览器循环探索）
  useCopilotAction({
    name: "exploreProduct",
    description: `通过浏览器或 Computer Use 模式真实探索目标产品，分析功能结构并生成功能地图。
用户说'探索/分析/开始'时调用。
- 如果目标是网页 URL，使用 browser 模式（Playwright）
- 如果目标是桌面应用（如 .app 名称），使用 computer 模式（系统截图+鼠标键盘模拟）
该操作会对产品进行截图+AI分析的循环探索，最终生成基于真实观察的功能地图。`,
    parameters: [
      { name: "url", type: "string", description: "要探索的产品URL（browser模式，可选，默认用当前target）", required: false },
      { name: "app", type: "string", description: "要探索的桌面应用名（computer模式，如 'jingai' 或 '/Applications/Xxx.app'）", required: false },
      { name: "mode", type: "string", description: "探索模式: 'browser'(网页) 或 'computer'(桌面应用)，根据目标自动判断", required: false },
      { name: "maxPages", type: "number", description: "闲逛式探索最多访问多少个界面，默认10", required: false },
    ],
    handler: async ({ url, app, mode, maxPages }) => {
      // 自动判断模式
      const exploreMode = mode || (app ? "computer" : "browser");
      const exploreTarget = app || url || target;

      if (!exploreTarget) return "请先设置目标产品。网页用 setTarget 设置URL，桌面应用直接提供应用名。";
      if (exploreMode === "browser" && !exploreTarget.startsWith("http")) {
        return "Browser 模式下目标必须是有效的URL（以 http:// 或 https:// 开头）。如果是桌面应用，请使用 computer 模式。";
      }

      setActivePanel("progress");
      clearExploreScreenshots();

      // 创建一个任务来跟踪探索进度
      const taskId = crypto.randomUUID();
      const task: Task = {
        id: taskId,
        status: "running",
        url: exploreTarget,
        target: exploreTarget,
        mode: "explore",
        progress: 0,
        message: exploreMode === "computer" ? "正在启动 Computer Use 探索..." : "正在启动浏览器探索...",
        stage: "exploring",
        steps: [],
        createdAt: Date.now(),
      };
      addTask(task);
      setCurrentTaskId(taskId);

      try {
        // 调用 explore API（SSE 流式），支持停止探索
        const abortController = new AbortController();
        setExploreAbortController(abortController);

        const response = await fetch("/api/explore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: exploreMode === "browser" ? exploreTarget : undefined,
            app: exploreMode === "computer" ? exploreTarget : undefined,
            mode: exploreMode,
            exploreMode: "wander",
            maxPages: maxPages || 10,
            existingFeatureMap: featureMap || undefined,
          }),
          signal: abortController.signal,
        });

        if (!response.ok) {
          const err = await response.json();
          updateTask(taskId, { status: "error", message: err.error || "探索失败" });
          return `探索失败: ${err.error || "未知错误"}`;
        }

        // 读取 SSE 流
        const reader = response.body?.getReader();
        const decoder = new TextDecoder();
        let featureMapResult: FeatureNode | null = null;
        let totalSteps = 0;
        let streamErrorMessage: string | null = null;

        if (reader) {
          let buffer = "";
          let eventType = ""; // 在循环外部声明，避免跨 chunk 丢失
          let dataBuffer = ""; // 缓冲跨 chunk 分割的 data 行
          while (true) {
            if (streamErrorMessage) break;
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            // 解析 SSE 事件（按双换行分割完整事件块）
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (line.startsWith("event: ")) {
                eventType = line.slice(7);
                dataBuffer = ""; // 新事件开始，清空 data 缓冲
              } else if (line.startsWith("data: ")) {
                dataBuffer = line.slice(6); // 开始收集 data
              } else if (line === "" && dataBuffer) {
                // 空行 = 事件结束，尝试解析完整 data
                try {
                  const data = JSON.parse(dataBuffer);
                  switch (eventType) {
                    case "status":
                      updateTask(taskId, {
                        message: data.message,
                        progress: Math.min((data.round || 0) * 10, 90),
                      });
                      break;
                    case "screenshot":
                      addExploreScreenshot({
                        round: data.round,
                        image: data.image,
                        url: data.url,
                        title: data.title,
                      });
                      updateTask(taskId, {
                        message: `正在分析: ${data.title || data.url}`,
                        progress: Math.min(data.round * 10, 90),
                        steps: [
                          ...(task.steps || []),
                          { name: `截图 ${data.round}: ${data.title || ""}`, status: "done" as const },
                        ],
                      });
                      break;
                    case "feature_map_update":
                      // 实时增量更新功能地图（蚂蚁巢模式）
                      if (data.featureMap) {
                        console.log("[SSE] feature_map_update: 设置 featureMap, children数量:", data.featureMap.children?.length);
                        setFeatureMap(data.featureMap);
                        updateTask(taskId, {
                          message: `功能地图已更新（第${data.round}轮）`,
                          featureMap: data.featureMap,
                        });
                      } else {
                        console.warn("[SSE] feature_map_update: data.featureMap 为空!", JSON.stringify(data).slice(0, 200));
                      }
                      break;
                    case "result":
                      console.log("[SSE] result: featureMap =", data.featureMap ? `有数据(children:${data.featureMap.children?.length})` : "null", "steps:", data.steps);
                      featureMapResult = data.featureMap;
                      totalSteps = data.steps;
                      break;
                    case "error":
                      updateTask(taskId, { status: "error", message: data.message });
                      streamErrorMessage = data.message || "探索失败";
                      break;
                  }
                } catch (e) {
                  console.warn("[SSE] JSON 解析失败:", (e as Error).message, "data长度:", dataBuffer.length, "eventType:", eventType);
                }
                dataBuffer = ""; // 事件结束，清空缓冲
                if (streamErrorMessage) break;
              }
              // 非 event/data/空行：忽略（SSE 注释等）
            }
          }
          // 处理 buffer 中残留的最后一个事件（stream 结束时可能没有双换行结尾）
          if (buffer.startsWith("data: ") && dataBuffer) {
            dataBuffer += buffer.slice(6);
            try {
              const data = JSON.parse(dataBuffer);
              if (eventType === "result") {
                featureMapResult = data.featureMap;
                totalSteps = data.steps;
              }
            } catch { /* 忽略 */ }
          }
        }

        if (streamErrorMessage) {
          updateTask(taskId, { status: "error", message: streamErrorMessage });
          return streamErrorMessage;
        }

        if (featureMapResult) {
          console.log("[exploreProduct] 最终设置 featureMap, children:", featureMapResult.children?.length, "总节点:", countNodes(featureMapResult));
          setFeatureMap(featureMapResult);
          updateTask(taskId, { status: "completed", progress: 100, message: "探索完成", featureMap: featureMapResult });
          setActivePanel("home");
          const count = countNodes(featureMapResult);
          const modeLabel = exploreMode === "computer" ? "Computer Use" : "浏览器";
          return `${modeLabel}探索完成！经过 ${totalSteps} 轮实际页面分析，发现 ${count} 个功能点。功能地图已生成。说"生成演示流程"继续。`;
        } else {
          console.warn("[exploreProduct] featureMapResult 为 null — SSE 流中未收到 result 事件或 featureMap 为空");
          updateTask(taskId, { status: "error", message: "未获得探索结果" });
          return "探索完成但未能生成功能地图，可能是 LLM API 不稳定，请重试。";
        }
      } catch (err) {
        // 用户主动中止
        if ((err as Error).name === "AbortError") {
          updateTask(taskId, { status: "stopped", message: "探索已停止" });
          return "探索已停止，已有功能地图和截图已保留。";
        }
        updateTask(taskId, { status: "error", message: (err as Error).message });
        return `探索失败: ${(err as Error).message}`;
      } finally {
        setExploreAbortController(null);
      }
    },
  });

  // 生成演示流程
  useCopilotAction({
    name: "generateDemoFlow",
    description: `基于功能地图生成 8-12 步演示操作流程。用户说'生成流程/规划演示/生成��示路径'时调用。需先有 featureMap。
请生成 8-12 个具体步骤，每步包含明确的操作类型(click/input/scroll/navigate/hover/wait)、操作目标元素、操作描述。
重点步骤设置 highlight=true。步骤要覆盖产品核心功能的完整操作流程。`,
    parameters: [
      {
        name: "steps",
        type: "object[]",
        description: "演示步骤数组，必须包含 8-12 个步骤",
        required: true,
        attributes: [
          { name: "order", type: "number", description: "步骤序号，从1开始", required: true },
          { name: "action", type: "string", description: "操作类型：click/input/scroll/navigate/hover/wait", required: true },
          { name: "target", type: "string", description: "操作目标，如按钮文字、输入框名称、URL等", required: true },
          { name: "description", type: "string", description: "该步骤的详细说明，描述用户在做什么", required: true },
          { name: "highlight", type: "boolean", description: "是否为重点步骤（核心功能亮点标true）", required: true },
        ],
      },
    ],
    handler: async ({ steps }) => {
      const flow = (steps as Array<Record<string, unknown>>).map((s, i) => ({
        id: crypto.randomUUID(),
        order: (s.order as number) || i + 1,
        action: (s.action as string) || "click",
        target: (s.target as string) || "",
        description: (s.description as string) || "",
        highlight: !!(s.highlight),
      }));
      setDemoFlow(flow);
      setActivePanel("home");
      return `演示流程已生成（${flow.length} 步），请在首页查看。确认无误后说"开始录制"。`;
    },
  });

  // 创建并启动录制任务
  useCopilotAction({
    name: "startRecording",
    description: "创建录制任务并开始执行。用户说'开始录制/确认录制/执行'时调用。需有 target。",
    parameters: [
      { name: "url", type: "string", description: "目标 URL（可选，默认用当前 target）", required: false },
    ],
    handler: async ({ url }) => {
      const taskTarget = url || target;
      if (!taskTarget) return "请先设置目标产品。";
      try {
        const resp = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: taskTarget, mode, outputs, demoFlow }),
        });
        const data = await resp.json();
        const task: Task = {
          id: data.id,
          status: "created",
          url: taskTarget,
          target: taskTarget,
          mode,
          outputs,
          progress: 0,
          message: "任务已创建",
          stage: "init",
          steps: [],
          createdAt: Date.now(),
        };
        addTask(task);
        setCurrentTaskId(data.id);
        setActivePanel("progress");
        return `录制任务已创建（ID: ${data.id.slice(0, 8)}），正在准备执行...`;
      } catch (err) {
        return `创建任务失败: ${(err as Error).message}`;
      }
    },
  });

  // 更新任务进度（供内部使用）
  useCopilotAction({
    name: "updateTaskProgress",
    description: "更新当前任务的进度信息。在执行过程中汇报进度时调用。",
    parameters: [
      { name: "taskId", type: "string", description: "任务 ID", required: true },
      { name: "progress", type: "number", description: "进度百分比 0-100", required: true },
      { name: "message", type: "string", description: "进度消息", required: true },
      { name: "status", type: "string", description: "状态: running/completed/error", required: false },
    ],
    handler: async ({ taskId, progress, message, status }) => {
      updateTask(taskId, {
        progress: progress as number,
        message: message as string,
        status: (status as Task["status"]) || (progress >= 100 ? "completed" : "running"),
      });
      return `进度已更新: ${progress}%`;
    },
  });

  // ─── 以下为新增用户功能 ──────────────────────────────────────

  // 停止正在进行的探索
  useCopilotAction({
    name: "stopExplore",
    description: "停止当前正在进行的探索任务。用户说'停止/暂停/取消探索'时调用。会保留已有的功能地图和截图。",
    parameters: [],
    handler: async () => {
      const runningTask = tasks.find((t) => t.status === "running" && t.mode === "explore");
      if (!runningTask) {
        return "当前没有正在进行的探索任务。";
      }
      stopExplore();
      return "探索已停止，已有的功能地图和截图已保留。可以随时说\"探索\"继续。";
    },
  });

  // 切换探索模式
  useCopilotAction({
    name: "switchMode",
    description: "切换产品分析模式。browser 模式用 Playwright 浏览器探索网页，computer 模式用系统截图+鼠标键盘探索桌面应用。用户说'切换到浏览器模式/切换到桌面模式/用computer模式'时调用。",
    parameters: [
      { name: "mode", type: "string", description: "目标模式: 'browser'(网页) 或 'computer'(桌面应用)", required: true },
    ],
    handler: async ({ mode: newMode }) => {
      if (newMode !== "browser" && newMode !== "computer") {
        return `不支持的模式「${newMode}」，请选择 browser 或 computer。`;
      }
      setMode(newMode);
      const label = newMode === "browser" ? "浏览器（Playwright）" : "桌面应用（Computer Use）";
      return `已切换到${label}模式。下次探索将使用新模式。`;
    },
  });

  // 删除功能地图中的指定节点
  useCopilotAction({
    name: "removeFeature",
    description: "从功能地图中删除指定的功能节点。用户说'删除XX功能/移除XX/不要这个功能'时调用。会删除该节点及其所有子节点。",
    parameters: [
      { name: "featureName", type: "string", description: "要删除的功能名称（模糊匹配）", required: true },
    ],
    handler: async ({ featureName }) => {
      if (!featureMap || !featureMap.children?.length) {
        return "功能地图为空，无需删除。";
      }
      // 在功能地图中查找匹配的节点路径
      const path = findNodePath(featureMap, featureName);
      if (!path) {
        return `未找到功能「${featureName}」，请确认名称。当前功能：${featureMap.children.map((c) => c.name).join("、")}`;
      }
      removeFeatureNode(path);
      return `已删除功能「${featureName}」及其子功能。`;
    },
  });

  // 查看功能地图摘要
  useCopilotAction({
    name: "getFeatureSummary",
    description: "获取当前功能地图的结构化摘要。用户说'有哪些功能/功能列表/总结一下/发现了什么'时调用。",
    parameters: [],
    handler: async () => {
      if (!featureMap) {
        return "尚未探索产品，功能地图为空。说\"探索\"开始分析。";
      }
      const summary = summarizeFeatureMap(featureMap);
      return `当前功能地图摘要：\n${summary}`;
    },
  });

  // 导出功能地图为 Markdown
  useCopilotAction({
    name: "exportFeatureMap",
    description: "将功能地图导出为 Markdown 格式文本。用户说'导出地图/下载地图/保存为文档/生成文档'时调用。",
    parameters: [
      { name: "format", type: "string", description: "导出格式: 'markdown'(默认) 或 'json'", required: false },
    ],
    handler: async ({ format }) => {
      if (!featureMap) {
        return "功能地图为空，无法导出。请先说\"探索\"生成功能地图。";
      }
      if (format === "json") {
        return `\`\`\`json\n${JSON.stringify(featureMap, null, 2)}\n\`\`\``;
      }
      const md = featureMapToMarkdown(featureMap, 0);
      return md;
    },
  });

  // 探索特定菜单/区域
  useCopilotAction({
    name: "exploreMenu",
    description: "探索产品的特定菜单或区域。用户说'探索设置页/看看侧边栏/分析XX菜单'时调用。会优先探索指定区域。",
    parameters: [
      { name: "menuName", type: "string", description: "要探索的菜单或区域名称，如'设置'、'个人中心'、'侧边栏'", required: true },
      { name: "maxPages", type: "number", description: "目标式探索最多访问多少个界面，默认20", required: false },
    ],
    handler: async ({ menuName, maxPages }) => {
      const exploreTarget = target;
      if (!exploreTarget) {
        return "请先设置目标产品。说\"setTarget\"设置URL或应用名。";
      }

      setActivePanel("progress");
      clearExploreScreenshots();

      const isComputer = mode === "computer" || !exploreTarget.startsWith("http");
      const taskId = crypto.randomUUID();
      const task: Task = {
        id: taskId,
        status: "running",
        url: exploreTarget,
        target: exploreTarget,
        mode: "explore",
        progress: 0,
        message: `正在探索「${menuName}」区域...`,
        stage: "exploring",
        steps: [],
        createdAt: Date.now(),
      };
      addTask(task);
      setCurrentTaskId(taskId);

      try {
        const abortController = new AbortController();
        setExploreAbortController(abortController);

        const response = await fetch("/api/explore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: !isComputer ? exploreTarget : undefined,
            app: isComputer ? exploreTarget : undefined,
            mode: isComputer ? "computer" : "browser",
            targetMenu: menuName,
            exploreMode: "targeted",
            maxPages: maxPages || 20,
            existingFeatureMap: featureMap || undefined,
          }),
          signal: abortController.signal,
        });

        if (!response.ok) {
          const err = await response.json();
          updateTask(taskId, { status: "error", message: err.error || "探索失败" });
          return `探索失败: ${err.error || "未知错误"}`;
        }

        const reader = response.body?.getReader();
        const decoder = new TextDecoder();
        let featureMapResult: FeatureNode | null = null;
        let totalSteps = 0;
        let streamErrorMessage: string | null = null;

        if (reader) {
          let buffer = "";
          let eventType = ""; // 在循环外部声明，避免跨 chunk 丢失
          let dataBuffer = ""; // 缓冲跨 chunk 分割的 data 行
          while (true) {
            if (streamErrorMessage) break;
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (line.startsWith("event: ")) {
                eventType = line.slice(7);
                dataBuffer = "";
              } else if (line.startsWith("data: ")) {
                dataBuffer = line.slice(6);
              } else if (line === "" && dataBuffer) {
                try {
                  const data = JSON.parse(dataBuffer);
                  switch (eventType) {
                    case "status":
                      updateTask(taskId, { message: data.message, progress: Math.min((data.round || 0) * 10, 90) });
                      break;
                    case "screenshot":
                      addExploreScreenshot({ round: data.round, image: data.image, url: data.url, title: data.title });
                      updateTask(taskId, { message: `正在分析: ${data.title || data.url}`, progress: Math.min(data.round * 10, 90) });
                      break;
                    case "feature_map_update":
                      if (data.featureMap) {
                        console.log("[SSE/exploreMenu] feature_map_update: 设置 featureMap, children数量:", data.featureMap.children?.length);
                        setFeatureMap(data.featureMap);
                        updateTask(taskId, { message: `功能地图已更新（第${data.round}轮）`, featureMap: data.featureMap });
                      } else {
                        console.warn("[SSE/exploreMenu] feature_map_update: data.featureMap 为空!");
                      }
                      break;
                    case "result":
                      console.log("[SSE/exploreMenu] result: featureMap =", data.featureMap ? `有数据(children:${data.featureMap.children?.length})` : "null", "steps:", data.steps);
                      featureMapResult = data.featureMap;
                      totalSteps = data.steps;
                      break;
                    case "error":
                      updateTask(taskId, { status: "error", message: data.message });
                      streamErrorMessage = data.message || "探索失败";
                      break;
                  }
                } catch (e) {
                  console.warn("[SSE] JSON 解析失败:", (e as Error).message, "data长度:", dataBuffer.length, "eventType:", eventType);
                }
                dataBuffer = "";
                if (streamErrorMessage) break;
              }
            }
          }
          // 处理残留
          if (buffer.startsWith("data: ") && dataBuffer) {
            dataBuffer += buffer.slice(6);
            try {
              const data = JSON.parse(dataBuffer);
              if (eventType === "result") {
                featureMapResult = data.featureMap;
                totalSteps = data.steps;
              }
            } catch { /* 忽略 */ }
          }
        }

        if (streamErrorMessage) {
          updateTask(taskId, { status: "error", message: streamErrorMessage });
          return streamErrorMessage;
        }

        if (featureMapResult) {
          console.log("[exploreMenu] 最终设置 featureMap, children:", featureMapResult.children?.length, "总节点:", countNodes(featureMapResult));
          setFeatureMap(featureMapResult);
          updateTask(taskId, { status: "completed", progress: 100, message: `「${menuName}」探索完成`, featureMap: featureMapResult });
          setActivePanel("home");
          const count = countNodes(featureMapResult);
          return `「${menuName}」区域探索完成！经过 ${totalSteps} 轮分析，发现 ${count} 个功能点。`;
        } else {
          updateTask(taskId, { status: "error", message: "未获得探索结果" });
          return "探索完成但未能生成功能地图，请重试。";
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          updateTask(taskId, { status: "stopped", message: "探索已停止" });
          return "探索已停止，已有结果已保留。";
        }
        updateTask(taskId, { status: "error", message: (err as Error).message });
        return `探索失败: ${(err as Error).message}`;
      } finally {
        setExploreAbortController(null);
      }
    },
  });

  // 删除任务
  useCopilotAction({
    name: "deleteTask",
    description: "删除指定的任务记录。用户说'删除任务/清空任务/移除任务'时调用。",
    parameters: [
      { name: "taskId", type: "string", description: "要删除的任务ID（8位短ID即可）", required: true },
    ],
    handler: async ({ taskId: shortId }) => {
      const matched = tasks.find((t) => t.id.startsWith(shortId as string));
      if (!matched) {
        return `未找到任务 ${shortId}。当前任务：${tasks.map((t) => t.id.slice(0, 8)).join("、")}`;
      }
      deleteTask(matched.id);
      return `任务 ${shortId} 已删除。`;
    },
  });
}

function countNodes(node: FeatureNode): number {
  return 1 + (node.children?.reduce((sum, c) => sum + countNodes(c), 0) || 0);
}

/** 在功能地图中查找匹配节点的路径索引 */
function findNodePath(root: FeatureNode, name: string): number[] | null {
  const lower = name.toLowerCase();
  // BFS 搜索
  const queue: Array<{ node: FeatureNode; path: number[] }> = (root.children || []).map((c, i) => ({ node: c, path: [i] }));
  while (queue.length > 0) {
    const { node, path } = queue.shift()!;
    if (node.name.toLowerCase().includes(lower)) {
      return path;
    }
    if (node.children) {
      for (let i = 0; i < node.children.length; i++) {
        queue.push({ node: node.children[i], path: [...path, i] });
      }
    }
  }
  return null;
}

/** 生成功能地图摘要 */
function summarizeFeatureMap(node: FeatureNode, depth = 0): string {
  const indent = "  ".repeat(depth);
  const bullet = depth === 0 ? "" : "- ";
  let result = `${indent}${bullet}${node.name}`;
  if (node.description) result += `：${node.description}`;
  if (node.children?.length) {
    result += ` (${node.children.length} 个子功能)`;
    result += "\n" + node.children.map((c) => summarizeFeatureMap(c, depth + 1)).join("\n");
  }
  return result;
}

/** 功能地图转 Markdown */
function featureMapToMarkdown(node: FeatureNode, depth: number): string {
  const prefix = "#".repeat(Math.min(depth + 1, 4)) + " ";
  let result = `${prefix}${node.name}\n`;
  if (node.description) result += `${node.description}\n`;
  if (node.children?.length) {
    result += "\n" + node.children.map((c) => featureMapToMarkdown(c, depth + 1)).join("\n");
  }
  return result;
}
