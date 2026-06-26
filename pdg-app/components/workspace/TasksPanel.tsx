"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";

const STATUS_TABS = [
  { id: "all", label: "全部" },
  { id: "running", label: "录制中" },
  { id: "completed", label: "已完成" },
  { id: "error", label: "失败" },
] as const;

type Filter = (typeof STATUS_TABS)[number]["id"];

const statusLabel: Record<string, string> = {
  created: "准备中", running: "录制中", completed: "已完成", error: "失败",
};

export default function TasksPanel() {
  const tasks = useAppStore((s) => s.tasks);
  const deleteTask = useAppStore((s) => s.deleteTask);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const setCurrentTaskId = useAppStore((s) => s.setCurrentTaskId);

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    return tasks
      .filter((t) => (filter === "all" ? true : t.status === filter))
      .filter((t) => {
        if (!search.trim()) return true;
        const kw = search.toLowerCase();
        return (
          (t.url || "").toLowerCase().includes(kw) ||
          (t.appPath || "").toLowerCase().includes(kw) ||
          (t.target || "").toLowerCase().includes(kw) ||
          t.id.toLowerCase().includes(kw)
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [tasks, filter, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tasks.length };
    for (const t of tasks) c[t.status] = (c[t.status] || 0) + 1;
    return c;
  }, [tasks]);

  const handleClick = (task: (typeof tasks)[0]) => {
    setCurrentTaskId(task.id);
    setActivePanel(task.status === "completed" ? "result" : "progress");
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">任务列表</h1>
        <Button onClick={() => setActivePanel("home")}>+ 新建任务</Button>
      </div>

      {/* 搜索 + 筛选 */}
      <div className="flex flex-wrap gap-3 items-center">
        <Input
          placeholder="搜索 URL / 应用 / 任务 ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[200px]"
        />
        <div className="flex gap-1 bg-muted rounded-lg p-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs rounded transition-colors ${
                filter === tab.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label} ({counts[tab.id] || 0})
            </button>
          ))}
        </div>
      </div>

      {/* 列表 */}
      {filtered.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-muted-foreground text-lg">
            {tasks.length === 0 ? "暂无任务" : "没有匹配的任务"}
          </p>
          <p className="text-muted-foreground text-sm mt-2">
            {tasks.length === 0 ? "点击「新建任务」或在对话中说「探索 xxx」" : "试试调整搜索条件"}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((task) => (
            <Card
              key={task.id}
              className="p-4 cursor-pointer hover:border-primary/50 transition-colors group"
              onClick={() => handleClick(task)}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                    task.status === "completed" ? "bg-green-500" :
                    task.status === "running" ? "bg-blue-500 animate-pulse" :
                    task.status === "error" ? "bg-red-500" : "bg-gray-400"
                  }`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium group-hover:text-primary transition-colors truncate">
                      {task.url || task.appPath || task.target || `任务 ${task.id.slice(0, 8)}`}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {new Date(task.createdAt).toLocaleString("zh-CN")} · {task.mode || "auto"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{statusLabel[task.status]}</p>
                    <p className="text-sm font-medium">{task.progress}%</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                    onClick={(e) => { e.stopPropagation(); deleteTask(task.id); }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {task.error && <p className="mt-2 text-xs text-destructive truncate">{task.error}</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}