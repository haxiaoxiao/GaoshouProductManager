import { useEffect, useState } from 'react';
import { useTaskStore, type PathDraft, type PathStep, type StepType } from '../stores/task';

const STEP_TYPES: { value: StepType; label: string; icon: string }[] = [
  { value: 'navigate', label: '导航', icon: '🌐' },
  { value: 'click', label: '点击', icon: '👆' },
  { value: 'input', label: '输入', icon: '⌨️' },
  { value: 'scroll', label: '滚动', icon: '📜' },
  { value: 'hover', label: '悬停', icon: '🎯' },
  { value: 'wait', label: '等待', icon: '⏱️' },
  { value: 'keypress', label: '快捷键', icon: '⌥' },
];

export function PathEditor({ onNavigate }: { onNavigate: (page: string, id?: string) => void }) {
  const { drafts, fetchDrafts, createDraft, updateDraft, deleteDraft, exploreDraft } = useTaskStore();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [exploreUrl, setExploreUrl] = useState('');
  const [exploring, setExploring] = useState(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  useEffect(() => { fetchDrafts(); }, [fetchDrafts]);

  const active = drafts.find(d => d.id === activeId);

  const handleExplore = async () => {
    if (!exploreUrl.trim()) return;
    setExploring(true);
    try {
      const draft = await exploreDraft(exploreUrl.trim());
      setActiveId(draft.id);
      setExploreUrl('');
    } catch (err) {
      alert('探索失败: ' + (err as Error).message);
    } finally {
      setExploring(false);
    }
  };

  const handleNewBlank = async () => {
    const draft = await createDraft({ name: '新建路径', steps: [] });
    setActiveId(draft.id);
  };

  const updateStep = async (idx: number, patch: Partial<PathStep>) => {
    if (!active) return;
    const newSteps = active.steps.map((s, i) => i === idx ? { ...s, ...patch } : s);
    await updateDraft(active.id, { steps: newSteps });
  };

  const addStep = async () => {
    if (!active) return;
    const newStep: PathStep = { id: crypto.randomUUID(), type: 'click', description: '新步骤' };
    await updateDraft(active.id, { steps: [...active.steps, newStep] });
  };

  const removeStep = async (idx: number) => {
    if (!active) return;
    await updateDraft(active.id, { steps: active.steps.filter((_, i) => i !== idx) });
  };

  const moveStep = async (fromIdx: number, toIdx: number) => {
    if (!active || fromIdx === toIdx) return;
    const arr = [...active.steps];
    const [item] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, item);
    await updateDraft(active.id, { steps: arr });
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={() => onNavigate('home')} className="text-sm text-gray-400 hover:text-white">
            ← 返回
          </button>
          <h1 className="text-xl font-bold text-white mt-1">路径编辑器</h1>
          <p className="text-xs text-gray-500 mt-0.5">AI 探索生成路径草稿后，在此编辑确认</p>
        </div>
      </div>

      {/* 探索区 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-3">
        <div className="text-xs text-gray-500 mb-1">输入网页 URL 或桌面应用路径，让 AI 自动探索生成操作路径</div>
        <div className="flex gap-2">
          <div
            className="flex-1 relative"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault();
              const files = e.dataTransfer.files;
              if (files.length > 0) {
                const f = files[0];
                const path = (f as any).path || f.name;
                setExploreUrl(path);
                return;
              }
              const text = e.dataTransfer.getData('text/plain');
              if (text) setExploreUrl(text.trim());
            }}
          >
            <input
              type="text"
              value={exploreUrl}
              onChange={e => setExploreUrl(e.target.value)}
              placeholder="https://example.com 或 /Applications/XXX.app"
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <button
            onClick={async () => {
              try {
                const resp = await fetch('/api/picker/app', { method: 'POST' });
                const data = await resp.json();
                if (data.status === 'ok' && data.path) setExploreUrl(data.path);
              } catch { /* 非 macOS 或取消 */ }
            }}
            className="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg border border-gray-700 whitespace-nowrap"
            title="从 Finder 选择应用"
          >
            📂 选应用
          </button>
          <button
            onClick={handleExplore}
            disabled={exploring || !exploreUrl.trim()}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 text-white text-sm rounded-lg whitespace-nowrap"
          >
            {exploring ? '探索中...' : '🤖 AI 探索'}
          </button>
          <button
            onClick={handleNewBlank}
            className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg border border-gray-700"
          >
            + 新建空白
          </button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        {/* 草稿列表 */}
        <div className="col-span-4 bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-2 max-h-[600px] overflow-y-auto">
          <h3 className="text-sm font-semibold text-gray-300 mb-2">路径草稿 ({drafts.length})</h3>
          {drafts.length === 0 ? (
            <div className="text-center py-8 text-gray-600 text-sm">暂无草稿</div>
          ) : (
            drafts.map(d => (
              <div
                key={d.id}
                onClick={() => setActiveId(d.id)}
                className={`p-3 rounded-lg cursor-pointer transition ${
                  d.id === activeId ? 'bg-blue-900/40 border border-blue-700' : 'bg-gray-800 hover:bg-gray-750'
                }`}
              >
                <div className="text-sm text-white truncate">{d.name}</div>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xs text-gray-500">{d.steps.length} 步</span>
                  <button
                    onClick={async e => { e.stopPropagation(); if (confirm('删除？')) { await deleteDraft(d.id); if (activeId === d.id) setActiveId(null); } }}
                    className="text-xs text-red-500 hover:text-red-400"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 步骤编辑区 */}
        <div className="col-span-8 bg-gray-900 border border-gray-700 rounded-xl p-4">
          {!active ? (
            <div className="text-center py-20 text-gray-600">请选择左侧草稿，或新建一个</div>
          ) : (
            <DraftEditor
              draft={active}
              draggingIdx={draggingIdx}
              setDraggingIdx={setDraggingIdx}
              onUpdateName={async (name) => { await updateDraft(active.id, { name }); }}
              onUpdateUrl={async (url) => { await updateDraft(active.id, { url }); }}
              onUpdateStep={updateStep}
              onAddStep={addStep}
              onRemoveStep={removeStep}
              onMoveStep={moveStep}
              onUseInTask={() => onNavigate('home')}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function DraftEditor({
  draft, draggingIdx, setDraggingIdx,
  onUpdateName, onUpdateUrl, onUpdateStep, onAddStep, onRemoveStep, onMoveStep, onUseInTask,
}: {
  draft: PathDraft;
  draggingIdx: number | null;
  setDraggingIdx: (n: number | null) => void;
  onUpdateName: (n: string) => Promise<void>;
  onUpdateUrl: (u: string) => Promise<void>;
  onUpdateStep: (idx: number, patch: Partial<PathStep>) => Promise<void>;
  onAddStep: () => Promise<void>;
  onRemoveStep: (idx: number) => Promise<void>;
  onMoveStep: (from: number, to: number) => Promise<void>;
  onUseInTask: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-500 mb-1">名称</label>
          <input
            type="text"
            defaultValue={draft.name}
            onBlur={e => { if (e.target.value !== draft.name) onUpdateName(e.target.value); }}
            className="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">目标 URL</label>
          <input
            type="text"
            defaultValue={draft.url || ''}
            onBlur={e => { if (e.target.value !== (draft.url || '')) onUpdateUrl(e.target.value); }}
            className="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-white font-mono"
          />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-300">步骤列表（拖拽排序，⭐ 标记为重点）</h3>
        <button onClick={onAddStep} className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs rounded-lg">
          + 添加步骤
        </button>
      </div>

      <div className="space-y-2 max-h-[420px] overflow-y-auto">
        {draft.steps.length === 0 ? (
          <div className="text-center py-8 text-gray-600 text-sm">暂无步骤</div>
        ) : (
          draft.steps.map((step, idx) => (
            <div
              key={step.id}
              draggable
              onDragStart={() => setDraggingIdx(idx)}
              onDragOver={e => e.preventDefault()}
              onDrop={() => { if (draggingIdx !== null) onMoveStep(draggingIdx, idx); setDraggingIdx(null); }}
              className={`bg-gray-800 rounded-lg p-3 border ${
                draggingIdx === idx ? 'border-blue-500 opacity-50' : 'border-gray-700'
              } ${step.highlight ? 'ring-1 ring-yellow-500/50' : ''}`}
            >
              <div className="flex items-center gap-2">
                <span className="cursor-grab text-gray-600 text-xs">⋮⋮</span>
                <span className="text-xs text-gray-500 w-6 text-center">{idx + 1}</span>

                {/* 类型选择 */}
                <select
                  value={step.type}
                  onChange={e => onUpdateStep(idx, { type: e.target.value as StepType })}
                  className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white"
                >
                  {STEP_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.icon} {t.label}</option>
                  ))}
                </select>

                {/* 目标 */}
                <input
                  type="text"
                  defaultValue={step.target || ''}
                  onBlur={e => { if (e.target.value !== (step.target || '')) onUpdateStep(idx, { target: e.target.value }); }}
                  placeholder="目标 (CSS / 坐标)"
                  className="flex-1 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white font-mono"
                />

                {/* 值 */}
                {(step.type === 'input' || step.type === 'wait' || step.type === 'keypress') && (
                  <input
                    type="text"
                    defaultValue={step.value || ''}
                    onBlur={e => { if (e.target.value !== (step.value || '')) onUpdateStep(idx, { value: e.target.value }); }}
                    placeholder={step.type === 'wait' ? 'ms' : step.type === 'keypress' ? 'Enter / Cmd+S' : '输入内容'}
                    className="w-32 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white"
                  />
                )}

                {/* 重点标记 */}
                <button
                  onClick={() => onUpdateStep(idx, { highlight: !step.highlight })}
                  title="标记为重点功能（视频中视觉凸显）"
                  className={`w-7 h-7 rounded text-sm ${
                    step.highlight ? 'bg-yellow-500/20 text-yellow-400' : 'text-gray-600 hover:bg-gray-700'
                  }`}
                >
                  ⭐
                </button>

                {/* 删除 */}
                <button
                  onClick={() => onRemoveStep(idx)}
                  className="w-7 h-7 rounded text-sm text-red-500 hover:bg-red-900/30"
                >
                  ×
                </button>
              </div>

              {/* 说明 */}
              <input
                type="text"
                defaultValue={step.description || ''}
                onBlur={e => { if (e.target.value !== (step.description || '')) onUpdateStep(idx, { description: e.target.value }); }}
                placeholder="说明（出现在字幕和手册中）"
                className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 mt-2"
              />
            </div>
          ))
        )}
      </div>

      <div className="pt-3 border-t border-gray-700 flex justify-end gap-2">
        <button
          onClick={onUseInTask}
          className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm rounded-lg"
        >
          ✓ 使用此路径创建任务
        </button>
      </div>
    </div>
  );
}