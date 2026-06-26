/**
 * Core Data Models
 */

export interface Task {
  id: string;
  status: 'pending' | 'exploring' | 'path_ready' | 'generating' | 'completed' | 'failed';
  mode: 'browser' | 'computer' | 'auto';
  input: TaskInput;
  path?: InteractionPath;
  output?: TaskOutput;
  progress: number;
  createdAt: Date;
  error?: string;
}

export interface TaskInput {
  url?: string;
  app?: string;
  docs?: string[];
  source?: string;
  outputDir: string;
}

export interface InteractionPath {
  steps: PathStep[];
  metadata: { productName: string; summary: string };
}

export interface PathStep {
  id: string;
  action: 'click' | 'input' | 'scroll' | 'wait' | 'hover' | 'drag' | 'keypress' | 'navigate';
  target: StepTarget;
  params?: Record<string, unknown>;
  description: string;
  isHighlight: boolean;
}

export interface StepTarget {
  selector?: string;
  coordinates?: { x: number; y: number };
  screenshot?: string;
  label?: string;
}

export interface TaskOutput {
  manual?: { markdown: string; html?: string; screenshots: string[] };
  video?: { path: string; duration: number; resolution: string };
}