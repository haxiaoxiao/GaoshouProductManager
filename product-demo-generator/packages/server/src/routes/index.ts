/**
 * REST API Routes
 */

import type { FastifyInstance } from 'fastify';
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises';
import { existsSync, createReadStream } from 'node:fs';
import { resolve, extname, basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { broadcastProgress } from '../ws/index.js';

interface TaskRecord {
  id: string;
  status: 'created' | 'running' | 'completed' | 'error';
  url?: string;
  appPath?: string;
  mode?: string;
  outputs?: 'manual' | 'video' | 'both';
  outputDir?: string;
  docs?: string[];
  source?: string;
  pathDraftId?: string;
  result?: Record<string, unknown>;
  error?: string;
  createdAt: number;
}

interface PathDraft {
  id: string;
  name: string;
  url?: string;
  steps: PathStep[];
  createdAt: number;
  updatedAt: number;
}

interface PathStep {
  id: string;
  type: 'click' | 'input' | 'scroll' | 'hover' | 'wait' | 'keypress' | 'navigate';
  target?: string;
  value?: string;
  description?: string;
  highlight?: boolean;
}

const tasks = new Map<string, TaskRecord>();
const pathDrafts = new Map<string, PathDraft>();

/** 限制文件路径必须在 cwd 或其子目录下（防越权访问） */
function safeFilePath(input: string): string | null {
  try {
    const abs = resolve(process.cwd(), input);
    const cwd = process.cwd();
    if (!abs.startsWith(cwd)) return null;
    if (!existsSync(abs)) return null;
    return abs;
  } catch {
    return null;
  }
}

export function registerRoutes(server: FastifyInstance): void {
  // ===== Tasks API =====
  server.post('/api/tasks', async (request) => {
    const body = request.body as {
      url?: string;
      appPath?: string;
      mode?: string;
      interactionMode?: string;
      outputDir?: string;
      outputs?: 'manual' | 'video' | 'both';
      docs?: string[];
      source?: string;
      pathDraftId?: string;
      reuseScreenshots?: boolean;
    };
    const id = crypto.randomUUID();
    const task: TaskRecord = {
      id,
      status: 'created',
      url: body.url,
      appPath: body.appPath,
      mode: body.mode,
      outputs: body.outputs || 'both',
      outputDir: body.outputDir || './output',
      docs: body.docs,
      source: body.source,
      pathDraftId: body.pathDraftId,
      createdAt: Date.now(),
    };
    tasks.set(id, task);

    // 异步执行 Pipeline
    (async () => {
      try {
        task.status = 'running';
        broadcastProgress({ taskId: id, stage: 'init', percent: 0, message: '任务启动...' });

        const { Pipeline } = await import('@pdg/core');
        const pipeline = new Pipeline();
        pipeline.onProgress((progress) => {
          broadcastProgress({ taskId: id, ...progress });
        });

        const result = await pipeline.execute({
          id,
          url: body.url,
          appPath: body.appPath,
          mode: (body.mode || 'auto') as 'browser' | 'computer' | 'auto',
          interactionMode: (body.interactionMode || 'semi-auto') as 'auto' | 'script' | 'semi-auto',
          outputDir: body.outputDir || './output',
          outputs: body.outputs || 'both',
          docs: body.docs,
          source: body.source,
          reuseScreenshots: body.reuseScreenshots,
        });

        task.status = 'completed';
        task.result = result as Record<string, unknown>;
        broadcastProgress({ taskId: id, stage: 'complete', percent: 100, message: '任务完成', result });
      } catch (err) {
        task.status = 'error';
        task.error = (err as Error).message;
        broadcastProgress({ taskId: id, stage: 'error', percent: -1, message: (err as Error).message });
      }
    })();

    return { id, status: 'created' };
  });

  server.get('/api/tasks', async () => {
    return { tasks: Array.from(tasks.values()) };
  });

  server.get('/api/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const task = tasks.get(id);
    if (!task) { reply.code(404); return { error: 'Task not found' }; }
    return task;
  });

  server.delete('/api/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!tasks.has(id)) { reply.code(404); return { error: 'Task not found' }; }
    tasks.delete(id);
    return { success: true };
  });

  // ===== Files API：受限文件下载/预览 =====
  server.get('/api/files', async (request, reply) => {
    const { path } = request.query as { path?: string };
    if (!path) { reply.code(400); return { error: 'path is required' }; }
    const safe = safeFilePath(path);
    if (!safe) { reply.code(403); return { error: 'invalid or non-existent path' }; }

    const fileStat = await stat(safe);
    if(!fileStat.isFile()) { reply.code(400); return { error: 'not a file' }; }

    const ext = extname(safe).toLowerCase();
    const mime: Record<string, string> = {
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.gif': 'image/gif', '.webp': 'image/webp',
      '.mp4': 'video/mp4', '.webm': 'video/webm',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.md': 'text/markdown; charset=utf-8',
     '.txt': 'text/plain; charset=utf-8',
      '.json': 'application/json',
      '.yaml': 'text/yaml', '.yml': 'text/yaml',
    };
    reply.header('Content-Type', mime[ext] || 'application/octet-stream');
    reply.header('Content-Length', fileStat.size);
    reply.header('Content-Disposition', `inline; filename="${basename(safe)}"`);
    return reply.send(createReadStream(safe));
  });

  // ===== Config API =====
  server.get('/api/config', async () => {
    const { loadAndValidateConfig } = await import('@pdg/core');
    const { config, validation } = await loadAndValidateConfig();
    return { config, validation };
  });

  server.put('/api/config', async (request, reply) => {
    try {
      const body = request.body as Record<string, unknown>;
      const toml = await import('@iarna/toml');
      const configPath = resolve(process.cwd(), 'config.toml');

      // 读取现有配置 -> 合并 -> 写回
      let existing: Record<string, unknown> = {};
      if (existsSync(configPath)) {
        const text = await readFile(configPath, 'utf-8');
        existing = (toml as { parse: (s: string) => Record<string, unknown> }).parse(text);
      }
      const merged = deepMerge(existing, body);
      const tomlText = (toml as { stringify: (o: Record<string, unknown>) => string }).stringify(merged);
      await writeFile(configPath, tomlText, 'utf-8');
      return { success: true, path: configPath };
    } catch (err) {
      reply.code(500);
      return { error: (err as Error).message };
    }
  });

  // ===== Paths API：路径草稿 CRUD =====
  server.get('/api/paths', async () => {
    return { paths: Array.from(pathDrafts.values()) };
  });

  server.get('/api/paths/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const draft = pathDrafts.get(id);
    if (!draft) { reply.code(404); return { error: 'Path draft not found' }; }
    return draft;
  });

  server.post('/api/paths', async (request) => {
    const body = request.body as Partial<PathDraft>;
    const id = crypto.randomUUID();
    const draft: PathDraft = {
      id,
      name: body.name || `Path ${new Date().toLocaleString()}`,
      url: body.url,
      steps: body.steps || [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    pathDrafts.set(id, draft);
    return draft;
  });

  server.put('/api/paths/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const draft = pathDrafts.get(id);
    if (!draft) { reply.code(404); return { error: 'Not found' }; }
    const body = request.body as Partial<PathDraft>;
    Object.assign(draft, body, { id, updatedAt: Date.now() });
    return draft;
  });

  server.delete('/api/paths/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!pathDrafts.has(id)) { reply.code(404); return { error: 'Not found' }; }
    pathDrafts.delete(id);
    return { success: true };
  });

  server.post('/api/paths/explore', async (request, reply) => {
    const body = request.body as { url?: string };
    if (!body.url) return { error: 'url is required' };

    const target = body.url;
    const isApp = !target.startsWith('http');
    const id = crypto.randomUUID();

    // 尝试调用 LLM 生成探索路径
    try {
      const { loadAndValidateConfig, LLMService } = await import('@pdg/core');
      const { config } = await loadAndValidateConfig();
      const llm = new LLMService();
      llm.initFromConfig(config);

      const prompt = isApp
        ? `你是一个产品演示专家。用户要为桌面应用 "${target}" 创建产品演示材料。
请规划一个典型的演示操作路径（5-15步），覆盖该应用的核心功能。
每一步用 JSON 格式返回，字段: type(click|input|scroll|hover|wait|keypress|navigate), target(操作目标描述), value(输入值，可选), description(中文描述)。
只返回 JSON 数组，不要其他内容。`
        : `你是一个产品演示专家。用户要为网站 "${target}" 创建产品演示材料。
请规划一个典型的演示操作路径（5-15步），模拟新用户首次使用的完整体验流程。
每一步用 JSON 格式返回，字段: type(click|input|scroll|hover|wait|keypress|navigate), target(CSS选择器或描述), value(输入值，可选), description(中文描述)。
第一步必须是 navigate 到该 URL。只返回 JSON 数组，不要其他内容。`;

      const resp = await llm.chat([{ role: 'user', content: prompt }]);
      const content = resp.content || '';

      // 解析 LLM 返回的 JSON 数组
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      let steps: PathStep[] = [];
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as any[];
        steps = parsed.map((s: any) => ({
          id: crypto.randomUUID(),
          type: s.type || 'click',
          target: s.target,
          value: s.value,
          description: s.description || '',
          highlight: false,
        }));
      }

      // 如果解析失败，至少返回基础步骤
      if (steps.length === 0) {
        steps = isApp
          ? [
              { id: crypto.randomUUID(), type: 'navigate', target: target, description: `启动 ${target}` },
              { id: crypto.randomUUID(), type: 'wait', value: '3000', description: '等待应用加载' },
            ]
          : [
              { id: crypto.randomUUID(), type: 'navigate', target: target, description: '打开页面' },
              { id: crypto.randomUUID(), type: 'wait', value: '2000', description: '等待加载' },
            ];
      }

      const draft: PathDraft = {
        id,
        name: isApp ? `${basename(target).replace(/\.app$/, '')} 演示路径` : `${new URL(target).hostname} 演示路径`,
        url: target,
        steps,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      pathDrafts.set(id, draft);
      return { status: 'ok', draftId: id, draft };

    } catch (err) {
      // LLM 调用失败时，返回基础桩数据（不阻塞用户）
      const draft: PathDraft = {
        id,
        name: isApp ? `${basename(target).replace(/\.app$/, '')} 演示路径` : `Explore ${target}`,
        url: target,
        steps: isApp
          ? [
              { id: crypto.randomUUID(), type: 'navigate', target, description: `启动 ${target}` },
              {id: crypto.randomUUID(), type: 'wait', value: '3000', description: '等待应用加载' },
              { id: crypto.randomUUID(), type: 'click', target: '主界面按钮', description: '点击核心功能入口' },
            ]
          : [
              { id: crypto.randomUUID(), type: 'navigate', target, description: '打开页面' },
              { id: crypto.randomUUID(), type: 'wait', value: '2000', description: '等待加载' },
              { id: crypto.randomUUID(), type: 'click', target: '导航菜单', description: '浏览主要功能' },
            ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      pathDrafts.set(id, draft);
      return {
        status: 'ok',
        draftId: id,
        draft,
        warning: `LLM 调用失败(${(err as Error).message})，已生成基础路径模板，请手动编辑`,
      };
    }
  });

  // ===== File Upload API =====
  // 支持多文件上传：返回服务端绝对路径列表，供前端写入 docs / appPath
  server.post('/api/upload', async (request, reply) => {
    try {
      const uploadDir = resolve(process.cwd(), 'uploads');
      if (!existsSync(uploadDir)) {
        await mkdir(uploadDir, { recursive: true });
      }
      const saved: { name: string; path: string; size: number; type: string }[] = [];
      const parts = request.parts();
      for await (const part of parts) {
        if (part.type !== 'file') continue;
        const ext = extname(part.filename) || '';
        const safeName = part.filename.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
        const fileName = `${Date.now()}_${randomUUID().slice(0, 8)}_${safeName}`;
        const filePath = join(uploadDir, fileName);
        await pipeline(part.file, createWriteStream(filePath));
        const st = await stat(filePath);
        saved.push({
          name: part.filename,
          path: filePath,
          size: st.size,
          type: ext.toLowerCase().replace(/^\./, ''),
        });
      }
      return { status: 'ok', files: saved };
    } catch (err) {
      reply.code(500);
      return { status: 'error', message: (err as Error).message };
    }
  });

  // ===== macOS Finder 文件选择器 =====
  server.post('/api/picker/app', async (_request, reply) => {
    try {
      const { execFile } = await import('node:child_process');
      const script = 'set appFile to choose file of type {"com.apple.application-bundle", "public.unix-executable"} with prompt "选择一个应用程序"\nreturn POSIX path of appFile';
      return new Promise((resolve) => {
        execFile('osascript', ['-e', script], { timeout: 60000 }, (err, stdout, stderr) => {
          if (err) {
            resolve({ status: 'error', message: (stderr || err.message || '用户取消选择').trim() });
            return;
          }
          resolve({ status: 'ok', path: stdout.trim() });
        });
      });
    } catch (err) {
      return { status: 'error', message: (err as Error).message };
    }
  });

  // ===== macOS Finder 文件夹选择器 =====
  server.post('/api/picker/folder', async (_request, reply) => {
    try {
      const { execFile } = await import('node:child_process');
      const script = 'set folderPath to choose folder with prompt "选择一个文件夹"\nreturn POSIX path of folderPath';
      return new Promise((resolve) => {
        execFile('osascript', ['-e', script], { timeout: 60000 }, (err, stdout, stderr) => {
          if (err) {
            resolve({ status: 'error', message: (stderr || err.message || '用户取消选择').trim() });
            return;
          }
          resolve({ status: 'ok', path: stdout.trim() });
        });
      });
    } catch (err) {
      return { status: 'error', message: (err as Error).message };
    }
  });

}

/** 深度合并对象 - 用于配置增量更新 */
function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const out = { ...target };
  for (const key of Object.keys(source)) {
    const sv = source[key];
    const tv = out[key];
    if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
      out[key] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>);
    } else {
      out[key] = sv;
    }
  }
  return out;
}