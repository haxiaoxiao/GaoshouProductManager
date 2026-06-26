"use client";

import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store/useAppStore";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface ConfigState {
  app?: { mode?: string; interaction_mode?: string; output_dir?: string; language?: string };
  llm?: { provider?: string; default?: LLMSection; vision?: LLMSection; copywriting?: LLMSection };
  video?: { resolution?: string; fps?: number; codec?: string; mouse_speed?: number; highlight_style?: string };
  tts?: { enabled?: boolean; provider?: string; voice?: string; rate?: number; language?: string };
}

interface LLMSection { api_key?: string; base_url?: string; model_name?: string }

export default function SettingsPanel() {
  const mode = useAppStore((s) => s.mode);
  const setMode = useAppStore((s) => s.setMode);
  const outputs = useAppStore((s) => s.outputs);
  const setOutputs = useAppStore((s) => s.setOutputs);
  const setActivePanel = useAppStore((s) => s.setActivePanel);

  const [config, setConfig] = useState<ConfigState>({});
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    fetch("/api/config").then((r) => r.json()).then((data) => setConfig(data.config || {})).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const resp = await fetch("/api/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) });
      const data = await resp.json();
      if (data.success) setSavedAt(Date.now());
      else alert("保存失败: " + (data.error || "未知错误"));
    } catch (err) { alert("保存失败: " + (err as Error).message); }
    finally { setSaving(false); }
  };

  const testLLM = async () => {
    setTesting(true); setTestResult(null);
    try {
      const resp = await fetch("/api/llm/test", { method: "POST" });
      const data = await resp.json();
      setTestResult({ ok: data.status === "ok", message: data.status === "ok" ? "LLM 连接正常" : data.message });
    } catch (err) { setTestResult({ ok: false, message: (err as Error).message }); }
    finally { setTesting(false); }
  };

  const setLLM = (key: "default" | "vision" | "copywriting", field: keyof LLMSection, value: string) => {
    setConfig({ ...config, llm: { ...config.llm, [key]: { ...(config.llm?.[key] || {}), [field]: value } } });
  };

  const llmConfigs = [
    { key: "default" as const, label: "默认 LLM", desc: "规划和文本生成" },
    { key: "vision" as const, label: "Vision LLM", desc: "截图分析" },
    { key: "copywriting" as const, label: "Copywriting", desc: "文案生成" },
  ];

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={() => setActivePanel("home")} className="text-sm text-muted-foreground hover:text-foreground">← 返回首页</button>
          <h1 className="text-2xl font-bold mt-2">系统设置</h1>
          <p className="text-sm text-muted-foreground mt-1">配置 LLM、视频参数和应用设置</p>
        </div>
        <div className="flex items-center gap-3">
          {savedAt && Date.now() - savedAt < 3000 && <span className="text-xs text-green-500">已保存</span>}
          <Button onClick={save} disabled={saving}>{saving ? "保存中..." : "保存全部"}</Button>
        </div>
      </div>

      {/* 应用设置（快捷） */}
      <Card className="p-5 space-y-4">
        <h2 className="text-lg font-semibold">应用设置</h2>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">操作模式</label>
            <div className="flex gap-2">
              {(["browser", "computer", "auto"] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={`px-3 py-1.5 rounded text-xs border transition-colors ${mode === m ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
                  {m === "browser" ? "浏览器" : m === "computer" ? "桌面" : "自动"}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">产出类型</label>
            <div className="flex gap-2">
              {([{ key: "manual" as const, l: "手册" }, { key: "video" as const, l: "视频" }, { key: "both" as const, l: "两者" }]).map(({ key, l }) => (
                <button key={key} onClick={() => setOutputs(key)}
                  className={`px-3 py-1.5 rounded text-xs border transition-colors ${outputs === key ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* LLM 配置 */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">LLM 服务配置</h2>
          <Button variant="outline" size="sm" onClick={testLLM} disabled={testing}>
            {testing ? "测试中..." : "测试连接"}
          </Button>
        </div>
        {testResult && (
          <div className={`text-xs px-3 py-2 rounded-lg ${testResult.ok ? "bg-green-500/10 border border-green-500/30 text-green-600" : "bg-destructive/10 border border-destructive/30 text-destructive"}`}>
            {testResult.message}
          </div>
        )}
        {llmConfigs.map(({ key, label, desc }) => {
          const cfg = config.llm?.[key] || {};
          return (
            <div key={key} className="bg-muted rounded-lg p-4 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="font-medium text-sm">{label}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Input placeholder="Model" value={cfg.model_name || ""} onChange={(e) => setLLM(key, "model_name", e.target.value)} className="text-xs font-mono h-8" />
                <Input placeholder="Base URL" value={cfg.base_url || ""} onChange={(e) => setLLM(key, "base_url", e.target.value)} className="text-xs font-mono h-8" />
                <Input type="password" placeholder="API Key" value={cfg.api_key || ""} onChange={(e) => setLLM(key, "api_key", e.target.value)} className="text-xs font-mono h-8" />
              </div>
            </div>
          );
        })}
      </Card>

      {/* 视频参数 */}
      <Card className="p-5 space-y-4">
        <h2 className="text-lg font-semibold">视频参数</h2>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">分辨率</label>
            <select value={config.video?.resolution || "1920x1080"}
              onChange={(e) => setConfig({ ...config, video: { ...config.video, resolution: e.target.value } })}
              className="w-full h-8 px-2 text-xs rounded border border-border bg-background">
              <option value="1280x720">720p</option>
              <option value="1920x1080">1080p</option>
              <option value="2560x1440">2K</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">帧率 (fps)</label>
            <Input type="number" value={config.video?.fps ?? 30} min={15} max={60}
              onChange={(e) => setConfig({ ...config, video: { ...config.video, fps: Number(e.target.value) } })} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">编码器</label>
            <select value={config.video?.codec || "libx264"}
              onChange={(e) => setConfig({ ...config, video: { ...config.video, codec: e.target.value } })}
              className="w-full h-8 px-2 text-xs rounded border border-border bg-background">
              <option value="libx264">H.264</option>
              <option value="libx265">H.265</option>
              <option value="libvpx-vp9">VP9</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">重点凸显样式</label>
            <select value={config.video?.highlight_style || "glow"}
              onChange={(e) => setConfig({ ...config, video: { ...config.video, highlight_style: e.target.value } })}
              className="w-full h-8 px-2 text-xs rounded border border-border bg-background">
              <option value="glow">光晕</option>
              <option value="pulse">脉冲</option>
              <option value="zoom">放大镜</option>
              <option value="arrow">箭头</option>
            </select>
          </div>
        </div>
      </Card>

      {/* TTS */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">语音合成 TTS</h2>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={config.tts?.enabled ?? false}
              onChange={(e) => setConfig({ ...config, tts: { ...config.tts, enabled: e.target.checked } })}
              className="accent-primary" /> 启用
          </label>
        </div>
        <div className={`grid grid-cols-2 gap-4 ${config.tts?.enabled ? "" : "opacity-40 pointer-events-none"}`}>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Provider</label>
            <select value={config.tts?.provider || "edge-tts"}
              onChange={(e) => setConfig({ ...config, tts: { ...config.tts, provider: e.target.value } })}
              className="w-full h-8 px-2 text-xs rounded border border-border bg-background">
              <option value="edge-tts">Edge TTS（免费）</option>
              <option value="openai">OpenAI TTS</option>
              <option value="azure">Azure TTS</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">音色</label>
            <Input placeholder="zh-CN-XiaoxiaoNeural" value={config.tts?.voice || ""}
              onChange={(e) => setConfig({ ...config, tts: { ...config.tts, voice: e.target.value } })} className="h-8 text-xs" />
          </div>
        </div>
      </Card>

      <p className="text-xs text-muted-foreground pb-8">
        配置保存到 <code className="bg-muted px-1.5 py-0.5 rounded">config.toml</code>，部分修改需重启服务生效。
      </p>
    </div>
  );
}