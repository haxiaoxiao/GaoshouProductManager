/**
 * Configuration Validator
 * 校验配置完整性和正确性，提供清晰的错误信息
 */

import { PDGConfig } from './schema.js';

export interface ValidationError {
  path: string;
  message: string;
  value?: unknown;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: string[];
}

export class ConfigValidator {
  /**
   * 校验完整配置
   */
  validate(config: PDGConfig): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: string[] = [];

    // 校验 app 配置
    this.validateApp(config.app, errors);

    // 校验 llm 配置
    this.validateLLM(config.llm, errors, warnings);

    // 校验 video 配置
    this.validateVideo(config.video, errors);

    // 校验 subtitle 配置
    this.validateSubtitle(config.subtitle, errors);

    // 校验 server 配置
    this.validateServer(config.server, errors);

    // TTS 是可选的，仅在 enabled 时校验
    if (config.tts?.enabled) {
      this.validateTTS(config.tts, errors);
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  private validateApp(app: PDGConfig['app'], errors: ValidationError[]) {
    if (!app) {
      errors.push({ path: 'app', message: 'app 配置段缺失' });
      return;
    }
    const validModes = ['browser', 'computer', 'auto'];
    if (app.mode && !validModes.includes(app.mode)) {
      errors.push({ path: 'app.mode', message: `无效模式，可选: ${validModes.join(', ')}`, value: app.mode });
    }
    const validInteraction = ['auto', 'script', 'semi-auto'];
    if (app.interaction_mode && !validInteraction.includes(app.interaction_mode)) {
      errors.push({ path: 'app.interaction_mode', message: `无效交互模式，可选: ${validInteraction.join(', ')}`, value: app.interaction_mode });
    }
  }

  private validateLLM(llm: PDGConfig['llm'], errors: ValidationError[], warnings: string[]) {
    if (!llm) {
      errors.push({ path: 'llm', message: 'llm 配置段缺失' });
      return;
    }

    // 检查是否至少有一个 provider 配置了 api_key
    const providerKeys = Object.keys(llm).filter(k => k !== 'provider' && typeof llm[k] === 'object');
    if (providerKeys.length === 0) {
      warnings.push('未配置任何 LLM provider，运行时需要通过环境变量提供 API Key');
    } else {
      for (const key of providerKeys) {
        const entry = llm[key] as { model_name?: string; api_key?: string };
        if (!entry.model_name) {
          errors.push({ path: `llm.${key}.model_name`, message: `LLM provider "${key}" 缺少 model_name` });
        }
        if (!entry.api_key || entry.api_key === 'your-api-key-here') {
          warnings.push(`llm.${key}.api_key 未配置或使用了占位符`);
        }
      }
    }
  }

  private validateVideo(video: PDGConfig['video'], errors: ValidationError[]) {
    if (!video) return;
    if (video.fps && (video.fps < 1 || video.fps > 120)) {
      errors.push({ path: 'video.fps', message: 'fps 应在 1-120 之间', value: video.fps });
    }
    if (video.mouse_speed && (video.mouse_speed < 0.1 || video.mouse_speed > 10)) {
      errors.push({ path: 'video.mouse_speed', message: 'mouse_speed 应在 0.1-10 之间', value: video.mouse_speed });
    }
    const validStyles = ['glow', 'zoom', 'arrow', 'pulse'];
    if (video.highlight_style && !validStyles.includes(video.highlight_style)) {
      errors.push({ path: 'video.highlight_style', message: `无效高亮样式，可选: ${validStyles.join(', ')}`, value: video.highlight_style });
    }
  }

  private validateTTS(tts: PDGConfig['tts'], errors: ValidationError[]) {
    if (!tts) return;
    const validProviders = ['edge', 'openai', 'azure'];
    if (tts.provider && !validProviders.includes(tts.provider)) {
      errors.push({ path: 'tts.provider', message: `无效 TTS provider，可选: ${validProviders.join(', ')}`, value: tts.provider });
    }
    if (tts.speed && (tts.speed < 0.5 || tts.speed > 3.0)) {
      errors.push({ path: 'tts.speed', message: 'TTS 语速应在 0.5-3.0 之间', value: tts.speed });
    }
  }

  private validateSubtitle(subtitle: PDGConfig['subtitle'], errors: ValidationError[]) {
    if (!subtitle) return;
    if (subtitle.font_size && (subtitle.font_size < 8 || subtitle.font_size > 100)) {
      errors.push({ path: 'subtitle.font_size', message: '字幕字号应在 8-100 之间', value: subtitle.font_size });
    }
    const validPositions = ['top', 'center', 'bottom'];
    if (subtitle.position && !validPositions.includes(subtitle.position)) {
      errors.push({ path: 'subtitle.position', message: `无效字幕位置，可选: ${validPositions.join(', ')}`, value: subtitle.position });
    }
  }

  private validateServer(server: PDGConfig['server'], errors: ValidationError[]) {
    if (!server) return;
    if (server.port && (server.port < 1 || server.port > 65535)) {
      errors.push({ path: 'server.port', message: '端口号应在 1-65535 之间', value: server.port });
    }
  }
}