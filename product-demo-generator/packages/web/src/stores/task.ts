import { create } from 'zustand';

export type OutputType = 'manual' | 'video' | 'both';
export type StepType = 'click' | 'input' | 'scroll' | 'hover' | 'wait' | 'keypress' | 'navigate';

export interface TaskStep {
  name: string;
  status: 'pending' | 'running' | 'done' | 'error';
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

export interface Task {
  id: string;
  status: 'created' | 'running' | 'completed' | 'error';
  url?: string;
  appPath?: string;
  mode?: string;
  outputs?: OutputType;
  docs?: string[];
  source?: string;
  pathDraftId?: string;
  progress: number;
  message: string;
  stage:string;
  steps: TaskStep[];
  result?: { manualPath?: string; videoPath?: string; screenshots?: string[] };
  error?: string;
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
  reuseScreenshots?: boolean;
}

interface TaskState {
  tasks: Task[];
  drafts: PathDraft[];
  currentTaskId: string | null;
  ws: WebSocket | null;

  createTask: (input: CreateTaskInput) => Promise<string>;
  fetchTasks: () => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  retryTask: (id: string, overrides?: Partial<CreateTaskInput>) => Promise<string>;

  fetchDrafts: () => Promise<void>;
  createDraft: (data: Partial<PathDraft>) => Promise<PathDraft>;
  updateDraft: (id: string, data: Partial<PathDraft>) => Promise<PathDraft>;
  deleteDraft: (id: string) => Promise<void>;
  exploreDraft: (url: string) => Promise<PathDraft>;

  connectWS: () => void;
  disconnectWS: () => void;
}

const API_BASE = '/api';

export const useTaskStore = create<TaskState>((set, get) => ({
  tasks: [],
  drafts: [],
  currentTaskId: null,
  ws: null,

  createTask: async (input) => {
    const resp = await fetch(`${API_BASE}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await resp.json();
    const task: Task = {
      id: data.id,
      status: 'created',
      url: input.url,
      appPath: input.appPath,
      mode: input.mode,
      outputs: input.outputs,
      docs: input.docs,
      source: input.source,
      pathDraftId: input.pathDraftId,
      progress: 0,
      message: '任务已创建',
      stage: 'init',
      steps: [],
      createdAt: Date.now(),
    };
    set(state => ({ tasks: [task, ...state.tasks], currentTaskId: data.id }));
    return data.id;
  },

  fetchTasks: async () => {
    const resp = await fetch(`${API_BASE}/tasks`);
    const data = await resp.json();
    set({ tasks: data.tasks || [] });
  },

  deleteTask: async (id) => {
    await fetch(`${API_BASE}/tasks/${id}`, { method: 'DELETE' });
    set(state => ({ tasks: state.tasks.filter(t => t.id !== id) }));
  },

  retryTask: async (id, overrides) => {
    const task = get().tasks.find(t => t.id === id);
    if (!task) throw new Error('Task not found');
    return get().createTask({
      url: task.url,
      appPath: task.appPath,
      mode: task.mode || 'auto',
      outputs: task.outputs || 'both',
      docs: task.docs,
      source: task.source,
      pathDraftId: task.pathDraftId,
      ...overrides,
    });
  },

  fetchDrafts: async () => {
    const resp = await fetch(`${API_BASE}/paths`);
    const data = await resp.json();
    set({ drafts: data.paths || [] });
  },

  createDraft: async (data) => {
    const resp = await fetch(`${API_BASE}/paths`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const draft: PathDraft = await resp.json();
    set(state => ({ drafts: [draft, ...state.drafts] }));
    return draft;
  },

  updateDraft: async (id, data) => {
    const resp = await fetch(`${API_BASE}/paths/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const updated: PathDraft = await resp.json();
    set(state => ({ drafts: state.drafts.map(d => d.id === id ? updated : d) }));
    return updated;
  },

  deleteDraft: async (id) => {
    await fetch(`${API_BASE}/paths/${id}`, { method: 'DELETE' });
    set(state => ({ drafts: state.drafts.filter(d => d.id !== id) }));
  },

  exploreDraft: async (url) => {
    const resp = await fetch(`${API_BASE}/paths/explore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await resp.json();
    const draft = data.draft as PathDraft;
    set(state => ({ drafts: [draft, ...state.drafts.filter(d => d.id !== draft.id)] }));
    return draft;
  },

  connectWS: () => {
    // 如果已经有连接，不重复创建
    const existing = get().ws;
    if (existing && existing.readyState <= 1) return;

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${protocol}//${location.host}/ws`);
    } catch (e) {
      console.warn('[WS] connection failed:', e);
      setTimeout(() => get().connectWS(), 5000);
      return;
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'progress') {
          set(state => ({
            tasks: state.tasks.map(t =>
            t.id === msg.taskId
                ? {
                    ...t,
                    progress: msg.percent ?? t.progress,
                    message: msg.message ?? t.message,
                    stage: msg.stage ?? t.stage,
                    status: msg.stage === 'complete' ? 'completed'
                      : msg.stage === 'error' ? 'error'
                      : 'running',
                    steps: msg.steps ?? t.steps,
                    result: msg.result ?? t.result,
                    error: msg.stage === 'error' ? msg.message : t.error,
                  }
                : t
            ),
          }));
        }
      } catch { /* ignore */ }
    };

    ws.onerror = () => { /* silently handle */ };

    ws.onclose = () => {
      set({ ws: null });
      setTimeout(() => get().connectWS(), 5000);
    };

    set({ ws });
  },

  disconnectWS: () => {
    const { ws } = get();
    if (ws && ws.readyState <= 1) {
      ws.close();
    }
    set({ ws: null });
  },
}));