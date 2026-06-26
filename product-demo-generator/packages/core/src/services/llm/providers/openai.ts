/**
 * OpenAI-compatible Provider (supports OpenAI, DeepSeek, etc.)
 */

import { ILLMProvider, LLMMessage, LLMOptions, LLMResponse, LLMProviderConfig } from '../index.js';

export class OpenAIProvider implements ILLMProvider {
  readonly name: string;
  private apiKey: string;
  private baseUrl: string;
  private model: string;
  private defaultTemp: number;
  private defaultMaxTokens: number;

  constructor(config: LLMProviderConfig) {
    this.name = config.provider || 'openai';
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.model = config.modelName;
    this.defaultTemp = config.temperature ?? 0.7;
    this.defaultMaxTokens = config.maxTokens ?? 4096;
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    const body = {
      model: this.model,
      messages: messages.map(m => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? this.defaultTemp,
      max_tokens: options?.maxTokens ?? this.defaultMaxTokens,
      ...(options?.topP !== undefined && { top_p: options.topP }),
      ...(options?.stop && { stop: options.stop }),
    };

    return this.request(body);
  }

  async vision(prompt: string, images: Buffer[], options?: LLMOptions): Promise<LLMResponse> {
    const content: Array<{ type: string; text?: string; image_url?: { url: string; detail: string } }> = [
      { type: 'text', text: prompt },
    ];

    for (const img of images) {
      const base64 = img.toString('base64');
      content.push({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${base64}`, detail: 'high' },
      });
    }

    const body = {
      model: this.model,
      messages: [{ role: 'user', content }],
      temperature: options?.temperature ?? this.defaultTemp,
      max_tokens: options?.maxTokens ?? this.defaultMaxTokens,
    };

    return this.request(body);
  }

  async stream(
    messages: LLMMessage[],
    onChunk: (chunk: string) => void,
    options?: LLMOptions
  ): Promise<LLMResponse> {
    const body = {
      model: this.model,
      messages: messages.map(m => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? this.defaultTemp,
      max_tokens: options?.maxTokens ?? this.defaultMaxTokens,
      stream: true,
    };

    const response = await this.fetchWithRetry(`${this.baseUrl}/chat/completions`, body);

    if (!response.body) throw new Error('No response body for stream');

    let fullContent = '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value, { stream: true });
      const lines = chunk.split('\n').filter(l => l.startsWith('data: '));

      for (const line of lines) {
        const data = line.slice(6);
        if (data === '[DONE]') break;
        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content || '';
          if (delta) {
            fullContent += delta;
            onChunk(delta);
          }
        } catch { /* skip malformed chunks */ }
      }
    }

    return { content: fullContent };
}

  private async request(body: Record<string, unknown>): Promise<LLMResponse> {
    const response = await this.fetchWithRetry(`${this.baseUrl}/chat/completions`, body);
    const data = await response.json() as Record<string, unknown>;

    const choices = (data.choices as Array<{ message: { content: string }; finish_reason: string }>) || [];
    const usage = data.usage as { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined;

    return {
      content: choices[0]?.message?.content || '',
      finishReason: choices[0]?.finish_reason,
      usage: usage ? {
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
      } : undefined,
    };
  }

  private async fetchWithRetry(url: string, body: Record<string, unknown>, retries = 2): Promise<Response> {
    let lastError: Error | null = null;
    for (let i = 0; i < retries; i++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 180000); // 180s 超时
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (resp.ok || resp.status === 400) return resp;
        if (resp.status === 429 || resp.status >= 500) {
          const errBody = await resp.text().catch(() => '');
          lastError = new Error(`LLM API error ${resp.status}: ${errBody}`);
          if (i < retries - 1) {
            await new Promise(r => setTimeout(r, Math.pow(2, i) * 1000));
            continue;
          }
          throw lastError;
        }
        const errText = await resp.text();
        throw new Error(`LLM API error ${resp.status}: ${errText}`);
      } catch (err) {
        lastError = err as Error;
        if (i === retries - 1) throw lastError;
        await new Promise(r => setTimeout(r, Math.pow(2, i) * 1000));
      }
    }
    throw lastError || new Error('Max retries exceeded');
  }
}