import { useEffect, useState } from 'react';

interface ConfigState {
  app?: {
    mode?: string;
    interaction_mode?: string;
    output_dir?: string;
    language?: string;
  };
  llm?: {
    provider?: string;
    default?: LLMSection;
    vision?: LLMSection;
    copywriting?: LLMSection;
  };
  video?: {
    resolution?: string;
    fps?: number;
    codec?: string;
    mouse_speed?: number;
    highlight_style?: string;
    background_music?: string;
  };
  tts?: {
    enabled?: boolean;
    provider?: string;
    voice?: string;
    rate?: number;
    language?: string;
  };
}

interface LLMSection {
  api_key?: string;
  base_url?: string;
  model_name?: string;
}

export function Settings({ onNavigate }: { onNavigate: (page: string) => void }) {
  const [config, setConfig] = useState<ConfigState>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then(r => r.json())
      .then(data => { setConfig(data.config || {}); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const resp = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = await resp.json();
      if (data.success) setSavedAt(Date.now());
      else alert('保存失败: ' + (data.error || '未知错误'));
    } catch (err) {
      alert('保存失败: ' + (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const testLLM = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch('/api/llm/test', { method: 'POST' });
      const data = await resp.json();
      setTestResult({
        ok: data.status === 'ok',
        message: data.status === 'ok' ? `LLM 连接正常: ${(data.response || '').slice(0, 80)}` : data.message,
      });
    } catch (err) {
      setTestResult({ ok: false, message: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const setLLM = (key: 'default' | 'vision' | 'copywriting', field: keyof LLMSection, value: string) => {
    setConfig({ ...config, llm: { ...config.llm, [key]: { ...(config.llm?.[key] || {}), [field]: value } } });
  };

  if (loading) return <div className="max-w-3xl mx-auto text-center py-20 text-gray-500">加载配置中...</div>;

  const llmConfigs = [
    { key: 'default', label: '默认 LLM', desc: '用于规划和文本生成' },
    { key: 'vision', label: 'Vision LLM', desc: '用于截图分析和界面识别' },
    { key: 'copywriting', label: 'Copywriting LLM', desc: '用于手册文案生成' },
  ] as const;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={() => onNavigate('home')} className="text-sm text-gray-400 hover:text-white">
            ← 返回首页
          </button>
          <h1 className="text-2xl font-bold text-white mt-2">系统设置</h1>
          <p className="text-sm text-gray-500 mt-1">配置 LLM、视频参数和应用设置</p>
        </div>
        <div className="flex items-center gap-3">
          {savedAt && Date.now() - savedAt < 3000 && (
            <span className="text-xs text-green-400">✓ 已保存</span>
          )}
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 text-white text-sm rounded-lg"
          >
            {saving ? '保存中...' : '💾 保存全部'}
          </button>
        </div>
      </div>

      {/* 应用设置 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">应用设置</h2>
        <div className="grid grid-cols-2 gap-4">
          <Select label="默认操作模式" value={config.app?.mode || 'auto'}
            options={[['browser', 'Browser Use'], ['computer', 'Computer Use'], ['auto', '自动检测']]}
            onChange={v => setConfig({ ...config, app: { ...config.app, mode: v } })} />
          <Select label="交互模式" value={config.app?.interaction_mode || 'semi-auto'}
            options={[['auto', '全自动'], ['semi-auto', '半自动'], ['script', '脚本模式']]}
            onChange={v => setConfig({ ...config, app: { ...config.app, interaction_mode: v } })} />
          <TextField label="输出目录" value={config.app?.output_dir || ''}
            onChange={v => setConfig({ ...config, app: { ...config.app, output_dir: v } })} />
          <Select label="语言" value={config.app?.language || 'zh-CN'}
            options={[['zh-CN', '中文'], ['en-US', 'English']]}
            onChange={v => setConfig({ ...config, app: { ...config.app, language: v } })} />
        </div>
      </div>

      {/* LLM 设置 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">LLM 服务配置</h2>
          <button onClick={testLLM} disabled={testing}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 text-white text-xs rounded-lg">
            {testing ? '测试中...' : '测试连接'}
          </button>
        </div>
        {testResult && (
          <div className={`text-xs px-3 py-2 rounded-lg ${
            testResult.ok ? 'bg-green-900/30 border border-green-800 text-green-400'
                          : 'bg-red-900/30 border border-red-800 text-red-400'
          }`}>
            {testResult.message}
          </div>
        )}
        {llmConfigs.map(({ key, label, desc }) => {
          const cfg = config.llm?.[key] || {};
          return (
            <div key={key} className="bg-gray-800 rounded-lg p-4 space-y-2">
              <div className="flex items-baseline justify-between">
                <div className="font-medium text-white text-sm">{label}</div>
                <div className="text-xs text-gray-500">{desc}</div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input type="text" placeholder="Model" value={cfg.model_name || ''}
                  onChange={e => setLLM(key, 'model_name', e.target.value)}
                  className="bg-gray-900 border border-gray-700 rounded px-2 py-1.5 text-xs text-gray-200 font-mono" />
                <input type="text" placeholder="Base URL" value={cfg.base_url || ''}
                  onChange={e => setLLM(key, 'base_url', e.target.value)}
                  className="bg-gray-900 border border-gray-700 rounded px-2 py-1.5 text-xs text-gray-200 font-mono truncate" />
                <input type="password" placeholder="API Key" value={cfg.api_key || ''}
                  onChange={e => setLLM(key, 'api_key', e.target.value)}
                  className="bg-gray-900 border border-gray-700 rounded px-2 py-1.5 text-xs text-gray-200 font-mono" />
              </div>
            </div>
          );
        })}
      </div>

      {/* 视频参数 */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">视频参数</h2>
        <div className="grid grid-cols-2 gap-4">
          <Select label="分辨率" value={config.video?.resolution || '1920x1080'}
            options={[['1280x720', '720p'], ['1920x1080', '1080p'], ['2560x1440', '2K'], ['3840x2160', '4K']]}
            onChange={v => setConfig({ ...config, video: { ...config.video, resolution: v } })} />
          <NumberField label="帧率 (fps)" value={config.video?.fps ?? 30} min={15} max={60}
            onChange={v => setConfig({ ...config, video: { ...config.video, fps: v } })} />
          <Select label="编码器" value={config.video?.codec || 'libx264'}
            options={[['libx264', 'H.264'], ['libx265', 'H.265'], ['libvpx-vp9', 'VP9']]}
            onChange={v => setConfig({ ...config, video: { ...config.video, codec: v } })} />
          <NumberField label="鼠标速度" value={config.video?.mouse_speed ?? 1.0} min={0.1} max={5} step={0.1}
            onChange={v => setConfig({ ...config, video: { ...config.video, mouse_speed: v } })} />
          <Select label="重点凸显样式" value={config.video?.highlight_style || 'glow'}
            options={[['glow', '光晕'], ['pulse', '脉冲'], ['zoom', '放大镜'], ['arrow', '箭头']]}
            onChange={v => setConfig({ ...config, video: { ...config.video, highlight_style: v } })} />
          <TextField label="背景音乐（可选）" value={config.video?.background_music || ''}
            placeholder="./assets/bgm.mp3"
            onChange={v => setConfig({ ...config, video: { ...config.video, background_music: v } })} />
        </div>
      </div>

      {/* TTS 设置（Phase 2） */}
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">语音合成 TTS</h2>
          <label className="flex items-center gap-2 text-xs text-gray-400">
            <input type="checkbox" checked={config.tts?.enabled ?? false}
              onChange={e => setConfig({ ...config, tts: { ...config.tts, enabled: e.target.checked } })}
              className="accent-blue-500" />
            启用 TTS
          </label>
        </div>
        <div className={`grid grid-cols-2 gap-4 ${config.tts?.enabled ? '' : 'opacity-40 pointer-events-none'}`}>
          <Select label="Provider" value={config.tts?.provider || 'edge-tts'}
            options={[['edge-tts', 'Edge TTS（免费）'], ['openai', 'OpenAI TTS'], ['azure', 'Azure TTS']]}
            onChange={v => setConfig({ ...config, tts: { ...config.tts, provider: v } })} />
          <TextField label="音色 Voice" value={config.tts?.voice || ''}
            placeholder="如 zh-CN-XiaoxiaoNeural"
            onChange={v => setConfig({ ...config, tts: { ...config.tts, voice: v } })} />
          <NumberField label="语速" value={config.tts?.rate ?? 1.0} min={0.5} max={2.0} step={0.1}
            onChange={v => setConfig({ ...config, tts: { ...config.tts, rate: v } })} />
          <Select label="语言" value={config.tts?.language || 'zh-CN'}
            options={[['zh-CN', '中文'], ['en-US', 'English']]}
            onChange={v => setConfig({ ...config, tts: { ...config.tts, language: v } })} />
        </div>
        {!config.tts?.enabled && (
          <p className="text-xs text-gray-600">未启用时仅生成字幕（SRT），视频中无配音</p>
        )}
      </div>

      <div className="text-xs text-gray-500 pb-8">
        配置文件位置: <code className="bg-gray-800 px-1.5 py-0.5 rounded text-gray-400">config.toml</code>。保存后立即生效（部分修改可能需要重启服务）。
      </div>
    </div>
  );
}

// === 通用表单字段 ===
function TextField({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <input type="text" value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono" />
    </div>
  );
}

function NumberField({ label, value, onChange, min, max, step }: {
  label: string; value: number; onChange: (v: number) => void;
  min?: number; max?: number; step?: number;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <input type="number" value={value} min={min} max={max} step={step}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" />
    </div>
  );
}

function Select({ label, value, options, onChange }: {
  label: string; value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{label}</label>
      <select value={value} onChange={e => onChange(e.target.value)}
        className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
        {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
    </div>
  );
}