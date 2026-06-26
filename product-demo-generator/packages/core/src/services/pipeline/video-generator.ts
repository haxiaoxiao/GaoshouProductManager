/**
 * Video Generator - 虚拟鼠标动画 + 凸显效果 + FFmpeg合成
 */

import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PathStep } from './path-planner.js';
import { LLMService } from '../llm/service.js';
import { VideoConfig, SubtitleConfig } from '../../config/schema.js';

export interface VideoFrame {
  screenshotPath: string;
  mousePosition?: [number, number];
  highlight?: { type: 'glow' | 'zoom' | 'arrow' | 'pulse'; target: [number, number] };
  subtitle?: string;
  durationMs: number;
}

export interface SubtitleEntry {
  index: number;
  startTime: string;  // HH:MM:SS,mmm
  endTime: string;
  text: string;
}

export class VideoGenerator {
  private llm: LLMService;
  private videoConfig: VideoConfig;
  private subtitleConfig: SubtitleConfig;

  constructor(llm: LLMService, videoConfig: VideoConfig, subtitleConfig: SubtitleConfig) {
    this.llm = llm;
    this.videoConfig = videoConfig;
    this.subtitleConfig = subtitleConfig;
  }

  /**
   * 生成 Demo 视频
   */
  async generate(
    steps: Array<{ step: PathStep; screenshot: Buffer }>,
    outputDir: string
  ): Promise<string> {
    const framesDir = join(outputDir, 'frames');
    mkdirSync(framesDir, { recursive: true });

    // 1. 保存帧图片
    const frames: VideoFrame[] = [];
    for (let i = 0; i < steps.length; i++) {
      const framePath = join(framesDir, `frame_${String(i).padStart(4, '0')}.png`);
      writeFileSync(framePath, steps[i].screenshot);

      frames.push({
        screenshotPath: framePath,
        mousePosition: steps[i].step.target?.coordinates,
        highlight: steps[i].step.isHighlight ? {
          type: this.videoConfig.highlight_style,
          target: steps[i].step.target?.coordinates || [960, 540],
        } : undefined,
        subtitle: steps[i].step.description,
        durationMs: 3000, // 每步 3 秒
      });
    }

    // 2. 生成贝塞尔曲线鼠标轨迹 (帧间插值)
    // TODO: 实现鼠标动画帧生成

    // 3. 生成 SRT 字幕文件
    const subtitlePath = join(outputDir, 'subtitles.srt');
    if (this.subtitleConfig.enabled) {
      const srt = this.generateSRT(frames);
      writeFileSync(subtitlePath, srt, 'utf-8');
    }

    // 4. FFmpeg 合成
    const outputPath = join(outputDir, 'demo.mp4');
    await this.ffmpegCompose(framesDir, subtitlePath, outputPath);

    return outputPath;
  }

  /**
   * 生成贝塞尔曲线鼠标轨迹点
   */
  generateMouseTrajectory(
    from: [number, number],
    to: [number, number],
    frameCount: number
  ): Array<[number, number]> {
    const points: Array<[number, number]> = [];
    // 控制点: 加入随机偏移使运动自然
    const cx = (from[0] + to[0]) / 2 + (Math.random() - 0.5) * 100;
    const cy = (from[1] + to[1]) / 2 + (Math.random() - 0.5) * 100;

    for (let i = 0; i <= frameCount; i++) {
      const t = i / frameCount;
      const x = (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * cx + t ** 2 * to[0];
      const y = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * cy + t ** 2 * to[1];
      points.push([Math.round(x), Math.round(y)]);
    }
    return points;
  }

  private generateSRT(frames: VideoFrame[]): string {
    let srt = '';
    let timeOffset = 0;

    for (let i = 0; i < frames.length; i++) {
      if (!frames[i].subtitle) continue;
      const start = this.formatSRTTime(timeOffset);
      const end = this.formatSRTTime(timeOffset + frames[i].durationMs);
      srt += `${i + 1}\n${start} --> ${end}\n${frames[i].subtitle}\n\n`;
      timeOffset += frames[i].durationMs;
    }

    return srt;
  }

  private formatSRTTime(ms: number): string {
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const msRem = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(msRem).padStart(3, '0')}`;
  }

  private async ffmpegCompose(framesDir: string, subtitlePath: string, outputPath: string): Promise<void> {
    const { exec } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execAsync = promisify(exec);

    const [w, h] = this.videoConfig.resolution.split('x').map(Number);
    const fps = this.videoConfig.fps;

    // FFmpeg command: frames → video with subtitles
    const cmd = `ffmpeg -y -framerate ${fps} -i "${framesDir}/frame_%04d.png" ` +
      `-vf "scale=${w}:${h},subtitles=${subtitlePath}" ` +
      `-c:v ${this.videoConfig.codec} -pix_fmt yuv420p "${outputPath}"`;

    try {
      await execAsync(cmd);
    } catch (err) {
      // Fallback: without subtitles
      const fallbackCmd = `ffmpeg -y -framerate ${fps} -i "${framesDir}/frame_%04d.png" ` +
        `-vf "scale=${w}:${h}" -c:v ${this.videoConfig.codec} -pix_fmt yuv420p "${outputPath}"`;
      await execAsync(fallbackCmd);
    }
  }
}