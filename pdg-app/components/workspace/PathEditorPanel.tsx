"use client";

import { useState } from "react";
import { useAppStore, type PathDraft, type PathStep, type StepType } from "@/lib/store/useAppStore";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Trash2, GripVertical, Plus, Star } from "lucide-react";

const STEP_TYPES: { value: StepType; label: string; icon: string }[] = [
  { value: "navigate", label: "导航", icon: "🌐" },
  { value: "click", label: "点击", icon: "👆" },
  { value: "input", label: "输入", icon: "⌨️" },
  { value: "scroll", label: "滚动", icon: "📜" },
  { value: "hover", label: "悬停", icon: "🎯" },
  { value: "wait", label: "等待", icon: "⏱️" },
  { value: "keypress", label: "快捷键", icon: "⌥" },
];

export default function PathEditorPanel() {
  const drafts = useAppStore((s) => s.drafts);
  const addDraft = useAppStore((s) => s.addDraft);
  const updateDraft = useAppStore((s) => s.updateDraft);
  const deleteDraft = useAppStore((s) => s.deleteDraft);
  const demoFlow = useAppStore((s) => s.demoFlow);
  const setActivePanel = useAppStore((s) => s.setActivePanel);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const active = drafts.find((d) => d.id === activeId);

  const handleNewBlank = () => {
    const draft: PathDraft = {
      id: crypto.randomUUID(),
      name: "新建路径",
      steps: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    addDraft(draft);
    setActiveId(draft.id);
  };

  const handleAddStep = () => {
    if (!active) return;
    const newStep: PathStep = { id: crypto.randomUUID(), type: "click", description: "新步骤" };
    updateDraft(active.id, { steps: [...active.steps, newStep] });
  };

  const handleUpdateStep = (idx: number, patch: Partial<PathStep>) => {
    if (!active) return;
    const newSteps = active.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    updateDraft(active.id, { steps: newSteps });
  };

  const handleRemoveStep = (idx: number) => {
    if (!active) return;
    updateDraft(active.id, { steps: active.steps.filter((_, i) => i !== idx) });
  };

  const handleMoveStep = (fromIdx: number, toIdx: number) => {
    if (!active || fromIdx === toIdx) return;
    const arr = [...active.steps];
    const [item] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, item);
    updateDraft(active.id, { steps: arr });
  };

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={() => setActivePanel("home")} className="text-sm text-muted-foreground hover:text-foreground">
            ← 返回首页
          </button>
          <h1 className="text-xl font-bold mt-1">路径编辑器</h1>
          <p className="text-xs text-muted-foreground mt-0.5">AI 探索生成路径草稿后，在此编辑确认</p>
        </div>
        <Button onClick={handleNewBlank} variant="outline" size="sm">
          <Plus className="h-4 w-4 mr-1" /> 新建空白
        </Button>
      </div>

      {/* 当前演示流程（来自 AI 生成） */}
      {demoFlow.length > 0 && (
        <Card className="p-4 space-y-2">
          <h3 className="text-sm font-semibold">当前 AI 生成的演示流程</h3>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {demoFlow.map((step) => (
              <div key={step.id} className="flex items-center gap-2 text-sm">
                <span className="font-mono text-xs w-5 text-center">{step.order}</span>
                <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${step.highlight ? "bg-yellow-500/20 text-yellow-700" : "bg-muted"}`}>
                  {step.action}
                </span>
                <span className="text-muted-foreground truncate">{step.description}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">在右侧对话中说"保存为草稿"，或"确认开始录制"</p>
        </Card>
      )}

      <div className="grid grid-cols-12 gap-4">
        {/* 草稿列表 */}
        <div className="col-span-4 space-y-2">
          <h3 className="text-sm font-semibold text-muted-foreground">路径草稿 ({drafts.length})</h3>
          {drafts.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground text-sm">暂无草稿</p>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {drafts.map((d) => (
                <Card
                  key={d.id}
                  onClick={() => setActiveId(d.id)}
                  className={`p-3 cursor-pointer transition-colors ${d.id === activeId ? "border-primary bg-primary/5" : "hover:border-muted-foreground"}`}
                >
                  <p className="text-sm font-medium truncate">{d.name}</p>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xs text-muted-foreground">{d.steps.length} 步</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={(e) => { e.stopPropagation(); deleteDraft(d.id); if (activeId === d.id) setActiveId(null); }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* 步骤编辑区 */}
        <div className="col-span-8">
          {!active ? (
            <div className="text-center py-20 text-muted-foreground">请选择左侧草稿，或新建一个</div>
          ) : (
            <Card className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">名称</label>
                  <Input
                    defaultValue={active.name}
                    onBlur={(e) => { if (e.target.value !== active.name) updateDraft(active.id, { name: e.target.value }); }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">目标 URL</label>
                  <Input
                    defaultValue={active.url || ""}
                    placeholder="https://..."
                    onBlur={(e) => updateDraft(active.id, { url: e.target.value || undefined })}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">步骤列表（拖拽排序）</h3>
                <Button size="sm" onClick={handleAddStep}>
                  <Plus className="h-3 w-3 mr-1" /> 添加步骤
                </Button>
              </div>

              <div className="space-y-2 max-h-[380px] overflow-y-auto">
                {active.steps.length === 0 ? (
                  <p className="text-center py-8 text-muted-foreground text-sm">暂无步骤，点击上方按钮添加</p>
                ) : (
                  active.steps.map((step, idx) => (
                    <div
                      key={step.id}
                      draggable
                      onDragStart={() => setDraggingIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => { if (draggingIdx !== null) handleMoveStep(draggingIdx, idx); setDraggingIdx(null); }}
                      className={`flex items-center gap-2 p-2 rounded-lg border transition-colors ${
                        draggingIdx === idx ? "border-primary opacity-50" : "border-border"
                      } ${step.highlight ? "ring-1 ring-yellow-500/50" : ""}`}
                    >
                      <GripVertical className="h-4 w-4 text-muted-foreground cursor-grab flex-shrink-0" />
                      <span className="text-xs font-mono w-5 text-muted-foreground">{idx + 1}</span>
                      <select
                        value={step.type}
                        onChange={(e) => handleUpdateStep(idx, { type: e.target.value as StepType })}
                        className="text-xs px-1.5 py-1 rounded border border-border bg-background"
                      >
                        {STEP_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.icon} {t.label}</option>
                        ))}
                      </select>
                      <Input
                        defaultValue={step.description || ""}
                        placeholder="步骤描述..."
                        className="flex-1 h-7 text-xs"
                        onBlur={(e) => handleUpdateStep(idx, { description: e.target.value })}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => handleUpdateStep(idx, { highlight: !step.highlight })}
                        title="标记为重点"
                      >
                        <Star className={`h-3 w-3 ${step.highlight ? "text-yellow-500 fill-yellow-500" : "text-muted-foreground"}`} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveStep(idx)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}