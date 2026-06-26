export * from './schema.js';
export * from './loader.js';
export * from './validator.js';

import { ConfigLoader, LoadConfigOptions } from './loader.js';
import { ConfigValidator } from './validator.js';
import { PDGConfig } from './schema.js';

/**
 * 便捷函数：加载并校验配置
 */
export async function loadAndValidateConfig(options?: LoadConfigOptions) {
  const loader = new ConfigLoader();
  const config: PDGConfig = await loader.load(options);
  const validator = new ConfigValidator();
  const result = validator.validate(config);
  return { config, validation: result, configPath: loader.getConfigPath() };
}