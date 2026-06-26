import { useEffect } from 'react';
import { useTaskStore } from '../stores/task';
import { ProgressPanel } from '../components/ProgressPanel';

export function Progress({
  taskId,
  onNavigate,
}: {
  taskId: string;
  onNavigate: (page: string, id?: string) => void;
}) {
  const task = useTaskStore(state => state.tasks.find(t => t.id === taskId));

  // 任务完成后自动跳转到结果页
  useEffect(() => {
    if (task?.status === 'completed') {
      const timer = setTimeout(() => onNavigate('result', taskId), 1500);
      return () => clearTimeout(timer);
    }
  }, [task?.status, taskId, onNavigate]);

  if (!task) {
    return (
      <div className="max-w-3xl mx-auto text-center py-20">
        <div className="text-gray-600 mb-4">任务不存在或已被清除</div>
        <button
          onClick={() => onNavigate('home')}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg"
        >
          返回首页
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* 顶部 */}
      <div className="flex items-center justify-between">
      <div>
          <button
            onClick={() => onNavigate('tasks')}
            className="text-sm text-gray-400 hover:text-white"
          >
            ← 返回任务列表
          </button>
          <h1 className="text-xl font-bold text-white mt-1">{task.url || `任务 ${task.id.slice(0, 8)}`}</h1>
          <div className="text-xs text-gray-500 mt-0.5">模式: {task.mode || 'auto'} · 任务 ID: {task.id.slice(0, 8)}</div>
        </div>
        {task.status === 'completed' && (
          <button
            onClick={() => onNavigate('result', taskId)}
            className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm rounded-lg"
          >
            查看结果 →
          </button>
        )}
      </div>

      {/* 进度面板 */}
      <ProgressPanel taskId={taskId} />

      {/* 实时日志 */}
      {task.steps.length > 0 && (
        <div className="bg-gray-900 border border-gray-700 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-gray-300 mb-3">实时日志</h3>
          <div className="bg-black/40 rounded-lg p-3 max-h-72 overflow-y-auto font-mono text-xs space-y-1">
            {task.steps.map((step, i) => (
              <div key={i} className="flex gap-2 text-gray-400">
                <span className="text-gray-600">[{new Date(step.startedAt || task.createdAt).toLocaleTimeString('zh-CN')}]</span>
                <span className={
                  step.status === 'done' ? 'text-green-400' :
                  step.status === 'running' ? 'text-blue-400' :
                  step.status === 'error' ? 'text-red-400' :
                  'text-gray-500'
                }>
                  {step.status === 'done' ? '✓' : step.status === 'running' ? '▶' : step.status === 'error' ? '✗' : '○'}
                </span>
                <span className="flex-1">{step.name}{step.detail ? `: ${step.detail}` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}