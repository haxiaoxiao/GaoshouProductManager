#!/usr/bin/env node
/**
 * @pdg/cli - Product Demo Generator CLI
 */

import { Command } from 'commander';
import { generateCommand } from './commands/generate.js';
import { manualCommand } from './commands/manual.js';
import { videoCommand } from './commands/video.js';
import { exploreCommand } from './commands/explore.js';
import { initCommand } from './commands/init.js';
import { uiCommand } from './commands/ui.js';

const program = new Command();

program
  .name('pdg')
  .description('Product Demo Generator - 产品演示材料自动生成工具')
  .version('0.1.0')
  .option('-c, --config <path>', '指定配置文件路径')
  .option('--verbose', '详细输出模式');

// 注册子命令
program.addCommand(generateCommand());
program.addCommand(manualCommand());
program.addCommand(videoCommand());
program.addCommand(exploreCommand());
program.addCommand(initCommand());
program.addCommand(uiCommand());

// 默认行为：无子命令时显示帮助
program.action(() => {
  program.outputHelp();
});

program.parse();