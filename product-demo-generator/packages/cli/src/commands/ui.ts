import { Command } from 'commander';

export function uiCommand(): Command {
  const cmd = new Command('ui')
    .description('启动 Web UI 界面')
    .option('-p, --port <port>', '服务端口', '3210')
    .option('--no-open', '不自动打开浏览器')
    .action(async (options) => {
      const ora = (await import('ora')).default;
      const spinner = ora('启动 Web UI...').start();
      try {
        spinner.succeed(`Web UI 功能开发中 (计划端口: ${options.port})`);
      } catch (err) {
        spinner.fail(`错误: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  return cmd;
}