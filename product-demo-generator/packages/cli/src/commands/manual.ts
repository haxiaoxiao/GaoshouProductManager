import { Command } from 'commander';

export function manualCommand(): Command {
  const cmd = new Command('manual')
    .description('仅生成产品使用手册（Markdown + 截图）')
    .option('-u, --url <url>', '产品页面 URL')
    .option('-a, --app <path>', '桌面应用路径')
    .option('-m, --mode <mode>', '操作模式: browser | computer | auto', 'auto')
    .option('-o, --output <dir>', '输出目录', './output')
    .option('--script <path>', '操作脚本路径')
    .option('--format <format>', '输出格式: markdown | html', 'markdown')
    .action(async (options) => {
      const {
        loadAndValidateConfig,
        LLMService,
        BrowserOperator,
        ComputerOperator,
        PathPlanner,
        ManualGenerator,
      } = await import('@pdg/core');
      const ora = (await import('ora')).default;
      const { mkdirSync } = await import('node:fs');
      const { resolve } = await import('node:path');

      const spinner = ora('加载配置...').start();
      try {
        const { config, validation } = await loadAndValidateConfig({
          overrides: { 'app.output_dir': options.output, 'app.mode': options.mode }
        });
        if (!validation.valid) {
          spinner.fail('配置校验失败: ' + validation.errors.map(e => e.message).join('; '));
          process.exit(1);
        }
        spinner.succeed('配置加载完成');

        // 初始化 LLM
        const llm = new LLMService();
        llm.initFromConfig(config);

        // 初始化 Operator
        const mode = options.mode === 'auto' ? (options.url ? 'browser' : 'computer') : options.mode;
        spinner.start(`初始化 ${mode} 操作引擎...`);
        const operator = mode === 'browser' ? new BrowserOperator() : new ComputerOperator();
        await operator.init();
        spinner.succeed(`${mode} 操作引擎就绪`);

     // 输出目录
        const outputDir = resolve(options.output);
        mkdirSync(outputDir, { recursive: true });

        // 路径规划
        spinner.start('规划交互路径...');
        const planner = new PathPlanner(llm);
        const path = options.script
          ? await planner.loadFromScript(options.script)
          : await planner.autoExplore(operator, options.url);
        spinner.succeed(`路径规划完成: ${path.steps.length} 个步骤`);

        // 执行交互并收集截图
        const stepsWithScreenshots: Array<{ step: typeof path.steps[0]; screenshot: Buffer }> = [];
        for (let i = 0; i < path.steps.length; i++) {
          const step = path.steps[i];
          spinner.start(`执行步骤 ${i + 1}/${path.steps.length}: ${step.description}`);

          switch (step.action) {
            case 'navigate': await operator.navigate(step.params?.url as string || options.url); break;
            case 'click': await operator.click(step.target || {}); break;
            case 'type': await operator.type(step.params?.text as string || '', step.target); break;
            case 'scroll': await operator.scroll(step.params?.direction as 'up' | 'down' || 'down'); break;
            case 'hover': await operator.hover(step.target || {}); break;
            case 'keypress': await operator.keypress(step.params?.key as string || ''); break;
            case 'wait': await operator.wait(step.params?.ms as number || 1000); break;
            default: break;
          }

          const screenshot = await operator.screenshot();
          stepsWithScreenshots.push({ step, screenshot });
        }
        spinner.succeed('交互执行完成');

        // 生成手册
        spinner.start('生成使用手册...');
        const manualGen = new ManualGenerator(llm);
        const manualPath = await manualGen.generate(stepsWithScreenshots, outputDir, options.url || options.app);
        spinner.succeed(`手册已生成: ${manualPath}`);

        await operator.close();
        console.log(`\n✅ 手册生成完成: ${manualPath}`);
      } catch (err) {
        spinner.fail(`错误: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  return cmd;
}