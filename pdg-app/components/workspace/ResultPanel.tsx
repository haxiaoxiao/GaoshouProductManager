"use client";

import { useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function ResultPanel() {
  const currentTaskId = useAppStore((s) => s.currentTaskId);
  const tasks = useAppStore((s) => s.tasks);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const task = tasks.find((t) => t.id === currentTaskId);

  const [activeTab, setActiveTab] = useState<"manual" | "video" | "screenshots">("manual");

  if (!task) {
    return (
      <div className="space-y-4 max-w-3xl mx-auto">
        <h2 className="text-2xl font-bold">录制结果</h2>
        <p className="text-muted-foreground">任务不存在</p>
        <Button variant="outline" onClick={() => setActivePanel("home")}>返回首页</Button>
      </div>
    );
  }

  const result = task.result || {};
  const screenshots = result.screenshots || [];
  const isError = task.status === "error";
  const manualName = result.manualPath?.split("/").pop() || "manual";

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Header */}
      <div>
        <button onClick={() => setActivePanel("tasks")} className="text-sm text-muted-foreground hover:text-foreground">
          ← 返回任务列表
        </button>
        <div className="flex items-center justify-between mt-2">
          <div>
            <h1 className="text-2xl font-bold">{isError ? "录制失败" : "录制完成"}</h1>
            <p className="text-sm text-muted-foreground mt-1">{task.url || task.appPath || task.target || task.id.slice(0, 8)}</p>
          </div>
          <Button onClick={() => setActivePanel("home")}>+ 新建任务</Button>
        </div>
        {isError && task.error && (
          <div className="mt-3 p-3 rounded-lg bg-destructive/10 border border-destructive/30">
            <p className="text-sm text-destructive">{task.error}</p>
          </div>
        )}
      </div>

      {/* 摘要卡片 */}
      <div className="grid grid-cols-4 gap-3">
        <Card className="p-4 text-center"><p className="text-2xl font-bold">{task.steps.length}</p><p className="text-xs text-muted-foreground mt-1">操作步骤</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-bold">{screenshots.length}</p><p className="text-xs text-muted-foreground mt-1">截图</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-bold">{task.progress}%</p><p className="text-xs text-muted-foreground mt-1">完成度</p></Card>
        <Card className="p-4 text-center"><p className={`text-2xl font-bold ${isError ? "text-destructive" : "text-green-500"}`}>{isError ? "失败" : "完成"}</p><p className="text-xs text-muted-foreground mt-1">状态</p></Card>
      </div>

      {/* Tab 区域 */}
      <Card className="overflow-hidden">
        <div className="flex border-b border-border">
          {([
            { id: "manual" as const, label: "📄 产品手册", disabled: !result.manualPath },
            { id: "video" as const, label: "🎬 演示视频", disabled: !result.videoPath },
            { id: "screenshots" as const, label: `🖼️ 截图 (${screenshots.length})`, disabled: false },
          ]).map((tab) => (
            <button
              key={tab.id}
              onClick={() => !tab.disabled && setActiveTab(tab.id)}
              disabled={tab.disabled}
              className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
                tab.disabled ? "text-muted-foreground/50 cursor-not-allowed" :
                activeTab === tab.id ? "bg-muted text-foreground border-b-2 border-primary"
                                     : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-6 min-h-[250px]">
          {activeTab === "manual" && (
            result.manualPath ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-muted rounded-lg">
                  <div>
                    <p className="font-medium">{manualName}</p>
                    <p className="text-xs text-muted-foreground mt-1 break-all">{result.manualPath}</p>
                  </div>
                  <a href={`/api/files?path=${encodeURIComponent(result.manualPath)}`} download>
                    <Button>下载手册</Button>
                  </a>
                </div>
              </div>
            ) : <p className="text-center py-12 text-muted-foreground">手册尚未生成</p>
          )}

          {activeTab === "video" && (
            result.videoPath ? (
              <div className="space-y-4">
                <video src={`/api/files?path=${encodeURIComponent(result.videoPath)}`} controls className="w-full rounded-lg bg-black" />
              </div>
            ) : <p className="text-center py-12 text-muted-foreground">视频尚未生成</p>
          )}

          {activeTab === "screenshots" && (
            screenshots.length > 0 ? (
              <div className="grid grid-cols-3 gap-4">
                {screenshots.map((path, i) => (
                  <div key={i} className="bg-muted rounded-lg overflow-hidden">
                    <img src={`/api/files?path=${encodeURIComponent(path)}`} alt={`步骤 ${i + 1}`} className="w-full h-32 object-cover" />
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">步骤 {i + 1}</p>
                  </div>
                ))}
              </div>
            ) : <p className="text-center py-12 text-muted-foreground">暂无截图</p>
          )}
        </div>
      </Card>
    </div>
  );
}
