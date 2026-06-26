import { useTaskStore, type Task, type TaskStep } from '../stores/task';

function StepIcon({ status }: { status: TaskStep['status'] }) {
  switch (status) {
    case 'done': return <span className="text-green-500">✓</span>;
    case 'running': return <span className="text-blue-500 animate-pulse">●</span>;
    case 'error': return <span className="text-red-500">✗</span>;
    default: return <span className="text-gray-400">○</span>;
  }
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="w-full bg-gray-700 rounded-full h-3 overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500 ease-out rounded-full"
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  );
}

function StatusBadge({ status }: { status: Task['status'] }) {
  const map = {
    created: { label: '已创建', color: 'bg-gray-600' },
    running: { label: '录制中', color: 'bg-blue-600 animate-pulse' },
    completed: { label: '已完成', color: 'bg-green-600' },
    error: { label: '失败', color: 'bg-red-600' },
  };
  const { label, color } = map[status] || map.created;
  return <span className={`px-2 py-0.5 rounded text-xs text-white ${color}`}>{label}</span>;
}

export function ProgressPanel({ taskId }: { taskId: string }) {
  const task = useTaskStore(state => state.tasks.find(t => t.id === taskId));

  if (!task) return <div className="text-gray-500 p-4">任务不存在</div>;

  const elapsed = task.status === 'running'
    ? ((Date.now() - task.createdAt) / 1000).toFixed(0)
    : task.steps.filter(s => s.endedAt).reduce((acc, s) => acc + ((s.endedAt! - (s.startedAt || 0)) / 1000), 0).toFixed(0);

  return (
    <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-5 shadow-lg">
      {/* 头部 */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">录制进度</h2>
        <StatusBadge status={task.status} />
      </div>

      {/* 进度条 */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm text-gray-400">
          <span>{task.message}</span>
          <span>{task.progress}%</span>
        </div>
        <ProgressBar percent={task.progress} />
      </div>

      {/* 统计信息 */}
      <div className="grid grid-cols-3 gap-4 text-center">
        <div className="bg-gray-800 rounded-lg p-3">
          <div className="text-2xl font-bold text-white">
            {task.steps.filter(s => s.status === 'done').length}/{task.steps.length || '--'}
          </div>
          <div className="text-xs text-gray-500 mt-1">完成步骤</div>
        </div>
        <div className="bg-gray-800 rounded-lg p-3">
          <div className="text-2xl font-bold text-white">{elapsed}s</div>
          <div className="text-xs text-gray-500 mt-1">已用时间</div>
        </div>
        <div className="bg-gray-800 rounded-lg p-3">
          <div className="text-2xl font-bold text-white">{task.stage || '--'}</div>
          <div className="text-xs text-gray-500 mt-1">当前阶段</div>
        </div>
      </div>

      {/* 步骤列表 */}
      {task.steps.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-gray-400 mb-2">操作步骤</h3>
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {task.steps.map((step, i) => (
              <div
                key={i}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm ${
                  step.status === 'running' ? 'bg-blue-900/30 border border-blue-800' :
                  step.status === 'done' ? 'bg-gray-800/50' :
                  step.status === 'error' ? 'bg-red-900/30 border border-red-800' :
                  'bg-gray-800/30'
                }`}
              >
                <StepIcon status={step.status} />
                <span className="flex-1 text-gray-300">{step.name}</span>
                {step.detail && <span className="text-xs text-gray-500">{step.detail}</span>}
                {step.startedAt && step.endedAt && (
                  <span className="text-xs text-gray-600">
                    {((step.endedAt - step.startedAt) / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 错误信息 */}
      {task.error && (
        <div className="bg-red-900/20 border border-red-800 rounded-lg p-3 text-sm text-red-400">
          {task.error}
        </div>
      )}
    </div>
  );
}