import { useState, useRef, useCallback, useEffect } from 'react';
import { useTaskStore, type OutputType } from '../stores/task';

type SourceKind = 'url' | 'app';

interface UploadedFile {
  name: string;
  path: string;
  size: number;
  type: string;
}

export function Home({ onNavigate, onTargetChange, onConfigChange }: {
  onNavigate: (page: string, taskId?: string) => void;
  onTargetChange?: (target: string) => void;
  onConfigChange?: (config: { mode?: string; outputs?: string; uploadedDocs?: string[] }) => void;
}) {
  const [sourceKind, setSourceKind] = useState<SourceKind>('url');
  const [url, setUrl] = useState('');
  const [appPath, setAppPath] = useState('');
  const [mode, setMode] = useState('browser');
  const [outputs, setOutputs] = useState<OutputType>('both');
  const [docFiles, setDocFiles] = useState<UploadedFile[]>([]);
  const [sourceDir, setSourceDir] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [loading, setLoading] = useState(false);
  const { createTask, tasks } = useTaskStore();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ready = sourceKind === 'url' ? url.trim() : appPath.trim();
    if (!ready) return;
    setLoading(true);
    try {
      const id = await createTask({
        url: sourceKind === 'url' ? url.trim() : undefined,
        appPath: sourceKind === 'app' ? appPath.trim() : undefined,
        mode,
        outputs,
        docs: docFiles.length > 0 ? docFiles.map(f => f.path) : undefined,
        source: sourceDir.trim() || undefined,
      });
      onNavigate('progress', id);
    } catch (err) {
      alert('创建任务失败: ' + (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const sourceReady = sourceKind === 'url' ? !!url.trim() : !!appPath.trim();

  // 工作区配置变化时通知 App
  useEffect(() => {
    onConfigChange?.({
      mode,
      outputs,
      uploadedDocs: docFiles.length > 0 ? docFiles.map(f => f.name) : undefined,
    });
  }, [mode, outputs, docFiles, onConfigChange]);

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="bg-gray-900 border border-gray-700 rounded-xl p-8">
        <h1 className="text-2xl font-bold text-white mb-2">Product Demo Generator</h1>
        <p className="text-gray-400 mb-6">输入产品信息，自动生成演示手册和视频</p>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* 输入源类型 */}
          <div>
            <label className="block text-sm text-gray-400 mb-2">输入源</label>
            <div className="flex gap-2 mb-3">
              {([
                { v: 'url', label: '🌐 网页 URL' },
                { v: 'app', label: '💻 桌面应用' },
              ] as const).map(opt => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setSourceKind(opt.v)}
                  className={`px-3 py-1.5 text-xs rounded-lg border ${
                    sourceKind === opt.v
                      ? 'border-blue-500 bg-blue-900/40 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {sourceKind === 'url' ? (
              <input
                type="text"
                value={url}
                onChange={e => { setUrl(e.target.value); onTargetChange?.(e.target.value); }}
                onBlur={() => onTargetChange?.(url)}
                placeholder="https://example.com"
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
              />
            ) : (
              <AppPathInput value={appPath} onChange={v => { setAppPath(v); onTargetChange?.(v); }} />
            )}
          </div>

          {/* 操作模式 */}
          <div>
            <label className="block text-sm text-gray-400 mb-2">操作模式</label>
            <div className="grid grid-cols-3 gap-3">
              {[
                { value: 'browser', label: 'Browser Use', desc: '网页应用' },
                { value: 'computer', label: 'Computer Use', desc: '桌面应用' },
                { value: 'auto', label: '自动检测', desc: '智能判断' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMode(opt.value)}
                  className={`p-3 rounded-lg border text-left transition ${
                    mode === opt.value
                      ? 'border-blue-500 bg-blue-900/30 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-400 hover:border-gray-500'
                  }`}
                >
                  <div className="font-medium text-sm">{opt.label}</div>
                  <div className="text-xs mt-0.5 opacity-70">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 产出物选择 */}
          <div>
            <label className="block text-sm text-gray-400 mb-2">生成内容</label>
            <div className="grid grid-cols-3 gap-3">
              {([
                { value: 'manual', label: '📄 仅手册', desc: 'DOCX 文档' },
                { value: 'video', label: '🎬 仅视频', desc: 'MP4 + 字幕' },
                { value: 'both', label: '📦 全部', desc: '手册 + 视频' },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setOutputs(opt.value)}
                  className={`p-3 rounded-lg border text-left transition ${
                    outputs === opt.value
                      ? 'border-blue-500 bg-blue-900/30 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-400 hover:border-gray-500'
                  }`}
                >
                  <div className="font-medium text-sm">{opt.label}</div>
                  <div className="text-xs mt-0.5 opacity-70">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 高级选项 */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="text-xs text-gray-500 hover:text-gray-300"
            >
              {showAdvanced ? '▼' : '▶'} 高级选项（产品文档 / 源码目录）
            </button>
            {showAdvanced && (
              <div className="mt-3 space-y-3 pl-4 border-l-2 border-gray-700">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">产品文档（支持批量上传）</label>
                  <DropZone
                    hint="拖拽 .md / .pdf / .txt / .docx 到此（可多文件）"
                    accept=".md,.pdf,.txt,.docx,.markdown,text/*"
                    multiple={true}
                    files={docFiles}
                    onUploaded={files => setDocFiles(prev => [...prev, ...files])}
                    onRemove={(idx) => setDocFiles(prev => prev.filter((_, i) => i !== idx))}
                  />
                  <p className="text-xs text-gray-600 mt-1">作为 AI 理解产品的上下文资料</p>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">源码目录路径（可选）</label>
                  <input
                    type="text"
                    value={sourceDir}
                    onChange={e => setSourceDir(e.target.value)}
                    placeholder="./src 或 /path/to/project"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                  />
                  <p className="text-xs text-gray-600 mt-1">扫描项目结构提取路由/组件信息（目录路径暂不支持拖拽）</p>
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={loading || !sourceReady}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:text-gray-500 text-white font-medium py-3 rounded-lg transition"
            >
              {loading ? '创建中...' : '开始录制'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('path-editor')}
              className="px-5 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg border border-gray-700"
            >
              🛠 路径编辑器
            </button>
          </div>
        </form>
      </div>

      {/* 历史任务 */}
      {tasks.length > 0 && (
        <div className="bg-gray-900 border border-gray-700 rounded-xl p-6">
          <h2 className="text-lg font-semibold text-white mb-4">最近任务</h2>
          <div className="space-y-2">
            {tasks.slice(0, 5).map(task => (
              <div
                key={task.id}
                onClick={() => onNavigate(task.status === 'completed' ? 'result' : 'progress', task.id)}
                className="flex items-center justify-between px-4 py-3 bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-750 transition"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-white truncate">{task.url || task.appPath || task.id.slice(0, 8)}</div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {new Date(task.createdAt).toLocaleString('zh-CN')} · {outputLabel(task.outputs)}
                  </div>
                </div>
                <div className="flex items-center gap-2 ml-3">
                  <span className={`w-2 h-2 rounded-full ${
                    task.status === 'completed' ? 'bg-green-500' :
                    task.status === 'running' ? 'bg-blue-500 animate-pulse' :
                    task.status === 'error' ? 'bg-red-500' : 'bg-gray-500'
                  }`} />
                  <span className="text-xs text-gray-400">{task.progress}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 桌面应用路径输入组件（支持拖拽 .app 获取路径 + 手动输入） */
function AppPathInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [dragOver, setDragOver] = useState(false);

  const openFinder = async () => {
    try {
      const resp = await fetch('/api/picker/app', { method: 'POST' });
      const data = await resp.json();
      if (data.status === 'ok' && data.path) onChange(data.path);
    } catch { /* 非 macOS 或取消 */ }
  };

  return (
    <div
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault(); setDragOver(false);
        const files = e.dataTransfer.files;
        if (files.length > 0) { const f = files[0]; onChange((f as any).path || f.name); return; }
        const text = e.dataTransfer.getData('text/plain');
        if (text) onChange(text.trim());
      }}
      className={`flex gap-2 ${dragOver ? 'ring-2 ring-blue-500 ring-offset-1 ring-offset-gray-900 rounded-lg' : ''}`}
    >
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder="/Applications/XXX.app 或进程名"
        className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
      />
      <button
        type="button"
        onClick={openFinder}
        className="px-4 py-3 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg border border-gray-600 whitespace-nowrap"
        title="从 Finder 选择应用"
      >
        📂 选择
      </button>
    </div>
  );
}

/** 拖拽/批量上传组件 */
function DropZone({
  hint, accept, multiple, files, onUploaded, onRemove,
}: {
  hint: string;
  accept?: string;
  multiple?: boolean;
  files: UploadedFile[];
  onUploaded: (files: UploadedFile[]) => void;
  onRemove: (index: number) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(async (fileList: FileList | File[]) => {
    if (!fileList || (fileList as FileList).length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      const arr = Array.from(fileList as FileList);
      for (const f of arr) fd.append('files', f, f.name);
      const resp = await fetch('/api/upload', { method: 'POST', body: fd });
      const text = await resp.text();
      if (!text) throw new Error('服务器无响应，文件可能过大或上传超时');
      let data: any;
      try { data = JSON.parse(text); } catch { throw new Error('服务器返回非 JSON: ' + text.slice(0, 100)); }
      if (data.status !== 'ok') throw new Error(data.message || '上传失败');
      onUploaded(data.files as UploadedFile[]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }, [onUploaded]);

  return (
    <div>
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length > 0) upload(e.dataTransfer.files);
        }}
        className={`border-2 border-dashed rounded-lg px-4 py-6 text-center cursor-pointer transition ${
          dragOver ? 'border-blue-500 bg-blue-900/20' :
          uploading ? 'border-yellow-600 bg-yellow-900/10' :
          'border-gray-600 bg-gray-800/50 hover:border-gray-500'
        }`}
      >
        <div className="text-3xl mb-1">{uploading ? '⏳' : '📁'}</div>
        <div className="text-sm text-gray-300">
          {uploading ? '上传中...' : hint}
        </div>
        <div className="text-xs text-gray-600 mt-1">
          {multiple ? '可多文件 · ' : ''}拖拽到此或点击选择
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={e => {
            if (e.target.files) upload(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {error && <div className="text-xs text-red-400 mt-2">{error}</div>}
      {files.length > 0 && (
        <div className="mt-2 space-y-1">
          {files.map((f, i) => (
            <div key={i} className="flex items-center justify-between bg-gray-800 rounded px-3 py-1.5 text-xs">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-base">{iconFor(f.type)}</span>
                <span className="text-gray-300 truncate">{f.name}</span>
                <span className="text-gray-600 flex-shrink-0">{formatSize(f.size)}</span>
              </div>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onRemove(i); }}
                className="text-gray-500 hover:text-red-400 ml-2"
                title="移除"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function iconFor(type: string): string {
  if (['pdf'].includes(type)) return '📕';
  if (['md', 'markdown', 'txt'].includes(type)) return '📝';
  if (['docx', 'doc'].includes(type)) return '📄';
  if (['app', 'exe', 'dmg', 'appimage'].includes(type)) return '💻';
  return '📎';
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function outputLabel(o?: OutputType): string {
  switch (o) {
    case 'manual': return '📄 手册';
    case 'video': return '🎬 视频';
    case 'both': return '📦 全部';
    default: return '—';
  }
}