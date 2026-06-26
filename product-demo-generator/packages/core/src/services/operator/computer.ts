/**
 * Computer Use Operator - System-level screenshot + mouse/keyboard simulation
 * Uses multimodal LLM to identify UI elements from screenshots
 */

import { IOperator, OperatorResult, ClickTarget } from './index.js';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

export class ComputerOperator implements IOperator {
  readonly mode = 'computer' as const;

  async init(): Promise<void> {
    // Verify screencapture and cliclick/xdotool availability
    const platform = process.platform;
    if (platform === 'darwin') {
      // macOS: screencapture is built-in
    } else if (platform === 'linux') {
      // Linux: requires scrot or gnome-screenshot
    } else {
      throw new Error(`Computer Use mode not supported on: ${platform}`);
    }
  }

  async navigate(url: string): Promise<OperatorResult> {
    try {
      // Open URL in default browser
      const cmd = process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
      await execAsync(cmd);
      await this.delay(2000);
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async click(target: ClickTarget): Promise<OperatorResult> {
    if (!target.coordinates) {
      return { success: false, error: 'Computer Use mode requires coordinates' };
    }
    try {
      const [x, y] = target.coordinates;
      if (process.platform === 'darwin') {
        await execAsync(`cliclick c:${x},${y}`);
      } else {
        await execAsync(`xdotool mousemove ${x} ${y} click 1`);
      }
      await this.delay(500);
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async type(text: string): Promise<OperatorResult> {
    try {
      if (process.platform === 'darwin') {
        await execAsync(`cliclick t:"${text.replace(/"/g, '\\"')}"`);
      } else {
        await execAsync(`xdotool type "${text.replace(/"/g, '\\"')}"`);
      }
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async scroll(direction: 'up' | 'down', amount = 3): Promise<OperatorResult> {
    const dir = direction === 'down' ? 'down' : 'up';
    if (process.platform === 'darwin') {
      const clicks = direction === 'down' ? `-${amount}` : `+${amount}`;
      await execAsync(`cliclick "scroll:0,${clicks}"`).catch(() => {});
    }
    await this.delay(300);
    const screenshot = await this.screenshot();
    return { success: true, screenshot };
  }

  async hover(target: ClickTarget): Promise<OperatorResult> {
    if (!target.coordinates) return { success: false, error: 'Coordinates required' };
    const [x, y] = target.coordinates;
    if (process.platform === 'darwin') {
      await execAsync(`cliclickm:${x},${y}`);
    } else {
      await execAsync(`xdotool mousemove ${x} ${y}`);
    }
    const screenshot = await this.screenshot();
    return { success: true, screenshot };
  }

  async keypress(key: string): Promise<OperatorResult> {
    if (process.platform === 'darwin') {
      await execAsync(`cliclick kp:"${key}"`);
    } else {
      await execAsync(`xdotool key "${key}"`);
    }
    const screenshot = await this.screenshot();
    return { success: true, screenshot };
  }

  async wait(ms: number): Promise<OperatorResult> {
    await this.delay(ms);
    return { success: true };
  }

  async screenshot(): Promise<Buffer> {
    const tmpFile = `/tmp/pdg_screenshot_${Date.now()}.png`;
    if (process.platform === 'darwin') {
      await execAsync(`screencapture -x ${tmpFile}`);
    } else {
      await execAsync(`scrot ${tmpFile}`);
    }
    const { readFileSync, unlinkSync } = await import('node:fs');
    const buffer = readFileSync(tmpFile);
    unlinkSync(tmpFile);
    return buffer;
  }

  async close(): Promise<void> {
    // No persistent resources to clean up
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}