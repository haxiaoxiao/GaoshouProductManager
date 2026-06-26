import { create } from "zustand";
import { persist } from "zustand/middleware";

// ===== 类型定义 =====
export type PanelKey = "home" | "tasks" | "progress" | "result" | "path-editor" | "settings";
export type OutputType = "manual" | "video" | "both";
export type StepType = "click" | "input" | "scroll" | "hover" | "wait" | "keypress" | "navigate";
export type TaskStatus = "created" | "running" | "completed" | "error" | "stopped";

export interface TaskStep {
  name: string;
  status: "pending" | "running" | "done" | "error";
  detail?: string;
  startedAt?: number;
  endedAt?: number;
}

export interface PathStep {
  id: string;
  type: StepType;
  target?: string;
  value?: string;
  description?: string;
  highlight?: boolean;
}

export interface PathDraft {
  id: string;
  name: string;
  url?: string;
  steps: PathStep[];
  createdAt: number;
  updatedAt: number;
}

export interface FeatureNode {
  name: string;
  description?: string;
  children?: FeatureNode[];
}

export interface DemoStep {
  id: string;
  order: number;
  action: string;
  target: string;
  description: string;
  highlight?: boolean;
}

export interface Task {
  id: string;
  status: TaskStatus;
  url?: string;
  appPath?: string;
  target?: string;
  mode?: string;
  outputs?: OutputType;
  docs?: string[];
  source?: string;
  pathDraftId?: string;
  progress: number;
  message: string;
  stage: string;
  steps: TaskStep[];
  result?: { manualPath?: string; videoPath?: string; screenshots?: string[] };
  error?: string;
  featureMap?: FeatureNode;
  demoFlow?: DemoStep[];
  createdAt: number;
}

export interface CreateTaskInput {
  url?: string;
  appPath?: string;
  mode: string;
  outputs: OutputType;
  docs?: string[];
  source?: string;
  pathDraftId?: string;
}

// ===== Store 接口 =====
interface AppState {
  // 导航
  activePanel: PanelKey;
  setActivePanel: (panel: PanelKey) => void;

  // 产品目标
  target: string;
  setTarget: (target: string) => void;

  // 配置
  mode: string;
  setMode: (mode: string) => void;
  outputs: OutputType;
  setOutputs: (outputs: OutputType) => void;

  // 功能地图（AI 探索结果）
  featureMap: FeatureNode | null;
  setFeatureMap: (map: FeatureNode | null) => void;

  // 演示流程
  demoFlow: DemoStep[];
  setDemoFlow: (flow: DemoStep[]) => void;

  // 路径草稿
  drafts: PathDraft[];
  setDrafts: (drafts: PathDraft[]) => void;
  addDraft: (draft: PathDraft) => void;
  updateDraft: (id: string, patch: Partial<PathDraft>) => void;
  deleteDraft: (id: string) => void;

  // 任务列表
  tasks: Task[];
  setTasks: (tasks: Task[]) => void;
  addTask: (task: Task) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  deleteTask: (id: string) => void;

  // 当前任务
  currentTaskId: string | null;
  setCurrentTaskId: (id: string | null) => void;

  // 探索截图（临时，不持久化）
  exploreScreenshots: Array<{ round: number; image: string; url: string; title: string }>;
  addExploreScreenshot: (shot: { round: number; image: string; url: string; title: string }) => void;
  clearExploreScreenshots: () => void;

  // 探索中止控制
  exploreAbortController: AbortController | null;
  setExploreAbortController: (controller: AbortController | null) => void;
  stopExplore: () => void;

  // 功能地图删减
  removeFeatureNode: (path: number[]) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      activePanel: "home",
      setActivePanel: (panel) => set({ activePanel: panel }),

      target: "",
      setTarget: (target) => set({ target }),

      mode: "browser",
      setMode: (mode) => set({ mode }),
      outputs: "both",
      setOutputs: (outputs) => set({ outputs }),

      featureMap: null,
      setFeatureMap: (map) => set({ featureMap: map }),

      demoFlow: [],
      setDemoFlow: (flow) => set({ demoFlow: flow }),

      drafts: [],
      setDrafts: (drafts) => set({ drafts }),
      addDraft: (draft) => set((s) => ({ drafts: [draft, ...s.drafts] })),
      updateDraft: (id, patch) =>
        set((s) => ({
          drafts: s.drafts.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: Date.now() } : d)),
        })),
      deleteDraft: (id) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id) })),

      tasks: [],
      setTasks: (tasks) => set({ tasks }),
      addTask: (task) => set((s) => ({ tasks: [task, ...s.tasks] })),
      updateTask: (id, patch) =>
        set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      deleteTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),

      currentTaskId: null,
      setCurrentTaskId: (id) => set({ currentTaskId: id }),

      exploreScreenshots: [],
      addExploreScreenshot: (shot) => set((s) => ({ exploreScreenshots: [...s.exploreScreenshots, shot] })),
      clearExploreScreenshots: () => set({ exploreScreenshots: [] }),

      exploreAbortController: null,
      setExploreAbortController: (controller) => set({ exploreAbortController: controller }),
      stopExplore: () => set((s) => {
        if (s.exploreAbortController) {
          s.exploreAbortController.abort();
        }
        // 更新当前 running 的 explore 任务为 stopped
        const tasks = s.tasks.map((t) =>
          t.status === "running" && t.mode === "explore"
            ? { ...t, status: "stopped" as TaskStatus, message: "用户停止探索" }
            : t
        );
        return { exploreAbortController: null, tasks };
      }),

      removeFeatureNode: (path) => set((s) => {
        if (!s.featureMap) return {};
        const newMap = JSON.parse(JSON.stringify(s.featureMap)) as FeatureNode;
        // path 是从根节点开始的子节点索引路径，如 [0, 2] 表示 children[0].children[2]
        if (path.length === 0) {
          // 删除根节点本身 — 清空
          return { featureMap: { name: newMap.name, description: newMap.description, children: [] } };
        }
        let parent: FeatureNode = newMap;
        for (let i = 0; i < path.length - 1; i++) {
          parent = parent.children?.[path[i]] ?? parent;
        }
        if (parent.children) {
          parent.children.splice(path[path.length - 1], 1);
        }
        return { featureMap: newMap };
      }),
    }),
    {
      name: "pdg-app-store",
      partialize: (state) => ({
        target: state.target,
        mode: state.mode,
        outputs: state.outputs,
        featureMap: state.featureMap,
        demoFlow: state.demoFlow,
        drafts: state.drafts,
        tasks: state.tasks,
        currentTaskId: state.currentTaskId,
      }),
    }
  )
);