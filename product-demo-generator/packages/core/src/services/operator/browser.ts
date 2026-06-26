/**
 * Browser Use Operator - Playwright-based
 */

import { chromium, Browser, Page, BrowserContext } from 'playwright';
import { IOperator, OperatorResult, ClickTarget } from './index.js';

export interface BrowserOperatorOptions {
  headless?: boolean;
  viewport?: { width: number; height: number };
  userAgent?: string;
}

export class BrowserOperator implements IOperator {
  readonly mode = 'browser' as const;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private options: BrowserOperatorOptions;

  constructor(options: BrowserOperatorOptions = {}) {
    this.options = {
      headless: true,
      viewport: { width: 1920, height: 1080 },
      ...options,
    };
  }

  async init(): Promise<void> {
    this.browser = await chromium.launch({ headless: this.options.headless });
    this.context = await this.browser.newContext({
      viewport: this.options.viewport,
      userAgent: this.options.userAgent,
    });
    this.page = await this.context.newPage();
  }

  async navigate(url: string): Promise<OperatorResult> {
    try {
      await this.getPage().goto(url, { waitUntil: 'networkidle' });
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async click(target: ClickTarget): Promise<OperatorResult> {
    try {
      const page = this.getPage();
      if (target.selector) {
        await page.click(target.selector);
      } else if (target.coordinates) {
        await page.mouse.click(target.coordinates[0], target.coordinates[1]);
      } else {
        return { success: false, error: 'No selector or coordinates provided' };
      }
      await page.waitForTimeout(500);
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async type(text: string, target?: ClickTarget): Promise<OperatorResult> {
    try {
      const page = this.getPage();
      if (target?.selector) {
        await page.fill(target.selector, text);
      } else {
        await page.keyboard.type(text);
      }
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async scroll(direction: 'up' | 'down', amount = 300): Promise<OperatorResult> {
    const delta = direction === 'down' ? amount : -amount;
    await this.getPage().mouse.wheel(0, delta);
    await this.getPage().waitForTimeout(300);
    const screenshot = await this.screenshot();
    return { success: true, screenshot };
  }

  async hover(target: ClickTarget): Promise<OperatorResult> {
    try {
      const page = this.getPage();
      if (target.selector) {
        await page.hover(target.selector);
      } else if (target.coordinates) {
        await page.mouse.move(target.coordinates[0], target.coordinates[1]);
      }
      const screenshot = await this.screenshot();
      return { success: true, screenshot };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  async keypress(key: string): Promise<OperatorResult> {
    await this.getPage().keyboard.press(key);
    const screenshot = await this.screenshot();
    return { success: true, screenshot };
  }

  async wait(ms: number): Promise<OperatorResult> {
    await this.getPage().waitForTimeout(ms);
    return { success: true };
  }

  async screenshot(): Promise<Buffer> {
    return Buffer.from(await this.getPage().screenshot({ type: 'png' }));
  }

  async close(): Promise<void> {
    await this.context?.close();
    await this.browser?.close();
    this.page = null;
    this.context = null;
    this.browser = null;
  }

  private getPage(): Page {
    if (!this.page) throw new Error('Browser not initialized. Call init() first.');
    return this.page;
  }
}