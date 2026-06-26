/**
 * LLM Service - Provider abstraction layer
 */

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | LLMContentPart[];
}

export interface LLMContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string; detail?: 'auto' | 'low' | 'high' };
}

export interface LLMOptions {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stop?: string[];
}

export interface LLMResponse {
  content: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  finishReason?: string;
}

export interface ILLMProvider {
  readonly name: string;
  chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse>;
  vision(prompt: string, images: Buffer[], options?: LLMOptions): Promise<LLMResponse>;
  stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<LLMResponse>;
}

export interface LLMProviderConfig {
  provider?: string;
  apiKey: string;
  baseUrl: string;
  modelName: string;
  temperature?: number;
  maxTokens?: number;
}

export { LLMService } from './service.js';
export { OpenAIProvider } from './providers/openai.js';
export { createProvider } from './factory.js';