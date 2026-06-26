/**
 * TOML Configuration Loader
 * 优先级: CLI参数 > 环境变量 > config.toml > 默认值
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { parse as parseToml } from '@iarna/toml';
import { PDGConfig, DEFAULT_CONFIG } from './schema.js';

export interface LoadConfigOptions {
  /** 配置文件路径，默认为 cwd/config.toml */
  configPath?: string;
  /** CLI参数覆盖 (最高优先级) */
  overrides?: Partial<Record<string, unknown>>;
  /** 是否加载环境变量，默认 true */
  loadEnv?: boolean;
}

/**
 * 查找配置文件路径
 * 从当前目录向上查找 config.toml 或 pdg.toml
 */
function findConfigFile(startDir: string): string | null {
  const configNames = ['config.toml', 'pdg.toml'];
  let dir = startDir;

  while (true) {
    for (const name of configNames) {
      const filePath = resolve(dir, name);
      if (existsSync(filePath)) {
        return filePath;
      }
    }
    const parentDir = dirname(dir);
    if (parentDir === dir) break; // 到达根目录
    dir = parentDir;
  }
  return null;
}

/**
 * 从环境变量读取配置
 * 格式: PDG_<SECTION>_<KEY> (全大写，下划线分隔)
 * 例如: PDG_APP_OUTPUT_DIR, PDG_SERVER_PORT, PDG_LLM_DEFAULT_API_KEY
 */
function loadFromEnv(): Record<string, unknown> {
  const envConfig: Record<string, Record<string, unknown>> = {};
  const prefix = 'PDG_';

  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith(prefix) || value === undefined) continue;

    const parts = key.slice(prefix.length).toLowerCase().split('_');
    if (parts.length < 2) continue;

    const section = parts[0];
    const field = parts.slice(1).join('_');

    if (!envConfig[section]) {
      envConfig[section] = {};
    }

    // 尝试类型转换
    envConfig[section][field] = parseEnvValue(value);
  }

  return envConfig;
}

/**
 * 解析环境变量值，尝试转换类型
 */
function parseEnvValue(value: string): unknown {
  // 布尔值
  if (value.toLowerCase() === 'true') return true;
  if (value.toLowerCase() === 'false') return false;

  // 数字
  const num = Number(value);
  if (!isNaN(num) && value.trim() !== '') return num;

  // 数组 (JSON 格式)
  if (value.startsWith('[') && value.endsWith(']')) {
    try {
      return JSON.parse(value);
    } catch {
      // 忽略解析失败
    }
  }

  return value;
}

/**
 * 深度合并对象，source 覆盖 target
 */
function deepMerge<T extends Record<string, unknown>>(target: T, source: Record<string, unknown>): T {
  const result = { ...target } as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    const sourceVal = source[key];
    const targetVal = result[key];

    if (
      sourceVal !== null &&
      typeof sourceVal === 'object' &&
      !Array.isArray(sourceVal) &&
      targetVal !== null &&
      typeof targetVal === 'object' &&
      !Array.isArray(targetVal)
    ) {
      result[key] = deepMerge(
        targetVal as Record<string, unknown>,
        sourceVal as Record<string, unknown>
      );
    } else if (sourceVal !== undefined) {
      result[key] = sourceVal;
    }
  }

  return result as T;
}

/**
 * CLI 参数扁平 key 转为嵌套对象
 * 例如: { 'server.port': 8080 } => { server: { port: 8080 } }
 */
function unflatten(flat: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split('.');
    let current = result;

    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!current[part] || typeof current[part] !== 'object') {
        current[part] = {};
      }
      current = current[part] as Record<string, unknown>;
    }

    current[parts[parts.length - 1]] = value;
  }

  return result;
}

export class ConfigLoader {
  private config: PDGConfig | null = null;
  private configPath: string | null = null;

  /**
   * 加载配置
   * 优先级: overrides(CLI) > env > toml file > defaults
   */
  async load(options: LoadConfigOptions = {}): Promise<PDGConfig> {
    const { configPath, overrides, loadEnv = true } = options;

    // 1. 从默认值开始
    let merged: Record<string, unknown> = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, unknown>;

    // 2. 加载 TOML 文件
    const tomlPath = configPath || findConfigFile(process.cwd());
    if (tomlPath && existsSync(tomlPath)) {
      this.configPath = tomlPath;
      const tomlContent = readFileSync(tomlPath, 'utf-8');
      const tomlData = parseToml(tomlContent) as Record<string, unknown>;
      merged = deepMerge(merged, tomlData);
    }

    // 3. 加载环境变量
    if (loadEnv) {
      const envData = loadFromEnv();
      merged = deepMerge(merged, envData);
    }

    // 4. 应用 CLI 参数覆盖 (最高优先级)
    if (overrides && Object.keys(overrides).length > 0) {
      const unflattened = unflatten(overrides as Record<string, unknown>);
      merged = deepMerge(merged, unflattened);
    }

    this.config = merged as unknown as PDGConfig;
    return this.config;
  }

  /**
   * 获取当前已加载的配置
   */
  getConfig(): PDGConfig {
    if (!this.config) {
      throw new Error('Config not loaded. Call load() first.');
    }
    return this.config;
  }

  /**
   * 获取配置文件路径
   */
  getConfigPath(): string | null {
    return this.configPath;
  }

  /**
   * 重新加载配置
   */
  async reload(options?: LoadConfigOptions): Promise<PDGConfig> {
    this.config = null;
    return this.load(options);
  }
}

/** 全局单例 */
let globalLoader: ConfigLoader | null = null;

export function getConfigLoader(): ConfigLoader {
  if (!globalLoader) {
    globalLoader = new ConfigLoader();
  }
  return globalLoader;
}

export function resetConfigLoader(): void {
  globalLoader = null;
}