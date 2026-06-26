import { useEffect, useState, useMemo } from 'react';
import { useTaskStore } from './stores/task';
import { Home } from './pages/Home';
import { TaskList } from './pages/TaskList';
import { Progress } from './pages/Progress';
import { Result } from './pages/Result';
import { Settings } from './pages/Settings';
import { PathEditor } from './pages/PathEditor';
import { ChatPanel, type WorkspaceContext } from './components/ChatPanel';

type Page = 'home' | 'tasks' | 'progress' | 'result' | 'settings' | 'path-editor';

export function App() {
  const [page, setPage] = useState<Page>('home');
  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null);
  const [chatTarget, setChatTarget] = useState('');
  const [workspaceConfig, setWorkspaceConfig] = useState<{ mode?: string; outputs?: string; uploadedDocs?: string[] }>({});
  const { connectWS, disconnectWS, fetchTasks, tasks } = useTaskStore();

  // DEBUG
  useEffect(() => { console.log('[App] chatTarget changed:', chatTarget); }, [chatTarget]);

  useEffect(() => {
    connectWS();
    fetchTasks().catch(() => {});
    return () => disconnectWS();
  }, [connectWS, disconnectWS, fetchTasks]);

  const navigate = (target: string, id?: string) => {
    if (id) setCurrentTaskId(id);
    setPage(target as Page);
  };

  // 构建工作区上下文（实时感知左侧状态）
  const workspaceContext: WorkspaceContext = useMemo(() => ({
    currentPage: page,
    target: chatTarget || undefined,
    mode: workspaceConfig.mode,
    outputs: workspaceConfig.outputs,
    taskCount: tasks.length,
    recentTasks: tasks.slice(0, 5).map(t => ({
      id: t.id,
      status: t.status,
      target: t.url || t.appPath,
      progress: t.progress,
    })),
    activeTaskId: currentTaskId || undefined,
    uploadedDocs: workspaceConfig.uploadedDocs,
  }), [page, chatTarget, workspaceConfig, tasks, currentTaskId]);

  const navItems = [
    { id: 'home', label: '新建任务', icon: '✨' },
    { id: 'tasks', label: '任务列表', icon: '📋' },
    { id: 'path-editor', label: '路径编辑', icon: '🛠' },
    { id: 'settings', label: '设置', icon: '⚙️' },
  ] as const;

  return (
    <div className="min-h-screen h-screen bg-gray-950 text-gray-100 flex overflow-hidden">
      {/* 左侧导航 */}
      <aside className="w-48 bg-gray-900 border-r border-gray-800 flex flex-col flex-shrink-0">
        <div className="p-4 border-b border-gray-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center font-bold text-white text-sm">
              P
            </div>
            <div>
              <div className="font-bold text-white text-sm leading-tight">PDG</div>
              <div className="text-[10px] text-gray-500">Demo Generator</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-2 space-y-0.5">
          {navItems.map(item => (
            <button
              key={item.id}
              onClick={() => navigate(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition ${
                page === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-gray-800 text-xs text-gray-600">
         <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
            <ConnectionStatus />
          </div>
        </div>
      </aside>

      {/* 中间主内容 */}
      <main className="flex-1 overflow-y-auto">
        <div className="p-6">
          {page === 'home' && <Home onNavigate={navigate} onTargetChange={setChatTarget} onConfigChange={setWorkspaceConfig} />}
          {page === 'tasks' && <TaskList onNavigate={navigate} />}
          {page === 'progress' && currentTaskId && <Progress taskId={currentTaskId} onNavigate={navigate} />}
          {page === 'result' && currentTaskId && <Result taskId={currentTaskId} onNavigate={navigate} />}
          {page === 'settings' && <Settings onNavigate={navigate} />}
          {page === 'path-editor' && <PathEditor onNavigate={navigate} />}

          {(page === 'progress' || page === 'result') && !currentTaskId && (
            <div className="text-center py-20">
              <div className="text-gray-600 mb-4">请先选择一个任务</div>
              <button onClick={() => navigate('tasks')} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg">
                查看任务列表
              </button>
            </div>
          )}
        </div>
      </main>

      {/* 右侧固定 AI Chat 面板 */}
      <aside className="w-80 bg-gray-900 border-l border-gray-800 flex-shrink-0 flex flex-col h-screen">
        <ChatPanel
          target={chatTarget}
          workspaceContext={workspaceContext}
          onConfirm={(flow) => {
            // 确认后自动跳转到创建任务
            navigate('home');
          }}
        />
      </aside>
    </div>
  );
}

function ConnectionStatus() {
  const [status, setStatus] = useState<'checking' | 'ok' | 'fail'>('checking');

  useEffect(() => {
    const check = () => {
      fetch('/api/health')
        .then(r => r.json())
        .then(d => setStatus(d.status === 'ok' ? 'ok' : 'fail'))
        .catch(() => setStatus('fail'));
    };
    check();
    const id = setInterval(check, 10000);
    return () => clearInterval(id);
  }, []);

  if (status === 'checking') return <span>连接中...</span>;
  if (status === 'ok') return <span>服务连接</span>;
  return <span className="text-red-400">未连接</span>;
}