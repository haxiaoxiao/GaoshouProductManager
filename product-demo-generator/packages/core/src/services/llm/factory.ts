/**
 * LLM Provider Factory
 */

import { ILLMProvider, LLMProviderConfig } from './index.js';
import { OpenAIProvider } from './providers/openai.js';

/**
 * 根据配置创建对应的 Provider 实例
 * OpenAI-compatible API 格式统一使用 OpenAIProvider
 */
export function createProvider(config: LLMProviderConfig): ILLMProvider {
  const providerType = (config.provider || 'openai').toLowerCase();

  switch (providerType) {
    case 'openai':
    case 'deepseek':
    case 'anthropic':
    case 'gemini':
    case 'ollama':
    default:
      // 所有 OpenAI-compatible API 使用同一个 Provider
      return new OpenAIProvider(config);
  }
}