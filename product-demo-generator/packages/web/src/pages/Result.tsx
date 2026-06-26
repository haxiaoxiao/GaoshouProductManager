import { useState } from 'react';
import { useTaskStore, type OutputType } from '../stores/task';

export function Result({
  taskId, onNavigate,
}: {
  taskId: string;
  onNavigate: (page: string, id?: string) => void;
}) {
  const task = useTaskStore(state => state.tasks.find(t => t.id === taskId));
  const { retryTask } = useTaskStore();
  const [activeTab, setActiveTab] = useState<'manual' | 'video' | 'screenshots'>('manual');
  const [busy, setBusy] = useState(false);

  if (!task) {
    return (
      <div className="max-w-3xl mx-auto text-center py-20">
        <div className="text-gray-600 mb-4">任务不存在</div>
        <button onClick={() => onNavigate('home')} className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg">返回首页</button>
      </div>
    );
  }

  const result = task.result || {};
  const screenshots = (result.screenshots as string[]) || [];
  const manualPath = result.manualPath;
  const videoPath = result.videoPath;
  const hasError = task.status === 'error';

  const elapsed = task.steps.filter(s => s.endedAt).reduce(
    (acc, s) => acc + ((s.endedAt! - (s.startedAt || 0)) / 1000), 0
  ).toFixed(1);

  const doRetry = async (overrides?: { outputs?: OutputType; reuseScreenshots?: boolean }) => {
    setBusy(true);
    try {
      const newId = await retryTask(task.id, overrides);
      onNavigate('progress', newId);
    } catch (err) {
      alert('重试失败: ' + (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* 顶部 */}
      <div>
        <button onClick={() => onNavigate('tasks')} className="text-sm text-gray-400 hover:text-white">
          ← 返回任务列表
        </button>
        <div className="flex items-center justify-between mt-2">
          <div>
            <h1 className="text-2xl font-bold text-white">{hasError ? '录制失败 ✗' : '录制完成 ✓'}</h1>
            <div className="text-sm text-gray-500 mt-1">{task.url || task.appPath || `任务 ${task.id.slice(0, 8)}`}</div>
          </div>
          <button onClick={() => onNavigate('home')} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg">
            + 新建任务
          </button>
        </div>
        {hasError && (
          <div className="mt-3 bg-red-900/20 border border-red-800 rounded-lg px-4 py-3 text-sm text-red-300">
            <div className="font-medium">错误信息</div>
            <div className="text-xs text-red-400 mt-1">{task.error}</div>
          </div>
        )}
      </div>

      {/* 摘要 */}
      <div className="grid grid-cols-4 gap-4">
        <Card label="操作步骤" value={`${task.steps.length}`} />
        <Card label="截图张数" value={`${screenshots.length}`} />
        <Card label="总耗时" value={`${elapsed}s`} />
        <Card label="状态" value={hasError ? '失败' : '完成'} color={hasError ? 'text-red-400' : 'text-green-400'} />
      </div>

      {/* 重试 / 补充生成 操作区 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 flex flex-wrap gap-2 items-center">
        <span className="text-sm text-gray-400">后续操作：</span>
        <button
          disabled={busy}
          onClick={() => doRetry({})}
          className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-300 text-xs rounded-lg border border-gray-700"
        >
          🔄 重新录制
        </button>
        {!manualPath && (
          <button
            disabled={busy}
            onClick={() => doRetry({ outputs: 'manual', reuseScreenshots: true })}
            className="px-3 py-1.5 bg-blue-900/40 hover:bg-blue-900/60 disabled:opacity-50 text-blue-300 text-xs rounded-lg border border-blue-700"
          >
            📄 补充生成手册（复用截图）
          </button>
        )}
        {!videoPath && (
          <button
            disabled={busy}
            onClick={() => doRetry({ outputs: 'video', reuseScreenshots: true })}
            className="px-3 py-1.5 bg-purple-900/40 hover:bg-purple-900/60 disabled:opacity-50 text-purple-300 text-xs rounded-lg border border-purple-700"
          >
            🎬 补充生成视频（复用截图）
          </button>
        )}
        {(manualPath || videoPath) && (
          <button
            disabled={busy}
            onClick={() => doRetry({ outputs: 'both' })}
            className="px-3 py-1.5 bg-green-900/40 hover:bg-green-900/60 disabled:opacity-50 text-green-300 text-xs rounded-lg border border-green-700"
          >
            ✨ 重新录制并生成全部
          </button>
        )}
      </div>

      {/* Tab 区 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl overflow-hidden">
        <div className="flex border-b border-gray-700">
          {([
            { id: 'manual', label: '产品手册', icon: '📄', disabled: !manualPath },
            { id: 'video', label: '演示视频', icon: '🎬', disabled: !videoPath },
            { id: 'screenshots', label: `截图相册 (${screenshots.length})`, icon: '🖼️', disabled: false },
          ] as const).map(tab => (
            <button
              key={tab.id}
              onClick={() => !tab.disabled && setActiveTab(tab.id)}
              disabled={tab.disabled}
              className={`flex-1 px-4 py-3 text-sm font-medium transition ${
                tab.disabled ? 'text-gray-700 cursor-not-allowed' :
                activeTab === tab.id ? 'bg-gray-800 text-white border-b-2 border-blue-500'
                                     : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
              }`}
            >
              <span className="mr-2">{tab.icon}</span>{tab.label}
            </button>
          ))}
        </div>

        <div className="p-6 min-h-[300px]">
          {activeTab === 'manual' && (
            manualPath ? (
              <div className="space-y-4">
                <div className="bg-gray-800 rounded-lg p-4 flex items-center justify-between">
                  <div>
                    <div className="text-white font-medium">manual.docx</div>
                    <div className="text-xs text-gray-500 mt-1 break-all">{manualPath}</div>
                  </div>
                  <a href={`/api/files?path=${encodeURIComponent(manualPath)}`} download
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg whitespace-nowrap">
                    下载手册
                  </a>
                </div>
                <div className="text-sm text-gray-500">手册包含功能概述、注意事项和带截图的操作步骤说明。</div>
              </div>
            ) : <div className="text-center py-12 text-gray-600">手册尚未生成</div>
          )}

          {activeTab === 'video' && (
            videoPath ? (
              <div className="space-y-4">
                <video src={`/api/files?path=${encodeURIComponent(videoPath)}`} controls className="w-full rounded-lg bg-black" />
                <div className="text-xs text-gray-500 break-all">{videoPath}</div>
              </div>
            ) : <div className="text-center py-12 text-gray-600">视频尚未生成</div>
          )}

          {activeTab === 'screenshots' && (
            screenshots.length > 0 ? (
              <div className="grid grid-cols-3 gap-4">
                {screenshots.map((path, i) => (
                  <div key={i} className="bg-gray-800 rounded-lg overflow-hidden">
                    <img src={`/api/files?path=${encodeURIComponent(path)}`} alt={`step ${i + 1}`} className="w-full h-32 object-cover" />
                    <div className="px-2 py-1.5 text-xs text-gray-400 truncate">步骤 {i + 1}</div>
                  </div>
                ))}
              </div>
            ) : <div className="text-center py-12 text-gray-600">暂无截图</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 text-center">
      <div className={`text-2xl font-bold ${color || 'text-white'}`}>{value}</div>
      <div className="text-xs text-gray-500 mt-1">{label}</div>
    </div>
  );
}