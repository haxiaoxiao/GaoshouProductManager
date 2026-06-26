import { useEffect, useMemo, useState } from 'react';
import { useTaskStore } from '../stores/task';

const STATUS_TABS = [
  { id: 'all', label: '全部' },
  { id: 'running', label: '录制中' },
  { id: 'completed', label: '已完成' },
  { id: 'error', label: '失败' },
] as const;

type Filter = typeof STATUS_TABS[number]['id'];

export function TaskList({ onNavigate }: { onNavigate: (page: string, id?: string) => void }) {
  const { tasks, fetchTasks, deleteTask } = useTaskStore();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  useEffect(() => { fetchTasks(); }, []);

  const statusLabel: Record<string, string> = {
    created: '准备中', running: '录制中', completed: '已完成', error: '失败'
  };
  const statusColor: Record<string, string> = {
    created: 'bg-gray-500', running: 'bg-blue-500 animate-pulse', completed: 'bg-green-500', error: 'bg-red-500'
  };

  const filtered = useMemo(() => {
    return tasks
      .filter(t => filter === 'all' ? true : t.status === filter)
      .filter(t => {
        if (!search.trim()) return true;
        const kw = search.toLowerCase();
        return (t.url || '').toLowerCase().includes(kw)
          || (t.appPath || '').toLowerCase().includes(kw)
          || t.id.toLowerCase().includes(kw);
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [tasks, filter, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tasks.length };
    for (const t of tasks) c[t.status] = (c[t.status] || 0) + 1;
    return c;
  }, [tasks]);

  const doDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm('确认删除该任务？')) return;
    try { await deleteTask(id); } catch (err) { alert((err as Error).message); }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">任务列表</h1>
        <button onClick={() => onNavigate('home')} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg">
          + 新建任务
        </button>
      </div>

      {/* 搜索 + 筛选 */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          type="text"
          placeholder="搜索 URL / 应用路径 / 任务ID..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-sm text-white placeholder:text-gray-600"
        />
        <div className="flex gap-1 bg-gray-900 border border-gray-700 rounded-lg p-1">
          {STATUS_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs rounded transition ${
                filter === tab.id ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {tab.label} <span className="opacity-60">({counts[tab.id] || 0})</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-20">
          <div className="text-gray-600 text-lg mb-2">
            {tasks.length === 0 ? '暂无任务' : '没有匹配的任务'}
          </div>
          <p className="text-gray-700 text-sm">
            {tasks.length === 0 ? '点击「新建任务」开始第一次录制' : '试试调整搜索条件'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(task => (
            <div
              key={task.id}
              onClick={() => onNavigate(task.status === 'completed' ? 'result' : 'progress', task.id)}
              className="bg-gray-900 border border-gray-700 rounded-xl p-5 cursor-pointer hover:border-gray-500 transition group"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${statusColor[task.status] || 'bg-gray-500'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-white group-hover:text-blue-400 transition truncate">
                      {task.url || task.appPath || `任务 ${task.id.slice(0, 8)}`}
                    </div>
                    <div className="text-xs text-gray-600 mt-0.5">
                      {new Date(task.createdAt).toLocaleString('zh-CN')} · {task.mode || 'auto'}
                      {task.outputs && task.outputs !== 'both' && (
                        <span className="ml-2 px-1.5 py-0.5 bg-gray-800 rounded text-gray-400">
                          {task.outputs === 'manual' ? '📄 仅手册' : '🎬 仅视频'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4 flex-shrink-0">
                  <div className="text-right">
                    <div className="text-xs text-gray-500">{statusLabel[task.status]}</div>
                    <div className="text-sm font-medium text-white">{task.progress}%</div>
                  </div>
                  <div className="w-24 bg-gray-800 rounded-full h-1.5 overflow-hidden hidden sm:block">
                    <div className="h-full bg-blue-500 transition-all" style={{ width: `${task.progress}%` }} />
                  </div>
                  <button
                    onClick={(e) => doDelete(e, task.id)}
                    className="opacity-0 group-hover:opacity-100 transition px-2 py-1 text-xs text-red-400 hover:bg-red-900/30 rounded"
                    title="删除任务"
                  >
                    🗑
                  </button>
                </div>
              </div>
              {task.error && (
                <div className="mt-2 text-xs text-red-400 truncate">{task.error}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}