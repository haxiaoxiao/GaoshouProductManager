"use client";

import { useEffect, useState } from "react";
import { useAppStore, type Task } from "@/lib/store/useAppStore";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CheckCircle, XCircle, Loader2, Monitor, X, OctagonX } from "lucide-react";

export default function ProgressPanel() {
  const currentTaskId = useAppStore((s) => s.currentTaskId);
  const tasks = useAppStore((s) => s.tasks);
  const setTasks = useAppStore((s) => s.setTasks);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const setCurrentTaskId = useAppStore((s) => s.setCurrentTaskId);
  const exploreScreenshots = useAppStore((s) => s.exploreScreenshots);
  const stopExplore = useAppStore((s) => s.stopExplore);
  const task = tasks.find((t) => t.id === currentTaskId);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!currentTaskId) return;
    let alive = true;
    const refresh = async () => {
      try {
        const resp = await fetch("/api/tasks", { cache: "no-store" });
        const data = await resp.json();
        if (alive && Array.isArray(data.tasks)) {
          const currentTasks = useAppStore.getState().tasks;
          const serverTasks = data.tasks as Task[];
          const localOnly = currentTasks.filter(
            (task) => task.mode === "explore" && !serverTasks.some((serverTask) => serverTask.id === task.id)
          );
          setTasks([...localOnly, ...serverTasks]);
        }
      } catch {
        // 保留本地状态，避免短暂网络错误打断进度面板
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [currentTaskId, setTasks]);

  if (!task) {
    return (
      <div className="space-y-6 max-w-3xl mx-auto">
        <h2 className="text-2xl font-bold">任务进度</h2>
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="text-muted-foreground">未选择任务</p>
            <Button variant="outline" onClick={() => setActivePanel("tasks")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回任务列表
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isError = task.status === "error";
  const isComplete = task.status === "completed";
  const isStopped = task.status === "stopped";
  const isRunning = task.status === "running";
  const isExploring = task.mode === "explore";

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <button
            onClick={() => setActivePanel("tasks")}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回任务列表
          </button>
          <h1 className="text-xl font-bold mt-2">{task.url || task.appPath || task.target || `任务 ${task.id.slice(0, 8)}`}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            模式: {task.mode || "auto"} · ID: {task.id.slice(0, 8)}
          </p>
        </div>
        {isComplete && (
          <Button onClick={() => { setCurrentTaskId(task.id); setActivePanel("result"); }}>
            查看结果 →
          </Button>
        )}
        {isRunning && isExploring && (
          <Button variant="destructive" size="sm" onClick={stopExplore}>
            <OctagonX className="mr-1.5 h-4 w-4" />
            停止探索
          </Button>
        )}
        {isStopped && (
          <Button onClick={() => { setCurrentTaskId(task.id); setActivePanel("home"); }}>
            查看已有结果 →
          </Button>
        )}
      </div>

      {/* 进度条 */}
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {isError ? (
                <XCircle className="h-5 w-5 text-destructive" />
              ) : isComplete ? (
                <CheckCircle className="h-5 w-5 text-green-500" />
              ) : isStopped ? (
                <OctagonX className="h-5 w-5 text-orange-500" />
              ) : (
                <Loader2 className="h-5 w-5 text-primary animate-spin" />
              )}
              <span className="text-sm font-medium">
                {isError ? "任务失败" : isComplete ? "任务完成" : isStopped ? "探索已停止" : isExploring ? "浏览器探索中..." : "执行中..."}
              </span>
            </div>
            <span className="text-sm font-mono tabular-nums">{task.progress}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ease-out ${
                isError ? "bg-destructive" : isComplete ? "bg-green-500" : "bg-primary"
              }`}
              style={{ width: `${task.progress}%` }}
            />
          </div>
          <p className="text-sm text-muted-foreground">{task.message}</p>
          {task.error && (
            <div className="mt-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
              <p className="text-xs text-destructive font-mono">{task.error}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 探索截图预览 */}
      {isExploring && exploreScreenshots.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Monitor className="h-4 w-4" />
              探索截图 ({exploreScreenshots.length} 张)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              {exploreScreenshots.map((shot, i) => (
                <button
                  key={i}
                  onClick={() => setExpandedIdx(i)}
                  className="relative group rounded-lg overflow-hidden border border-border hover:border-primary/50 transition-colors"
                >
                  <img
                    src={`data:image/png;base64,${shot.image}`}
                    alt={`探索截图 ${shot.round}`}
                    className="w-full h-auto"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2">
                    <p className="text-xs text-white truncate">#{shot.round} {shot.title}</p>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 截图放大浮层 */}
      {expandedIdx !== null && exploreScreenshots[expandedIdx] && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-8" onClick={() => setExpandedIdx(null)}>
          <div className="relative max-w-4xl w-full">
            <button
              className="absolute -top-10 right-0 text-white hover:text-white/80"
              onClick={() => setExpandedIdx(null)}
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={`data:image/png;base64,${exploreScreenshots[expandedIdx].image}`}
              alt="截图放大"
              className="w-full rounded-lg shadow-2xl"
            />
            <p className="text-center text-white/80 text-sm mt-3">
              #{exploreScreenshots[expandedIdx].round} — {exploreScreenshots[expandedIdx].title} ({exploreScreenshots[expandedIdx].url})
            </p>
          </div>
        </div>
      )}

      {/* 实时日志 */}
      {task.steps.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">实时日志</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="bg-muted/50 rounded-lg p-4 max-h-72 overflow-y-auto font-mono text-xs space-y-1.5">
              {task.steps.map((step, i) => (
                <div key={i} className="flex gap-2 leading-5">
                  <span className={
                    step.status === "done" ? "text-green-500" :
                    step.status === "running" ? "text-blue-500" :
                    step.status === "error" ? "text-destructive" :
                    "text-muted-foreground"
                  }>
                    {step.status === "done" ? "✓" : step.status === "running" ? "▶" : step.status === "error" ? "✗" : "○"}
                  </span>
                  <span className="flex-1">{step.name}{step.detail ? `: ${step.detail}` : ""}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 提示 */}
      {!isComplete && !isError && task.steps.length === 0 && exploreScreenshots.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-8">
          {isExploring
            ? "正在启动浏览器探索... 截图和分析结果会实时展示在这里。"
            : "等待 AI 执行任务中... 你可以在右侧对话中查看进度或给出指令。"}
        </p>
      )}
    </div>
  );
}
