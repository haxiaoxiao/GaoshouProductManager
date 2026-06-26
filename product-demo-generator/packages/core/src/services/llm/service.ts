/**
 * LLM Service - 管理多个 Provider，按任务分配模型
 */

import { ILLMProvider, LLMMessage, LLMOptions, LLMResponse, LLMProviderConfig } from './index.js';
import { createProvider } from './factory.js';
import { PDGConfig } from '../../config/schema.js';

export class LLMService {
  private providers: Map<string, ILLMProvider> = new Map();
  private defaultProvider: ILLMProvider | null = null;

  /**
   * 从 PDGConfig 初始化所有配置的 Provider
   */
  initFromConfig(config: PDGConfig): void {
    const llmConfig = config.llm;

    for (const [key, entry] of Object.entries(llmConfig)) {
      if (key === 'provider' || typeof entry !== 'object' || entry === null) continue;

      const providerEntry = entry as { api_key?: string; base_url?: string; model_name?: string; provider?: string; temperature?: number; max_tokens?: number };
      if (!providerEntry.api_key || !providerEntry.model_name) continue;

      const providerConfig: LLMProviderConfig = {
        provider: providerEntry.provider || llmConfig.provider || 'openai',
        apiKey: providerEntry.api_key,
        baseUrl: providerEntry.base_url || 'https://api.openai.com/v1',
        modelName: providerEntry.model_name,
        temperature: providerEntry.temperature,
        maxTokens: providerEntry.max_tokens,
      };

      const provider = createProvider(providerConfig);
      this.providers.set(key, provider);

      if (!this.defaultProvider || key === 'default') {
        this.defaultProvider = provider;
      }
    }
  }

  /**
   * 获取指定任务的 Provider（fallback 到 default）
   */
  getProvider(task?: string): ILLMProvider {
    if (task && this.providers.has(task)) {
      return this.providers.get(task)!;
    }
    if (!this.defaultProvider) {
      throw new Error('No LLM provider configured. Run `pdg init` and set your API key.');
    }
    return this.defaultProvider;
  }

  chat(messages: LLMMessage[], options?: LLMOptions, task?: string): Promise<LLMResponse> {
    return this.getProvider(task).chat(messages, options);
  }

  vision(prompt: string, images: Buffer[], options?: LLMOptions, task?: string): Promise<LLMResponse> {
    return this.getProvider(task).vision(prompt, images, options);
  }

  stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions, task?: string): Promise<LLMResponse> {
    return this.getProvider(task).stream(messages, onChunk, options);
  }
}