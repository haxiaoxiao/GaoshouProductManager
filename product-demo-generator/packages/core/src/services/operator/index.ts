/**
 * Operation Engine - Unified operator interface
 */

export interface OperatorResult {
  success: boolean;
  screenshot?: Buffer;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface ClickTarget {
  selector?: string;
  coordinates?: [number, number];
  label?: string;
}

export interface IOperator {
  readonly mode: 'browser' | 'computer';
  init(): Promise<void>;
  navigate(url: string): Promise<OperatorResult>;
  click(target: ClickTarget): Promise<OperatorResult>;
  type(text: string, target?: ClickTarget): Promise<OperatorResult>;
  scroll(direction: 'up' | 'down', amount?: number): Promise<OperatorResult>;
  hover(target: ClickTarget): Promise<OperatorResult>;
  keypress(key: string): Promise<OperatorResult>;
  wait(ms: number): Promise<OperatorResult>;
  screenshot(): Promise<Buffer>;
  close(): Promise<void>;
}

export { BrowserOperator } from './browser.js';
export { ComputerOperator } from './computer.js';