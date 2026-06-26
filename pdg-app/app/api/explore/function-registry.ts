/**
 * FunctionRegistry — 统一功能接口注册表
 *
 * 注册所有可操作功能，提供 JSON Schema 描述
 * 供 LLM 通过 CopilotKit action 调用
 * 支持 CRUD：list / get / execute / register
 */

// ─── 类型定义 ──────────────────────────────────────────────────────

export interface FunctionDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
  returns: Record<string, unknown>; // JSON Schema
  handler: string; // 处理函数标识
}

// ─── 内置功能定义 ───────────────────────────────────────────────────

const BUILTIN_FUNCTIONS: FunctionDef[] = [
  {
    name: "explore",
    description: "启动产品探索流程",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "URL或应用路径" },
        mode: { enum: ["browser", "computer"], description: "探索模式" },
      },
      required: ["target"],
    },
    returns: {
      type: "object",
      properties: {
        featureMap: { type: "object", description: "功能地图" },
        steps: { type: "number", description: "探索步数" },
      },
    },
    handler: "explore:start",
  },
  {
    name: "click",
    description: "点击指定坐标或元素",
    parameters: {
      type: "object",
      properties: {
        coordinates: {
          type: "array",
          items: { type: "number" },
          description: "点击坐标 [x, y]",
        },
        target: { type: "string", description: "元素文本或CSS选择器" },
      },
    },
    returns: {
      type: "object",
      properties: { success: { type: "boolean" } },
    },
    handler: "action:click",
  },
  {
    name: "type",
    description: "在当前位置输入文本",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "要输入的文本" },
      },
      required: ["text"],
    },
    returns: {
      type: "object",
      properties: { success: { type: "boolean" } },
    },
    handler: "action:type",
  },
  {
    name: "screenshot",
    description: "截取当前屏幕/页面截图",
    parameters: { type: "object", properties: {} },
    returns: {
      type: "object",
      properties: {
        image: { type: "string", format: "base64", description: "截图base64" },
      },
    },
    handler: "action:screenshot",
  },
  {
    name: "setTarget",
    description: "设置探索目标（URL或应用路径）",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "目标URL或应用路径" },
        mode: { enum: ["browser", "computer"], description: "探索模式" },
      },
      required: ["target"],
    },
    returns: {
      type: "object",
      properties: { success: { type: "boolean" } },
    },
    handler: "explore:setTarget",
  },
  {
    name: "getFeatureMap",
    description: "获取当前功能地图",
    parameters: { type: "object", properties: {} },
    returns: {
      type: "object",
      properties: { featureMap: { type: "object", description: "功能地图" } },
    },
    handler: "explore:getFeatureMap",
  },
  {
    name: "getElement",
    description: "获取指定UI元素详情",
    parameters: {
      type: "object",
      properties: {
        elementId: { type: "string", description: "元素ID" },
      },
      required: ["elementId"],
    },
    returns: {
      type: "object",
      properties: { element: { type: "object", description: "元素详情" } },
    },
    handler: "registry:getElement",
  },
  {
    name: "listElements",
    description: "列出指定页面的所有UI元素",
    parameters: {
      type: "object",
      properties: {
        pageFingerprint: { type: "string", description: "页面指纹" },
        appName: { type: "string", description: "应用名" },
      },
    },
    returns: {
      type: "object",
      properties: { elements: { type: "array", description: "元素列表" } },
    },
    handler: "registry:listElements",
  },
  {
    name: "scroll",
    description: "滚动页面",
    parameters: {
      type: "object",
      properties: {
        direction: { enum: ["up", "down"], description: "滚动方向" },
        amount: { type: "number", description: "滚动量（像素）" },
      },
    },
    returns: {
      type: "object",
      properties: { success: { type: "boolean" } },
    },
    handler: "action:scroll",
  },
  {
    name: "navigate",
    description: "导航到指定URL",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "目标URL" },
      },
      required: ["url"],
    },
    returns: {
      type: "object",
      properties: { success: { type: "boolean" } },
    },
    handler: "action:navigate",
  },
];

// ─── FunctionRegistry 类 ───────────────────────────────────────────

export class FunctionRegistry {
  private functions: Map<string, FunctionDef> = new Map();

  constructor() {
    // 注册内置功能
    for (const func of BUILTIN_FUNCTIONS) {
      this.functions.set(func.name, func);
    }
  }

  /**
   * 列出所有已注册功能
   */
  list(): FunctionDef[] {
    return Array.from(this.functions.values());
  }

  /**
   * 查询单个功能的 Schema
   */
  get(name: string): FunctionDef | null {
    return this.functions.get(name) || null;
  }

  /**
   * 注册新功能
   */
  register(func: FunctionDef): void {
    this.functions.set(func.name, func);
  }

  /**
   * 执行指定功能
   * 根据 handler 标识路由到对应处理函数
   */
  async execute(
    name: string,
    params: Record<string, unknown>
  ): Promise<{ success: boolean; result?: unknown; error?: string }> {
    const funcDef = this.functions.get(name);
    if (!funcDef) {
      return { success: false, error: `Function "${name}" not found` };
    }

    try {
      const result = await this.dispatchHandler(funcDef.handler, params);
      return { success: true, result };
    } catch (err) {
      return {
        success: false,
        error: (err as Error).message,
      };
    }
  }

  /**
   * 分发 handler 到实际执行函数
   */
  private async dispatchHandler(
    handler: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    // handler 格式："module:action"，如 "explore:start", "action:click"
    const [module, action] = handler.split(":");

    switch (module) {
      case "explore":
        return this.handleExplore(action, params);
      case "action":
        return this.handleAction(action, params);
      case "registry":
        return this.handleRegistry(action, params);
      default:
        throw new Error(`Unknown handler module: ${module}`);
    }
  }

  private async handleExplore(
    action: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    switch (action) {
      case "start":
        // 实际执行由 /api/explore 路由处理，这里返回触发信息
        return { triggered: true, target: params.target, mode: params.mode || "browser" };
      case "setTarget":
        return { target: params.target, mode: params.mode || "browser" };
      case "getFeatureMap":
        // 需要从外部注入，返回占位
        return { featureMap: null, note: "Use /api/explore for actual feature map" };
      default:
        throw new Error(`Unknown explore action: ${action}`);
    }
  }

  private async handleAction(
    action: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    // 基础操作返回参数确认（实际执行由 explore 循环处理）
    return { action, params, executed: true };
  }

  private async handleRegistry(
    action: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    // registry 操作由 /api/registry 路由处理
    return { action, params, note: "Use /api/registry for actual CRUD" };
  }
}

// ─── 单例 ──────────────────────────────────────────────────────────

let _instance: FunctionRegistry | null = null;

export function getFunctionRegistry(): FunctionRegistry {
  if (!_instance) {
    _instance = new FunctionRegistry();
  }
  return _instance;
}