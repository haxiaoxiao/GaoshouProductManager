/**
 * Manual Generator - 生成带截图标注的 Markdown 使用手册
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LLMService } from '../llm/service.js';
import { PathStep } from './path-planner.js';

export interface ManualStep {
  stepNumber: number;
  description: string;
  screenshotPath: string;
  annotatedScreenshotPath?: string;
}

export interface ManualContent {
  title: string;
  overview: string;
  steps: ManualStep[];
  notes: string[];
}

export class ManualGenerator {
  private llm: LLMService;

  constructor(llm: LLMService) {
    this.llm = llm;
  }

  /**
   * 从执行结果生成手册
   */
  async generate(
    steps: Array<{ step: PathStep; screenshot: Buffer }>,
    outputDir: string,
    productName?: string
  ): Promise<string> {
    const screenshotsDir = join(outputDir, 'screenshots');
    mkdirSync(screenshotsDir, { recursive: true });

    // 保存截图
    const savedSteps: ManualStep[] = [];
    for (let i = 0; i < steps.length; i++) {
      const filename = `step_${String(i + 1).padStart(2, '0')}.png`;
      const filepath = join(screenshotsDir, filename);
      writeFileSync(filepath, steps[i].screenshot);

      // TODO: 使用 Sharp 在截图上标注操作位置 (红圈/箭头)

      savedSteps.push({
        stepNumber: i + 1,
        description: steps[i].step.description,
        screenshotPath: `./screenshots/${filename}`,
      });
    }

    // 使用 LLM 生成概述
    const stepsDesc = savedSteps.map(s => `${s.stepNumber}. ${s.description}`).join('\n');
    const overviewResp = await this.llm.chat([{
      role: 'user',
      content: `以下是产品 "${productName || '应用'}" 的操作步骤：\n${stepsDesc}\n\n请生成一段简洁的产品功能概述（2-3句话），以及使用注意事项（列出3-5条）。格式：\n概述：...\n注意事项：\n- ...`,
    }], undefined, 'copywriting');

    // 生成 Markdown
    const markdown = this.renderMarkdown(productName || '产品', overviewResp.content, savedSteps);
    const outputPath = join(outputDir, 'manual.md');
    writeFileSync(outputPath, markdown, 'utf-8');

    return outputPath;
  }

  private renderMarkdown(title: string, overview: string, steps: ManualStep[]): string {
    let md = `# ${title} 使用手册\n\n`;
    md += `## 概述\n\n${overview}\n\n`;
    md += `## 操作步骤\n\n`;

    for (const step of steps) {
      md += `### 步骤 ${step.stepNumber}\n\n`;
      md += `${step.description}\n\n`;
      md += `![步骤${step.stepNumber}](${step.screenshotPath})\n\n`;

      if (step.annotatedScreenshotPath) {
        md += `![标注](${step.annotatedScreenshotPath})\n\n`;
      }
      md += `---\n\n`;
    }

    md += `\n---\n\n*本手册由 Product Demo Generator 自动生成*\n`;
    return md;
  }
}