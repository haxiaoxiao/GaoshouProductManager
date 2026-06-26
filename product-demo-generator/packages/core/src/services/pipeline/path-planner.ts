/**
 * Path Planner - 交互路径规划器
 * 支持三种模式: auto / script / semi-auto
 */

import { LLMService } from '../llm/service.js';
import { IOperator } from '../operator/index.js';

export interface PathStep {
  id: string;
  action: 'navigate' | 'click' | 'type' | 'scroll' | 'hover' | 'keypress' | 'wait' | 'screenshot';
  target?: { selector?: string; coordinates?: [number, number]; label?: string };
  params?: Record<string, unknown>;
  description: string;
  isHighlight?: boolean;
}

export interface InteractionPath {
  name: string;
  description: string;
  steps: PathStep[];
  metadata?: Record<string, unknown>;
}

export class PathPlanner {
  private llm: LLMService;

  constructor(llm: LLMService) {
    this.llm = llm;
  }

  /**
   * 全自动模式：AI 探索产品生成路径
   */
  async autoExplore(operator: IOperator, url: string, depth = 3): Promise<InteractionPath> {
    const steps: PathStep[] = [];

    // Step 1: Navigate
    steps.push({ id: '1', action: 'navigate', description: `打开 ${url}`, params: { url } });

    // Step 2: AI analyzes page and generates exploration steps
    const screenshot = await operator.screenshot();
    const response = await this.llm.vision(
      `你是一个产品体验专家。请分析这个页面截图，列出用户会操作的主要交互步骤（最多${depth}个核心功能流程）。
每个步骤格式：{ action, target: { selector 或 coordinates }, description }
返回 JSON 数组。`,
      [screenshot],
      undefined,
      'vision'
    );

    try {
      const aiSteps = JSON.parse(response.content);
      for (let i = 0; i < aiSteps.length; i++) {
        steps.push({
          id: String(i + 2),
          action: aiSteps[i].action || 'click',
          target: aiSteps[i].target,
          description: aiSteps[i].description || `步骤 ${i + 2}`,
          isHighlight: aiSteps[i].isHighlight,
        });
      }
    } catch {
      // AI 返回非 JSON 时，使用原始文本作为描述
      steps.push({ id: '2', action: 'screenshot', description: response.content });
    }

    return { name: 'auto-generated', description: `Auto-explored path for ${url}`, steps };
  }

  /**
   * 脚本模式：从 YAML/JSON 加载路径
   */
  async loadFromScript(scriptPath: string): Promise<InteractionPath> {
    const { readFileSync } = await import('node:fs');
    const content = readFileSync(scriptPath, 'utf-8');

    if (scriptPath.endsWith('.json')) {
      return JSON.parse(content) as InteractionPath;
    }

    // YAML support (简单解析)
    // TODO: 使用 yaml 库解析复杂结构
    return JSON.parse(content) as InteractionPath;
  }

  /**
   * 半自动模式：AI 生成草稿，保存供用户编辑
   */
  async generateDraft(operator: IOperator, url: string, outputPath: string): Promise<InteractionPath> {
    const path = await this.autoExplore(operator, url);

    const { writeFileSync } = await import('node:fs');
    writeFileSync(outputPath, JSON.stringify(path, null, 2), 'utf-8');

    return path;
  }
}