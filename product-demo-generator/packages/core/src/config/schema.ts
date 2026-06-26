/**
 * PDG Configuration Schema
 * Defines TypeScript types for config.toml
 */

export interface PDGConfig {
  app: AppConfig;
  llm: LLMConfig;
  video: VideoConfig;
  tts: TTSConfig;
  subtitle: SubtitleConfig;
  server: ServerConfig;
}

export interface AppConfig {
  mode: 'browser' | 'computer' | 'auto';
  interaction_mode: 'auto' | 'script' | 'semi-auto';
  output_dir: string;
  language: string;
}

export interface LLMConfig {
  provider: string;
  vision?: LLMProviderEntry;
  copywriting?: LLMProviderEntry;
  [providerName: string]: LLMProviderEntry | string | undefined;
}

export interface LLMProviderEntry {
  provider?: string;
  api_key?: string;
  base_url?: string;
  model_name: string;
  temperature?: number;
  max_tokens?: number;
}

export interface VideoConfig {
  resolution: string;
  fps: number;
  codec: string;
  mouse_speed: number;
  highlight_style: 'glow' | 'zoom' | 'arrow' | 'pulse';
}

export interface TTSConfig {
  enabled: boolean;
  provider: 'edge' | 'openai' | 'azure';
  voice_name: string;
  speed: number;
}

export interface SubtitleConfig {
  enabled: boolean;
  font: string;
  font_size: number;
  color: string;
  position: 'top' | 'center' | 'bottom';
  stroke_color: string;
  stroke_width: number;
}

export interface ServerConfig {
  port: number;
  host: string;
}

export const DEFAULT_CONFIG: PDGConfig = {
  app: { mode: 'browser', interaction_mode: 'semi-auto', output_dir: './output', language: 'zh-CN' },
  llm: { provider: 'openai' },
  video: { resolution: '1920x1080', fps: 30, codec: 'libx264', mouse_speed: 1.0, highlight_style: 'glow' },
  tts: { enabled: false, provider: 'edge', voice_name: 'zh-CN-XiaoxiaoNeural', speed: 1.0 },
  subtitle: { enabled: true, font: 'Microsoft YaHei', font_size: 28, color: '#FFFFFF', position: 'bottom', stroke_color: '#000000', stroke_width: 2 },
  server: { port: 3210, host: '127.0.0.1' },
};