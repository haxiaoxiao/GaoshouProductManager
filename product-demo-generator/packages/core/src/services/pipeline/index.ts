/**
 * Pipeline Engine - Task orchestration
 */

export type PipelineStage =
  | 'init'
  | 'understanding'
  | 'path-planning'
  | 'interaction'
  | 'manual-generation'
  | 'video-generation'
  | 'complete'
  | 'error';

export type OutputType = 'manual' | 'video' | 'both';

export interface PipelineProgress {
  stage: PipelineStage;
  percent: number;
  message: string;
  timestamp: number;
}

export type PipelineEventHandler = (progress: PipelineProgress) => void;

export interface PipelineTask {
  id: string;
  url?: string;
  appPath?: string;
  mode: 'browser' | 'computer' | 'auto';
  interactionMode: 'auto' | 'script' | 'semi-auto';
  outputDir: string;
  /** 期望产出物：手册 / 视频 / 两者。默认 'both' */
  outputs?: OutputType;
  scriptPath?: string;
  docs?: string[];
  /** 源码目录（可选） */
  source?: string;
  /** 是否复用已有截图（用于补充生成场景） */
  reuseScreenshots?: boolean;
}

export class Pipeline {
  private handlers: PipelineEventHandler[] = [];
  private currentStage: PipelineStage = 'init';

  onProgress(handler: PipelineEventHandler): void {
    this.handlers.push(handler);
  }

  protected emit(stage: PipelineStage, percent: number, message: string): void {
    this.currentStage = stage;
    const progress: PipelineProgress = { stage, percent, message, timestamp: Date.now() };
    for (const handler of this.handlers) {
      handler(progress);
    }
  }

  async execute(task: PipelineTask): Promise<{ manualPath?: string; videoPath?: string; screenshots?: string[] }> {
    const outputs: OutputType = task.outputs || 'both';
    const wantManual = outputs === 'manual' || outputs === 'both';
    const wantVideo = outputs === 'video' || outputs === 'both';

    // 根据产出物动态分配进度权重
    const weights = this.calcWeights(wantManual, wantVideo, task.reuseScreenshots ?? false);
    let acc = 0;

    try {
      // Stage 1: Init
      acc += weights.init;
      this.emit('init', acc, '初始化任务...');

      // Stage 2: Understanding
      acc += weights.understanding;
      this.emit('understanding', acc, '分析产品...');

      // Stage 3: Path Planning
      acc += weights.pathPlanning;
      this.emit('path-planning', acc, '规划交互路径...');

      // Stage 4: Interaction（复用图时跳过录制）
      if (!task.reuseScreenshots) {
        acc += weights.interaction;
        this.emit('interaction', acc, '执行交互操作...');
      }

      const result: { manualPath?: string; videoPath?: string; screenshots?: string[] } = {
        screenshots: [],
      };

      // Stage 5: Manual Generation
      if (wantManual) {
        acc += weights.manual;
        this.emit('manual-generation', acc, '生成使用手册...');
        result.manualPath = `${task.outputDir}/manual.docx`;
      }

      // Stage 6: Video Generation
      if (wantVideo) {
        acc += weights.video;
        this.emit('video-generation', acc, '生成演示视频...');
        result.videoPath = `${task.outputDir}/demo.mp4`;
      }

      // Stage 7: Complete
      this.emit('complete', 100, '任务完成');
      return result;
    } catch (err) {
      this.emit('error', -1, (err as Error).message);
      throw err;
    }
  }

  /** 根据 outputs 动态计算各阶段进度权重，最后总和=100 */
  private calcWeights(wantManual: boolean, wantVideo: boolean, reuseShots: boolean): {
    init: number; understanding: number; pathPlanning: number;
    interaction: number; manual: number; video: number;
  } {
    // 基础阶段总占比（前 4 步）
    const baseTotal = reuseShots ? 25 : 55;
    const base = {
      init: 5,
      understanding: reuseShots ? 5 : 10,
      pathPlanning: reuseShots ? 15 : 15,
      interaction: reuseShots ? 0 : 25,
    };
    // 产出物阶段占比
    const remaining = 100 - baseTotal;
    const manual = wantManual && wantVideo ? remaining * 0.4 : (wantManual ? remaining : 0);
    const video = wantManual && wantVideo ? remaining * 0.6 : (wantVideo ? remaining : 0);
    return { ...base, manual, video };
  }

  getStage(): PipelineStage {
    return this.currentStage;
  }
}

export { PathPlanner } from './path-planner.js';
export { ManualGenerator } from './manual-generator.js';
export { VideoGenerator } from './video-generator.js';