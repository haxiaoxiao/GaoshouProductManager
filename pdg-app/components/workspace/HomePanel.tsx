"use client";

import { useState } from "react";
import { useAppStore, type OutputType } from "@/lib/store/useAppStore";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Sparkles, Globe, Monitor, Zap, FileText, Video, Package, ArrowRight, FolderSearch, X } from "lucide-react";

type SourceKind = "url" | "app";

export default function HomePanel() {
  const target = useAppStore((s) => s.target);
  const setTarget = useAppStore((s) => s.setTarget);
  const mode = useAppStore((s) => s.mode);
  const setMode = useAppStore((s) => s.setMode);
  const outputs = useAppStore((s) => s.outputs);
  const setOutputs = useAppStore((s) => s.setOutputs);
  const featureMap = useAppStore((s) => s.featureMap);
  const removeFeatureNode = useAppStore((s) => s.removeFeatureNode);
  const demoFlow = useAppStore((s) => s.demoFlow);
  const tasks = useAppStore((s) => s.tasks);
  const setActivePanel = useAppStore((s) => s.setActivePanel);
  const setCurrentTaskId = useAppStore((s) => s.setCurrentTaskId);
  const addTask = useAppStore((s) => s.addTask);

  const [sourceKind, setSourceKind] = useState<SourceKind>("url");
  const [loading, setLoading] = useState(false);
  const [showAppPicker, setShowAppPicker] = useState(false);
  const [appList, setAppList] = useState<{ name: string; path: string }[]>([]);
  const [appListLoading, setAppListLoading] = useState(false);
  const [appSearch, setAppSearch] = useState("");

  const sourceReady = !!target.trim();

  const loadApps = async () => {
    if (appList.length > 0) { setShowAppPicker(!showAppPicker); return; }
    setAppListLoading(true);
    try {
      const resp = await fetch("/api/apps");
      const data = await resp.json();
      setAppList(data.apps || []);
      setShowAppPicker(true);
    } catch { /* ignore */ }
    finally { setAppListLoading(false); }
  };

  const selectApp = (app: { name: string; path: string }) => {
    setTarget(app.path);
    setShowAppPicker(false);
    setAppSearch("");
  };

  const filteredApps = appSearch
    ? appList.filter((a) => a.name.toLowerCase().includes(appSearch.toLowerCase()))
    : appList;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceReady) return;
    setLoading(true);
    try {
      const resp = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: sourceKind === "url" ? target.trim() : undefined,
          appPath: sourceKind === "app" ? target.trim() : undefined,
          mode,
          outputs,
          demoFlow,
        }),
      });
      const data = await resp.json();
      const task = {
        id: data.id,
        status: "created" as const,
        url: sourceKind === "url" ? target.trim() : undefined,
        appPath: sourceKind === "app" ? target.trim() : undefined,
        target: target.trim(),
        mode,
        outputs,
        progress: 0,
        message: "任务已创建",
        stage: "init",
        steps: [],
        createdAt: Date.now(),
      };
      addTask(task);
      setCurrentTaskId(data.id);
      setActivePanel("progress");
    } catch (err) {
      alert("创建任务失败: " + (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8 max-w-3xl mx-auto">
      {/* Header */}
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 flex items-center justify-center">
            <Sparkles className="h-5 w-5 text-primary" />
          </div>
          <div>
           <h1 className="text-2xl font-bold tracking-tight">Product Demo Generator</h1>
            <p className="text-sm text-muted-foreground">输入产品信息，AI 自动生成演示手册和视频</p>
          </div>
        </div>
      </div>

      {/* Main Form Card */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">创建演示任务</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* 输入源类型 */}
            <div className="space-y-3">
              <label className="text-sm font-medium">输入源</label>
              <div className="flex gap-2">
                {([
                  { v: "url" as const, label: "网页 URL", icon: Globe },
                  { v: "app" as const, label: "桌面应用", icon: Monitor },
                ] as const).map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setSourceKind(opt.v)}
                    className={`flex items-center gap-2 px-4 py-2 text-sm rounded-lg border transition-all duration-200 ${
                      sourceKind === opt.v
                        ? "border-primary bg-primary/5 text-foreground shadow-sm"
                        : "border-border bg-background text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <opt.icon className="h-4 w-4" />
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder={sourceKind === "url" ? "https://example.com" : "/Applications/XXX.app 或进程名"}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="h-11 flex-1"
                />
                {sourceKind === "app" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0 gap-2"
                    onClick={loadApps}
                    disabled={appListLoading}
                  >
                    <FolderSearch className="h-4 w-4" />
                    {appListLoading ? "加载中..." : "选择应用"}
                  </Button>
                )}
              </div>
              {sourceKind === "app" && showAppPicker && (
                <div className="border rounded-lg bg-popover shadow-md max-h-64 overflow-hidden flex flex-col">
                  <Input
                    placeholder="搜索应用..."
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    className="h-9 border-0 border-b rounded-none focus-visible:ring-0"
                    autoFocus
                  />
                  <div className="overflow-y-auto flex-1">
                    {filteredApps.length === 0 && (
                      <div className="px-3 py-2 text-xs text-muted-foreground">未找到应用</div>
                    )}
                    {filteredApps.map((app) => (
                      <button
                        key={app.path}
                        type="button"
                        className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors truncate"
                        onClick={() => selectApp(app)}
                      >
                        {app.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                设置后可直接提交，或在右侧对话中说 &ldquo;探索&rdquo; 让 AI 先分析功能
              </p>
            </div>

            {/* 操作模式 */}
            <div className="space-y-3">
              <label className="text-sm font-medium">操作模式</label>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { value: "browser", label: "Browser Use", desc: "网页应用", icon: Globe },
                  { value: "computer", label: "Computer Use", desc: "桌面应用", icon: Monitor },
                  { value: "auto", label: "自动检测", desc: "智能判断", icon: Zap },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMode(opt.value)}
                    className={`p-4 rounded-xl border text-left transition-all duration-200 ${
                      mode === opt.value
                        ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary/20"
                        : "border-border hover:border-primary/30 hover:bg-accent/50"
                    }`}
                  >
                    <opt.icon className={`h-5 w-5 mb-2 ${mode === opt.value ? "text-primary" : "text-muted-foreground"}`} />
                    <div className="font-medium text-sm">{opt.label}</div>
                    <div className="text-xs mt-0.5 text-muted-foreground">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* 产出类型 */}
            <div className="space-y-3">
              <label className="text-sm font-medium">生成内容</label>
              <div className="grid grid-cols-3 gap-3">
                {([
                  { value: "manual" as OutputType, label: "仅手册", desc: "DOCX 文档", icon: FileText },
                  { value: "video" as OutputType, label: "仅视频", desc: "MP4 + 字幕", icon: Video },
                  { value: "both" as OutputType, label: "全部", desc: "手册 + 视频", icon: Package },
                ]).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setOutputs(opt.value)}
                    className={`p-4 rounded-xl border text-left transition-all duration-200 ${
                      outputs === opt.value
                        ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary/20"
                        : "border-border hover:border-primary/30 hover:bg-accent/50"
                    }`}
                  >
                    <opt.icon className={`h-5 w-5 mb-2 ${outputs === opt.value ? "text-primary" : "text-muted-foreground"}`} />
                    <div className="font-medium text-sm">{opt.label}</div>
                    <div className="text-xs mt-0.5 text-muted-foreground">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* 提交按钮 */}
            <div className="flex gap-3 pt-2">
              <Button type="submit" disabled={loading || !sourceReady} className="flex-1 h-11">
                {loading ? "创建中..." : "开始录制"}
                {!loading && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
              <Button type="button" variant="outline" className="h-11" onClick={() => setActivePanel("path-editor")}>
                路径编辑器
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 功能地图展示 */}
      {featureMap && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-yellow-500" />
              功能结构图
            </CardTitle>
          </CardHeader>
          <CardContent>
            <FeatureTree node={featureMap} depth={0} path={[]} onRemove={removeFeatureNode} />
          </CardContent>
        </Card>
      )}

      {/* 演示流程预览 */}
      {demoFlow.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">演示流程 ({demoFlow.length} 步)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {demoFlow.map((step) => (
              <div
                key={step.id}
                className={`flex items-start gap-3 text-sm p-3 rounded-lg transition-colors ${
                  step.highlight
                    ? "bg-yellow-500/10 border border-yellow-500/20"
                    : "bg-muted/50"
                }`}
              >
                <span className="font-mono text-xs bg-primary/10 text-primary rounded-md px-2 py-0.5 mt-0.5">
                  {step.order}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="font-medium">[{step.action}]</span>{" "}
                  <span className="text-muted-foreground">{step.target}</span>
                  {step.description && (
                    <p className="text-muted-foreground text-xs mt-0.5">{step.description}</p>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 历史任务快捷入口 */}
      {tasks.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">最近任务</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => setActivePanel("tasks")}>
                查看全部
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {tasks.slice(0, 3).map((task) => (
              <div
                key={task.id}
                onClick={() => {
                  setCurrentTaskId(task.id);
                  setActivePanel(task.status === "completed" ? "result" : "progress");
                }}
                className="flex items-center justify-between p-3 rounded-lg bg-muted/40 cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">
                    {task.url || task.appPath || task.id.slice(0, 8)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(task.createdAt).toLocaleString("zh-CN")}
                  </p>
                </div>
                <div className="flex items-center gap-2 ml-3">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      task.status === "completed"
                        ? "bg-green-500"
                        : task.status === "running"
                        ? "bg-blue-500 animate-pulse"
                        : task.status === "error"
                        ? "bg-red-500"
                        : "bg-muted-foreground/30"
                    }`}
                  />
                  <span className="text-xs text-muted-foreground">{task.progress}%</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FeatureTree({
  node,
  depth,
  path,
  onRemove,
}: {
  node: { name: string; description?: string; children?: any[] };
  depth: number;
  path: number[];
  onRemove: (path: number[]) => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <div className={`${depth > 0 ? "ml-4 border-l pl-3 border-border" : ""}`}>
      <div
        className="text-sm py-1 flex items-center group relative"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <span className="font-medium">{node.name}</span>
        {node.description && (
          <span className="text-muted-foreground ml-2 text-xs">— {node.description}</span>
        )}
        {hovered && path.length > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(path); }}
            className="ml-2 p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
            title="删除此节点"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      {node.children?.map((child: any, i: number) => (
        <FeatureTree key={i} node={child} depth={depth + 1} path={[...path, i]} onRemove={onRemove} />
      ))}
    </div>
  );
}
