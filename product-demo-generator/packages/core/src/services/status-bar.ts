/**
 * StatusBar - 录制进度实时状态面板
 * 用户可以随时看到：当前步骤/总步骤、进度百分比、当前动作、已耗时、预估剩余
 */

export interface StatusStep {
  name: string;
  description?: string;
}

export interface StatusEvent {
  step: number;
  total: number;
  action: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'skipped';
  startedAt?: number;
  endedAt?: number;
  error?: string;
}

export class StatusBar {
  private steps: StatusStep[] = [];
  private currentStep = 0;
  private currentAction = '';
  private currentStatus: StatusEvent['status'] = 'pending';
  private startTime = 0;
  private stepStartTime = 0;
  private stepTimes: number[] = [];
  private lastRenderLines = 0;

  constructor(private title: string = '录制进度') {}

  /**
   * 初始化步骤列表
   */
  init(steps: StatusStep[]) {
    this.steps = steps;
    this.currentStep = 0;
    this.startTime = Date.now();
    this.stepTimes = [];
    this.render();
  }

  /**
   * 开始下一步
   */
  begin(stepIndex: number, action?: string) {
    // 记录上一步耗时
    if (this.stepStartTime > 0) {
      this.stepTimes.push(Date.now() - this.stepStartTime);
    }
    this.currentStep = stepIndex;
    this.currentAction = action || this.steps[stepIndex]?.name || `步骤 ${stepIndex + 1}`;
    this.currentStatus = 'running';
    this.stepStartTime = Date.now();
    this.render();
  }

  /**
   * 标记当前步骤完成
   */
  done(detail?: string) {
    this.stepTimes.push(Date.now() - this.stepStartTime);
    this.currentStatus = 'done';
    if (detail) this.currentAction += ` (${detail})`;
    this.render();
  }

  /**
   * 标记当前步骤失败
   */
  fail(error: string) {
    this.stepTimes.push(Date.now() - this.stepStartTime);
    this.currentStatus = 'error';
    this.currentAction += ` ✗ ${error}`;
    this.render();
  }

  /**
   * 更新当前动作描述（不改变步骤）
   */
  update(action: string) {
    this.currentAction = action;
    this.render();
  }

  private render() {
    // 清除上次渲染
    if (this.lastRenderLines > 0) {
      process.stdout.write(`\x1b[${this.lastRenderLines}A\x1b[0J`);
    }

    const total = this.steps.length;
    const current = this.currentStep + 1;
    const percent = total > 0 ? Math.round((this.currentStep / total) * 100 + (this.currentStatus === 'done' ? (100 / total) : 0)) : 0;
    const elapsed = ((Date.now() - this.startTime) / 1000).toFixed(1);

    // 预估剩余时间
    const avgStepTime = this.stepTimes.length > 0
      ? this.stepTimes.reduce((a, b) => a + b, 0) / this.stepTimes.length
      : 0;
    const remaining = avgStepTime > 0
      ? ((total - current) * avgStepTime / 1000).toFixed(0)
      : '--';

    // 进度条
    const barWidth = 30;
    const filled = Math.round((percent / 100) * barWidth);
    const bar = '█'.repeat(filled) + '░'.repeat(barWidth - filled);

    // 状态图标
    const statusIcon = this.currentStatus === 'running' ? '⏺' 
      : this.currentStatus === 'done' ? '✓' 
      : this.currentStatus === 'error' ? '✗' : '○';

    // 渲染
    const lines = [
      `┌─── ${this.title} ───────────────────────────────┐`,
      `│ 进度: [${bar}] ${String(percent).padStart(3)}%      │`,
      `│ 步骤: ${current}/${total}  耗时: ${elapsed}s  预估剩余: ${remaining}s │`,
      `│ ${statusIcon} ${this.currentAction.slice(0, 42).padEnd(42)} │`,
      `│ ${this.renderStepList()}│`,
      `└─────────────────────────────────────────────────┘`,
    ];

    const output = lines.join('\n') + '\n';
    process.stdout.write(output);
    this.lastRenderLines = lines.length;
  }

  private renderStepList(): string {
    // 显示步骤列表摘要（最多显示当前±1步）
    const items: string[] = [];
    for (let i = 0; i < this.steps.length; i++) {
      let icon: string;
      if (i < this.currentStep) icon = '✓';
      else if (i === this.currentStep && this.currentStatus === 'done') icon = '✓';
      else if (i === this.currentStep && this.currentStatus === 'running') icon = '▶';
      else if (i === this.currentStep && this.currentStatus === 'error') icon = '✗';
      else icon = '○';
      items.push(`${icon} ${(i + 1)}.${this.steps[i].name.slice(0, 6)}`);
    }
    return items.join(' ').slice(0, 46).padEnd(46);
  }

  /**
   * 完成所有步骤，打印最终摘要
   */
  finish() {
    if (this.stepStartTime > 0 && this.currentStatus === 'running') {
      this.stepTimes.push(Date.now() - this.stepStartTime);
    }
    this.currentStatus = 'done';
    this.currentStep = this.steps.length - 1;
    this.render();

    const totalTime = ((Date.now() - this.startTime) / 1000).toFixed(1);
    console.log(`\n  ✅ 录制完成！共 ${this.steps.length} 步，总耗时 ${totalTime}s`);
  }
}