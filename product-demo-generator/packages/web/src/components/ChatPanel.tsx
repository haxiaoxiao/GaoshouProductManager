import { useState, useRef, useEffect, useCallback } from 'react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface FeatureNode {
  name: string;
  description?: string;
  children?: FeatureNode[];
}

interface DemoStep {
  id: string;
  order: number;
  action: string;
  target: string;
  description: string;
  highlight?: boolean;
}

interface ChatState {
  sessionId: string | null;
  messages: ChatMessage[];
  stage: string;
  streaming: boolean;
  featureMap: FeatureNode | null;
  demoFlow: DemoStep[];
}

/** 工作区上下文类型（与后端 WorkspaceContext 对齐） */
export interface WorkspaceContext {
  currentPage: string;
  target?: string;
  mode?: string;
  outputs?: string;
  taskCount?: number;
  recentTasks?: Array<{ id: string; status: string; target?: string; progress: number }>;
  activeTaskId?: string;
  pathDrafts?: Array<{ id: string; name: string; stepCount: number }>;
  uploadedDocs?: string[];
  customInstructions?: string;
}

export function ChatPanel({ target, workspaceContext, onConfirm }: {
  target?: string;
  workspaceContext?: WorkspaceContext;
  onConfirm?: (flow: DemoStep[]) => void;
}) {
  const [state, setState] = useState<ChatState>({
    sessionId: null,
    messages: [],
    stage: 'idle',
    streaming: false,
    featureMap: null,
    demoFlow: [],
  });
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const initPromiseRef = useRef<Promise<void> | null>(null);
  const streamingRef = useRef(false);
  const workspaceContextRef = useRef<WorkspaceContext | undefined>(workspaceContext);

  // 保持 workspaceContext ref 最新
  useEffect(() => { workspaceContextRef.current = workspaceContext; }, [workspaceContext]);

  // 自动滚动
  useEffect(() => {
 messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.messages, state.streaming]);

  // 首次挂载立即创建会话；target 变化时防抖重建
  const prevTargetRef = useRef<string | undefined>(target);
  const mountedRef = useRef(false);
  const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      // 首次挂载：总是创建 session（无 target 也可对话）
      initPromiseRef.current = initSession(target || '');
      return;
    }
    const targetChanged = target !== prevTargetRef.current;
    prevTargetRef.current = target;

    if (targetChanged) {
      if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
      sessionIdRef.current = null;
      setState({
        sessionId: null,
        messages: [],
        stage: 'idle',
        streaming: false,
        featureMap: null,
        demoFlow: [],
      });
      // 防抖创建新会话
      sessionTimerRef.current = setTimeout(() => {
        initPromiseRef.current = initSession(target || '');
      }, 600);
    }
  }, [target]);

  // 工作区上下文变化时推送到后端（防抖）
  const contextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const sid = sessionIdRef.current;
    if (!sid || !workspaceContext) return;
    if (contextTimerRef.current) clearTimeout(contextTimerRef.current);
    contextTimerRef.current = setTimeout(() => {
      fetch(`/api/chat/session/${sid}/context`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(workspaceContext),
      }).catch(() => {});
    }, 500);
  }, [workspaceContext]);

  const initSession = async (t: string) => {
    console.log('[ChatPanel] initSession, target=', t);
    try {
      const resp = await fetch('/api/chat/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: t, context: workspaceContextRef.current }),
      });
      const data = await resp.json();
      console.log('[ChatPanel] session response:', data.status, data.session?.id);
      if (data.status === 'ok' && data.session) {
        sessionIdRef.current = data.session.id;
        setState(prev => ({
          ...prev,
          sessionId: data.session.id,
          messages: (data.session.messages || []).map((m: any) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.timestamp,
          })),
          stage: data.session.stage || 'idle',
        }));
      }
    } catch (err) {
      console.error('[ChatPanel] session init failed:', err);
    }
  };

  const sendMessage = useCallback(async (content: string, action?: string) => {
    // 等待 session 初始化完成
    if (initPromiseRef.current) {
      await initPromiseRef.current;
    }

    const sid = sessionIdRef.current;
    if (!sid) {
      console.error('[ChatPanel] no session after await, cannot send. action=', action);
      return;
    }

    if (streamingRef.current) {
      console.warn('[ChatPanel] already streaming, skip');
      return;
    }
    if (!content.trim() && !action) return;

    console.log('[ChatPanel] sendMessage start, sid=', sid, 'action=', action, 'content=', content.slice(0, 50));

    streamingRef.current = true;
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: content || (action === 'explore' ? '开始探索' : action || ''),
      timestamp: Date.now(),
    };

    const assistantId = crypto.randomUUID();
    let assistantText = '';

    setState(prev => ({
      ...prev,
      messages: [...prev.messages, userMsg],
      streaming: true,
      ...(action === 'explore' ? { featureMap: null, demoFlow: [] } : {}),
    }));
    setInput('');

    try {
      console.log('[ChatPanel] fetching /api/chat/message, sessionId=', sid, 'action=', action);
      const resp = await fetch('/api/chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid,
          content: content || action || '',
          action,
          context: workspaceContextRef.current,
        }),
      });

      console.log('[ChatPanel] fetch response:', resp.status, resp.headers.get('content-type'));
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('No response stream');

      const decoder = new TextDecoder();
      let buffer = '';
      let chunkCount = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunkCount++;

        buffer += decoder.decode(value, { stream: true });
        // SSE 以 \n\n 分隔事件
        const events = buffer.split('\n\n');
        buffer = events.pop() || ''; // 最后一项可能不完整，保留

        for (const eventBlock of events) {
          if (!eventBlock.trim()) continue;

          let eventType = '';
          let eventData: any = null;

          for (const line of eventBlock.split('\n')) {
            if (line.startsWith('event: ')) {
              eventType = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
              try {
                eventData = JSON.parse(line.slice(6));
              } catch {
                eventData = line.slice(6);
              }
            }
          }

          if (!eventType && !eventData) continue;

          console.log('[ChatPanel] SSE event:', eventType, eventData);

          // 根据事件类型处理
          if (eventType === 'stage' && eventData) {
            setState(prev => ({ ...prev, stage: eventData.stage }));
          }

          if (eventType === 'chunk' && eventData?.text) {
            assistantText += eventData.text;
            setState(prev => ({
              ...prev,
              messages: updateAssistant(prev.messages, assistantId, assistantText),
            }));
          }

          if (eventType === 'feature_map' && eventData) {
            setState(prev => ({ ...prev, featureMap: eventData }));
          }

          if (eventType === 'demo_flow' && Array.isArray(eventData)) {
            setState(prev => ({ ...prev, demoFlow: eventData }));
          }

          if (eventType === 'error' && eventData?.message) {
            assistantText += `\n⚠️ ${eventData.message}`;
            setState(prev => ({
              ...prev,
              messages: updateAssistant(prev.messages, assistantId, assistantText),
            }));
          }

          if (eventType === 'done' && eventData) {
            setState(prev => ({ ...prev, stage: eventData.stage || prev.stage }));
          }
        }
      }

      // 处理 buffer 中可能残留的最后一个事件
      if (buffer.trim()) {
        let eventType = '';
        let eventData: any = null;
        for (const line of buffer.split('\n')) {
          if (line.startsWith('event: ')) eventType = line.slice(7).trim();
          else if (line.startsWith('data: ')) {
            try { eventData = JSON.parse(line.slice(6)); } catch { eventData = line.slice(6); }
          }
        }
        if (eventType === 'done' && eventData) {
          setState(prev => ({ ...prev, stage: eventData.stage || prev.stage }));
        }
      }

      // 如果助手没输出任何内容
      console.log('[ChatPanel] stream done. chunks=', chunkCount, 'assistantText length=', assistantText.length);
      if (!assistantText) {
        assistantText = '（AI 未返回内容，请重试）';
        setState(prev => ({
          ...prev,
          messages: updateAssistant(prev.messages, assistantId, assistantText),
        }));
      }

    } catch (err) {
      const errMsg = `连接错误: ${(err as Error).message}`;
      console.error('[ChatPanel] sendMessage error:', err);
      setState(prev => ({
        ...prev,
        messages: updateAssistant(prev.messages, assistantId, assistantText + '\n\n❌ ' + errMsg),
      }));
    } finally {
      streamingRef.current = false;
      setState(prev => ({ ...prev, streaming: false }));
    }
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  // 是否有 target 可探索
  const hasTarget = !!(target && target.trim());

  return (
    <div className="flex flex-col h-full">
      {/* 头部 */}
      <div className="px-4 py-3 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-white">AI 助手</div>
          <StageIndicator stage={state.stage} />
        </div>
        {target && (
          <div className="text-xs text-gray-500 mt-0.5 truncate">{target}</div>
        )}
        {/* DEBUG: 状态概览 */}
        <div className="text-[10px] text-gray-600 mt-1">
          sid:{state.sessionId ? state.sessionId.slice(0,8) : 'null'} | stage:{state.stage} | msgs:{state.messages.length} | t:"{target || ''}"
        </div>
      </div>

      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        {/* 无会话提示 */}
        {!state.sessionId && !hasTarget && (
          <div className="text-center py-8">
            <div className="text-3xl mb-3">🤖</div>
            <div className="text-sm text-gray-400 mb-1">AI 产品演示助手</div>
            <div className="text-xs text-gray-600">在左侧输入产品 URL 或应用路径开始</div>
          </div>
        )}

        {/* DEBUG: 消息数量 */}
        <div className="text-[10px] text-yellow-400">msgs rendering: {state.messages.length}</div>

        {state.messages.map(msg => (
          <MessageBubble key={msg.id} msg={msg} />
        ))}

        {/* 功能结构图 */}
        {state.featureMap && (
          <div className="bg-gray-800/50 border border-purple-700/50 rounded-lg p-3">
            <div className="text-xs text-purple-300 mb-2 font-medium">📊 功能结构图</div>
            <FeatureTree node={state.featureMap} depth={0} />
          </div>
        )}

        {/* 演示流程 */}
        {state.demoFlow.length > 0 && (
          <div className="bg-gray-800/50 border border-blue-700/50 rounded-lg p-3">
            <div className="text-xs text-blue-300 mb-2 font-medium">🎬 演示流程 ({state.demoFlow.length} 步)</div>
            {state.demoFlow.map(step => (
              <div key={step.id} className={`flex items-start gap-2 py-1 ${step.highlight ? 'text-yellow-300' : 'text-gray-300'}`}>
                <span className="text-xs bg-gray-700 rounded px-1.5 py-0.5 flex-shrink-0 mt-0.5">{step.order}</span>
                <div className="text-xs">
                  <span className="text-gray-500 uppercase mr-1">{step.action}</span>
                  {step.highlight && <span>⭐ </span>}
                  {step.description}
                </div>
              </div>
            ))}
            {state.stage === 'reviewing' && (
              <button
                onClick={() => {
                  sendMessage('确认', 'confirm');
                  onConfirm?.(state.demoFlow);
                }}
                className="mt-3 w-full py-2 bg-green-700 hover:bg-green-600 text-white text-sm rounded-lg font-medium"
              >
                ✓ 确认流程，开始录制
              </button>
            )}
          </div>
        )}

        {state.streaming && !state.featureMap && !state.demoFlow.length && (
          <div className="flex justify-start">
            <div className="bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 flex gap-1">
              <span className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-bounce" />
              <span className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-bounce [animation-delay:0.15s]" />
              <span className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-bounce [animation-delay:0.3s]" />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* 快捷操作 */}
      {state.stage === 'idle' && hasTarget && state.sessionId && (
        <div className="px-4 py-2 border-t border-gray-700 flex-shrink-0">
          <button
            onClick={() => sendMessage('', 'explore')}
            disabled={state.streaming}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm rounded-lg font-medium"
          >
            🤖 开始探索
          </button>
        </div>
      )}
      {state.stage === 'feature_map' && (
        <div className="px-4 py-2 border-t border-gray-700 flex-shrink-0">
          <button
            onClick={() => sendMessage('', 'generate_flow')}
            disabled={state.streaming}
            className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm rounded-lg font-medium"
          >
            🎬 生成演示流程
          </button>
        </div>
      )}

      {/* 输入区 */}
      <div className="px-4 py-3 border-t border-gray-700 flex-shrink-0">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={state.streaming ? 'AI 处理中...' : '输入反馈或指令...'}
            disabled={state.streaming || !state.sessionId}
            className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-gray-600 disabled:opacity-50 focus:border-blue-500 focus:outline-none"
          />
          <button
            onClick={() => sendMessage(input)}
            disabled={state.streaming || !input.trim() || !state.sessionId}
            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 text-white text-sm rounded-lg"
          >
            ↑
          </button>
        </div>
      </div>
    </div>
  );
}

function updateAssistant(messages: ChatMessage[], id: string, content: string): ChatMessage[] {
  const existing = messages.find(m => m.id === id);
  if (existing) {
    return messages.map(m => m.id === id ? { ...m, content, timestamp: Date.now() } : m);
  }
  return [...messages, { id, role: 'assistant' as const, content, timestamp: Date.now() }];
}

function MessageBubble({ msg }: { msg: ChatMessage }) {
  return (
    <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
        msg.role === 'user'
          ? 'bg-blue-600 text-white'
          : 'bg-gray-800 text-gray-200 border border-gray-700'
      }`}>
        {msg.content.split(/(\*\*.*?\*\*)/g).map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={i}>{part.slice(2, -2)}</strong>;
          }
          return <span key={i}>{part}</span>;
        })}
      </div>
    </div>
  );
}

function StageIndicator({ stage }: { stage: string }) {
  const labels: Record<string, { text: string; color: string }> = {
    idle: { text: '就绪', color: 'bg-gray-500' },
    exploring: { text: '探索中', color: 'bg-yellow-500 animate-pulse' },
    feature_map: { text: '结构图已生成', color: 'bg-purple-500' },
    demo_flow: { text: '生成流程', color: 'bg-blue-500 animate-pulse' },
    reviewing: { text: '待审核', color: 'bg-orange-500' },
    confirmed: { text: '已确认', color: 'bg-green-500' },
  };
  const info = labels[stage] || labels.idle;
  return (
    <span className="flex items-center gap-1.5 text-xs text-gray-400">
      <span className={`w-2 h-2 rounded-full ${info.color}`} />
      {info.text}
    </span>
  );
}

function FeatureTree({ node, depth }: { node: FeatureNode; depth: number }) {
  const hasChildren = node.children && node.children.length > 0;
  const [open, setOpen] = useState(depth < 2);

  return (
    <div style={{ paddingLeft: depth > 0 ? 12 : 0 }}>
      <div
        className={`text-xs py-0.5 flex items-start gap-1 cursor-pointer hover:bg-gray-700/30 rounded px-1 ${depth === 0 ? 'font-medium text-white' : 'text-gray-300'}`}
        onClick={() => hasChildren && setOpen(!open)}
      >
        <span className="flex-shrink-0 mt-0.5 w-4 text-center">
          {hasChildren ? (open ? '▾' : '▸') : depth === 0 ? '📦' : depth === 1 ? '📂' : '•'}
        </span>
        <span className="flex-1">
          {node.name}
          {node.description && <span className="text-gray-600 ml-1.5">— {node.description}</span>}
        </span>
      </div>
      {open && hasChildren && node.children!.map((child, i) => (
        <FeatureTree key={i} node={child} depth={depth + 1} />
      ))}
    </div>
  );
}