/**
 * AI Chat SSE - 多阶段探索：功能结构 → 演示流程 → 审核反馈
 * 
 * 核心能力：
 * - 系统提示词：AI 始终知道自己是"产品演示生成助手"
 * - 上下文记忆：完整消息历史 + 工作区状态感知
 * - 多阶段流式交互：explore → feature_map → generate_flow → reviewing → confirmed
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

interface ChatMessage { id: string; role: 'user' | 'assistant' | 'system'; content: string; timestamp: number; }
interface FeatureNode { name: string; description?: string; children?: FeatureNode[]; }
interface DemoStep { id: string; order: number; action: string; target: string; description: string; highlight?: boolean; }

/** 工作区上下文：前端推送，AI 可感知左侧操作区域的状态 */
interface WorkspaceContext {
  currentPage: string;          // 当前页面: home/tasks/progress/result/path-editor/settings
  target?: string;              // 当前选择的产品 URL/App
  mode?: string;                // 操作模式: browser/computer/auto
  outputs?: string;             // 产出类型: manual/video/both
  taskCount?: number;           // 任务数量
  recentTasks?: Array<{         // 最近任务摘要
    id: string; status: string; target?: string; progress: number;
  }>;
  activeTaskId?: string;        // 当前查看的任务
  pathDrafts?: Array<{          // 路径草稿摘要
    id: string; name: string; stepCount: number;
  }>;
  uploadedDocs?: string[];      // 已上传文档名
  customInstructions?: string;  // 用户自定义指令
}

interface ChatSession {
  id: string; target: string;
  stage: 'idle' | 'exploring' | 'feature_map' | 'demo_flow' | 'reviewing' | 'confirmed';
  messages: ChatMessage[];
  featureMap?: FeatureNode; demoFlow?: DemoStep[];
  workspaceContext?: WorkspaceContext;
  createdAt: number;
}

// ===== 系统提示词模板 =====
function buildSystemPrompt(session: ChatSession): string {
  const ctx = session.workspaceContext;
  const stageDescriptions: Record<string, string> = {
    idle: '等待用户选择产品并开始探索',
    exploring: '正在分析产品功能结构',
    feature_map: '功能结构图已生成，等待用户决定下一步',
    demo_flow: '正在基于功能图生成演示流程',
    reviewing: '演示流程已生成，等待用户审核确认',
    confirmed: '演示流程已确认，可以开始录制',
  };

  let prompt = `你是 **PDG AI 助手**（Product Demo Generator），一个专业的产品演示材料生成助手。

## 你的核心职责
1. **探索产品功能**：分析目标产品的功能结构，生成详细的功能地图（到按钮级别）
2. **规划演示流程**：基于功能地图设计 8-12 步演示操作流程
3. **协助用户审核**：回答问题、调整流程、提供专业建议
4. **生成演示材料**：帮助用户生成产品演示手册和视频

## 当前状态
- 目标产品: ${session.target || '未选择'}
- 工作阶段: ${stageDescriptions[session.stage] || session.stage}
- 功能图: ${session.featureMap ? `已生成 (${countNodes(session.featureMap)} 个功能点)` : '未生成'}
- 演示流程: ${session.demoFlow ? `已生成 (${session.demoFlow.length} 步)` : '未生成'}`;

  // 工作区上下文
  if (ctx) {
    prompt += `\n\n## 用户工作区状态（实时感知）
- 当前页面: ${ctx.currentPage || '未知'}
- 操作模式: ${ctx.mode || '未选择'}
- 产出类型: ${ctx.outputs || '未选择'}`;
    if (ctx.taskCount) prompt += `\n- 任务数量: ${ctx.taskCount}`;
    if (ctx.activeTaskId) prompt += `\n- 正在查看任务: ${ctx.activeTaskId}`;
    if (ctx.recentTasks?.length) {
      prompt += `\n- 最近任务: ${ctx.recentTasks.map(t => `${t.target||t.id.slice(0,8)}(${t.status},${t.progress}%)`).join(', ')}`;
    }
    if (ctx.pathDrafts?.length) {
      prompt += `\n- 路径草稿: ${ctx.pathDrafts.map(d => `${d.name}(${d.stepCount}步)`).join(', ')}`;
    }
    if (ctx.uploadedDocs?.length) {
      prompt += `\n- 已上传文档: ${ctx.uploadedDocs.join(', ')}`;
    }
    if (ctx.customInstructions) {
      prompt += `\n- 用户自定义指令: ${ctx.customInstructions}`;
    }
  }

  prompt += `

## 行为准则
- 始终用中文回复，简洁专业
- 主动引导用户完成产品演示的完整流程：选产品 → 探索 → 生成流程 → 审核 → 确认
- 当用户提问关于工作区的内容时，结合你感知到的工作区状态回答
- 如果用户切换了页面或修改了配置，主动提及并确认是否需要调整
- 演示流程要覆盖产品的核心亮点功能，步骤之间有逻辑连贯性
- 当功能图或流程已生成时，主动询问用户是否满意、需要调整`;

  return prompt;
}

const sessions = new Map<string, ChatSession>();

export function registerChatRoutes(server: FastifyInstance): void {
  // 创建会话
  server.post('/api/chat/session', async (request) => {
    const body = request.body as { target?: string; sessionId?: string; context?: WorkspaceContext };
    if (body.sessionId && sessions.has(body.sessionId)) return { status: 'ok', session: sessions.get(body.sessionId) };
    const id = crypto.randomUUID(), t = body.target || '';
    const session: ChatSession = {
      id, target: t, stage: 'idle',
      workspaceContext: body.context,
      messages: [{ id: crypto.randomUUID(), role: 'assistant',
        content: t ? `你好！我来帮你为 **${t}** 创建产品演示。\n\n我会先探索功能结构，生成功能地图，再规划演示流程供你审核。\n\n点击「开始探索」启动。`
          : '你好！我是 PDG AI 助手，专门帮你生成产品演示材料。\n\n请在左侧输入产品 URL 或应用路径，我来帮你探索和规划。',
        timestamp: Date.now() }],
      createdAt: Date.now(),
    };
    sessions.set(id, session);
    return { status: 'ok', session };
  });

  // 更新工作区上下文（前端定期推送，不触发 AI 回复）
  server.put('/api/chat/session/:id/context', async (request, reply) => {
    const { id } = request.params as { id: string };
    const session = sessions.get(id);
    if (!session) { reply.code(404); return { error: 'Session not found' }; }
    const body = request.body as WorkspaceContext;
    session.workspaceContext = { ...session.workspaceContext, ...body };
    return { status: 'ok' };
  });

  // 发送消息（SSE 流式响应）
  server.post('/api/chat/message', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { sessionId: string; content: string; action?: string; context?: WorkspaceContext };
    const session = sessions.get(body.sessionId);
    if (!session) { reply.code(404); return { error: 'Session not found' }; }

    // 更新工作区上下文（随消息一起推送）
    if (body.context) {
      session.workspaceContext = { ...session.workspaceContext, ...body.context };
    }

    session.messages.push({ id: crypto.randomUUID(), role: 'user', content: body.content || body.action || '', timestamp: Date.now() });

    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    const send = (event: string, data: unknown) => { reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };

    try {
      const { loadAndValidateConfig, LLMService } = await import('@pdg/core');
      const { config } = await loadAndValidateConfig();
      const llm = new LLMService(); llm.initFromConfig(config);
      const action = body.action || 'chat';

      if (action === 'explore') await handleExplore(session, llm, send);
      else if (action === 'generate_flow') await handleGenerateFlow(session, llm, send);
      else if (action === 'confirm' || body.content.match(/^(确认|ok|好的|开始录制|没问题)/i)) {
        session.stage = 'confirmed'; send('stage', { stage: 'confirmed' });
        send('chunk', { text: '演示流程已确认！可以在左侧点击「开始录制」执行。' });
      } else await handleChat(session, llm, send, body.content);
    } catch (err) { send('error', { message: (err as Error).message }); }

    send('done', { sessionId: session.id, stage: session.stage });
    reply.raw.end();
  });

  // 获取会话信息
  server.get('/api/chat/session/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const session = sessions.get(id);
    if (!session) { reply.code(404); return { error: 'Not found' }; }
    return { status: 'ok', session };
  });
}

async function llmChat(llm: any, messages: any[], ms = 180000): Promise<any> {
  return Promise.race([llm.chat(messages), new Promise((_, rej) => setTimeout(() => rej(new Error(`LLM超时(${ms/1000}s)`)), ms))]);
}

/** 构建带系统提示的完整消息上下文 */
function buildChatContext(session: ChatSession, maxHistory = 12): any[] {
  const systemPrompt = buildSystemPrompt(session);
  const history = session.messages
    .filter(m => m.role !== 'system') // 过滤旧的 system 消息
    .slice(-maxHistory)
    .map(m => ({ role: m.role, content: m.content }));
  return [{ role: 'system', content: systemPrompt }, ...history];
}

async function handleExplore(session: ChatSession, llm: any, send: Function) {
  session.stage = 'exploring'; send('stage', { stage: 'exploring' });
  send('chunk', { text: '正在探索产品功能结构...\n\n' });
  const isApp = !session.target.startsWith('http'), target = session.target;
  try {
    const prompt = isApp
      ? `分析桌面应用"${target}"的功能结构。列出主要功能模块和子功能，用JSON树形返回：\n{"name":"应用名","description":"简介","children":[{"name":"模块","description":"说明","children":[{"name":"功能点","description":"说明"}]}]}\n只返回JSON。`
      : `分析网站"${target}"的功能结构。列出主要功能模块和子功能，用JSON树形返回：\n{"name":"网站名","description":"简介","children":[{"name":"模块","description":"说明","children":[{"name":"功能点","description":"说明"}]}]}\n只返回JSON。`;
    
    // 带系统提示的上下文
    const messages = buildChatContext(session);
    messages.push({ role: 'user', content: prompt });
    const resp = await llmChat(llm, messages);
    const jsonMatch = (resp.content || '').match(/```json\s*([\s\S]*?)```/) || (resp.content || '').match(/(\{[\s\S]*"children"[\s\S]*\})/);
    if (jsonMatch) { session.featureMap = JSON.parse(jsonMatch[1]); session.stage = 'feature_map'; send('feature_map', session.featureMap); send('stage', { stage: 'feature_map' }); send('chunk', { text: `功能结构图已生成！共 ${countNodes(session.featureMap!)} 个功能点。\n\n点击「生成演示流程」继续，或告诉我调整。` }); }
    else throw new Error('JSON解析失败');
  } catch (err) {
    const name = isApp ? (target.split('/').pop()||target).replace('.app','') : target.replace(/^https?:\/\//, '').split('/')[0];
    session.featureMap = { name, description: `${name} 产品`, children: [
      { name: '首页/主界面', description: '产品入口', children: [{ name: '导航菜单', description: '功能导航' }, { name: '搜索框', description: '快速查找' }] },
      { name: '核心功能', description: '主要功能', children: [{ name: '功能面板', description: '操作区域' }, { name: '数据展示', description: '信息展示' }] },
      { name: '设置/个人', description: '用户配置', children: [{ name: '设置按钮', description: '设置面板' }, { name: '个人中心', description: '账户信息' }] },
    ]};
    session.stage = 'feature_map'; send('feature_map', session.featureMap); send('stage', { stage: 'feature_map' });
    send('chunk', { text: `LLM 超时/失败，已生成基础模板。可在对话中补充，或点击「生成演示流程」继续。\n\n⚠️ ${(err as Error).message}` });
  }
}

async function handleGenerateFlow(session: ChatSession, llm: any, send: Function) {
  if (!session.featureMap) { send('chunk', { text: '请先完成功能探索。' }); return; }
  session.stage = 'demo_flow'; send('stage', { stage: 'demo_flow' });
  send('chunk', { text: '正在基于结构图生成演示流程...\n\n' });
  try {
    const prompt = `基于功能结构规划8-12步演示流程。结构：${JSON.stringify(session.featureMap)}\n返回JSON数组：[{"order":1,"action":"navigate/click/input/scroll","target":"目标","description":"描述","highlight":true/false}]\nhighlight=true为核心亮点。只返回JSON。`;
    const messages = buildChatContext(session);
    messages.push({ role: 'user', content: prompt });
    const resp = await llmChat(llm, messages);
    const flowMatch = (resp.content||'').match(/```json\s*([\s\S]*?)```/) || (resp.content||'').match(/(\[[\s\S]*"action"[\s\S]*\])/);
    if (flowMatch) { const parsed = JSON.parse(flowMatch[1]) as any[]; session.demoFlow = parsed.map((s,i)=>({id:crypto.randomUUID(),order:s.order||i+1,action:s.action||'click',target:s.target||'',description:s.description||'',highlight:!!s.highlight})); }
    else throw new Error('JSON解析失败');
  } catch {
    const steps: DemoStep[] = [{ id: crypto.randomUUID(), order: 1, action: 'navigate', target: session.target, description: `打开 ${session.target}`, highlight: true }];
    let o = 2;
    for (const mod of session.featureMap.children||[]) {
      steps.push({ id: crypto.randomUUID(), order: o++, action: 'click', target: mod.name, description: `进入${mod.name}`, highlight: false });
      if (mod.children?.length) steps.push({ id: crypto.randomUUID(), order: o++, action: 'click', target: mod.children[0].name, description: `体验${mod.children[0].name}`, highlight: false });
    }
    steps.push({ id: crypto.randomUUID(), order: o, action: 'click', target: '返回首页', description: '返回主界面', highlight: false });
    session.demoFlow = steps;
  }
  session.stage = 'reviewing'; send('demo_flow', session.demoFlow); send('stage', { stage: 'reviewing' });
  send('chunk', { text: `\n演示流程已生成！共 ${session.demoFlow!.length} 步。\n\n请审核：\n- 点击「✓ 确认流程」开始录制\n- 输入修改建议\n- 说「重新生成」重做` });
}

async function handleChat(session: ChatSession, llm: any, send: Function, content: string) {
  try {
    // 使用带系统提示的完整上下文
    const messages = buildChatContext(session);
    messages.push({ role: 'user', content });
    const resp = await llmChat(llm, messages, 60000);
    const c = resp.content || '暂时无法回复';
    // 检测是否包含流程更新
    const fm = c.match(/```json\s*([\s\S]*?)```/) || c.match(/(\[[\s\S]*"action"[\s\S]*\])/);
    if (fm && c.includes('"action"')) { try { const p=JSON.parse(fm[1]) as any[]; session.demoFlow=p.map((s,i)=>({id:crypto.randomUUID(),order:s.order||i+1,action:s.action||'click',target:s.target||'',description:s.description||'',highlight:!!s.highlight})); send('demo_flow',session.demoFlow); } catch{} }
    send('chunk', { text: c.replace(/```json[\s\S]*?```/g,'').trim() || '(流程已更新)' });
  } catch (err) { send('chunk', { text: `回复失败: ${(err as Error).message}` }); }
}

function countNodes(n: FeatureNode): number { let c=1; for(const ch of n.children||[]) c+=countNodes(ch); return c; }