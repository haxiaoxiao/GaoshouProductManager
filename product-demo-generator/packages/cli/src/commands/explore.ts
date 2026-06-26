import { Command } from 'commander';

export function exploreCommand(): Command {
  const cmd = new Command('explore')
    .description('探索产品并生成交互路径草稿')
    .option('-u, --url <url>', '产品页面 URL')
    .option('-a, --app <path>', '桌面应用路径')
    .option('-m, --mode <mode>', '操作模式: browser | computer | auto', 'auto')
    .option('-o, --output <path>', '路径文件输出位置', './path.json')
    .option('--depth <n>', '探索深度', '3')
    .action(async (options) => {
      const {
        loadAndValidateConfig,
        LLMService,
        BrowserOperator,
        ComputerOperator,
        PathPlanner,
      } = await import('@pdg/core');
      const ora = (await import('ora')).default;
      const { resolve } = await import('node:path');

      const spinner = ora('加载配置...').start();
      try {
        const { config } = await loadAndValidateConfig({});
        spinner.succeed('配置加载完成');

        const llm = new LLMService();
        llm.initFromConfig(config);

        const mode = options.mode === 'auto' ? (options.url ? 'browser' : 'computer') : options.mode;
        spinner.start(`初始化 ${mode} 操作引擎...`);
        const operator = mode === 'browser' ? new BrowserOperator() : new ComputerOperator();
        await operator.init();
        spinner.succeed(`${mode} 操作引擎就绪`);

        spinner.start('AI 探索产品交互路径...');
        const planner = new PathPlanner(llm);
        const outputPath = resolve(options.output);
        const path = await planner.generateDraft(operator, options.url, outputPath);
        spinner.succeed(`路径草稿已生成: ${outputPath} (${path.steps.length} 步)`);

        await operator.close();
        console.log(`\n✅ 路径文件已保存: ${outputPath}`);
        console.log('  你可以编辑此文件后使用 --script 参数加载');
      } catch (err) {
        spinner.fail(`错误: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  return cmd;
}