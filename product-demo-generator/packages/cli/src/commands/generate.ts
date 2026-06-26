import { Command } from 'commander';

export function generateCommand(): Command {
  const cmd = new Command('generate')
    .alias('gen')
    .description('生成完整产品演示材料（手册 + 视频）')
    .option('-u, --url <url>', '产品页面 URL（Browser Use 模式）')
    .option('-a, --app <path>', '桌面应用路径（Computer Use模式）')
    .option('-m, --mode <mode>', '操作模式: browser | computer | auto', 'auto')
    .option('-d, --docs <path...>', '产品文档路径（可多个）')
    .option('-s, --source <path>', '源码目录路径')
    .option('-o, --output <dir>', '输出目录', './output')
    .option('--interaction <mode>', '交互模式: auto | script | semi-auto', 'semi-auto')
    .option('--script <path>', '操作脚本路径（script 模式时使用）')
    .action(async (options) => {
      const {
        loadAndValidateConfig,
        Pipeline,
        LLMService,
        BrowserOperator,
        ComputerOperator,
        PathPlanner,
        ManualGenerator,
        VideoGenerator,
      } = await import('@pdg/core');
      const ora = (await import('ora')).default;
      const { mkdirSync } = await import('node:fs');
      const { resolve } = await import('node:path');

      const spinner = ora('加载配置...').start();
      try {
        // 1. 加载配置
        const { config, validation } = await loadAndValidateConfig({
          overrides: { 'app.output_dir': options.output, 'app.mode': options.mode }
        });
        if (!validation.valid) {
          spinner.fail('配置校验失败: ' + validation.errors.map(e => e.message).join('; '));
          process.exit(1);
        }
        spinner.succeed('配置加载完成');

        // 2. 初始化 LLM
        spinner.start('初始化 LLM 服务...');
        const llm = new LLMService();
        llm.initFromConfig(config);
        spinner.succeed('LLM 服务就绪');

        // 3. 确定操作模式
        const mode = options.mode === 'auto'
          ? (options.url ? 'browser' : 'computer')
          : options.mode;

        // 4. 初始化 Operator
        spinner.start(`初始化 ${mode} 操作引擎...`);
        const operator = mode === 'browser'
          ? new BrowserOperator()
          : new ComputerOperator();
        await operator.init();
        spinner.succeed(`${mode} 操作引擎就绪`);

        // 5. 创建输出目录
        const outputDir = resolve(options.output);
        mkdirSync(outputDir, { recursive: true });

        // 6. 路径规划
        spinner.start('规划交互路径...');
        const planner = new PathPlanner(llm);
        let path;
   if (options.interaction === 'script' && options.script) {
          path = await planner.loadFromScript(options.script);
        } else if (options.url) {
          path = await planner.autoExplore(operator, options.url);
        } else {
          spinner.fail('请指定 --url 或 --script 参数');
          await operator.close();
          process.exit(1);
        }
        spinner.succeed(`路径规划完成: ${path.steps.length} 个步骤`);

        // 7. 执行交互并收集截图
        const stepsWithScreenshots: Array<{ step: typeof path.steps[0]; screenshot: Buffer }> = [];
        for (let i = 0; i < path.steps.length; i++) {
          const step = path.steps[i];
          spinner.start(`执行步骤 ${i + 1}/${path.steps.length}: ${step.description}`);

          switch (step.action) {
            case 'navigate':
              await operator.navigate(step.params?.url as string || options.url);
              break;
            case 'click':
              await operator.click(step.target || {});
              break;
            case 'type':
              await operator.type(step.params?.text as string || '', step.target);
              break;
            case 'scroll':
              await operator.scroll(step.params?.direction as 'up' | 'down' || 'down');
              break;
            case 'hover':
              await operator.hover(step.target || {});
              break;
            case 'keypress':
              await operator.keypress(step.params?.key as string || '');
              break;
            case 'wait':
              await operator.wait(step.params?.ms as number || 1000);
              break;
            default:
              break;
          }

          const screenshot = await operator.screenshot();
          stepsWithScreenshots.push({ step, screenshot });
          spinner.succeed(`步骤 ${i + 1} 完成`);
        }

        // 8. 生成手册
        spinner.start('生成使用手册...');
        const manualGen = new ManualGenerator(llm);
        const manualPath = await manualGen.generate(stepsWithScreenshots, outputDir, options.url || options.app);
        spinner.succeed(`手册已生成: ${manualPath}`);

        // 9. 生成视频
        spinner.start('生成演示视频...');
        const videoGen = new VideoGenerator(llm, config.video, config.subtitle);
        const videoPath = await videoGen.generate(stepsWithScreenshots, outputDir);
        spinner.succeed(`视频已生成: ${videoPath}`);

        // 10. 清理
        await operator.close();
        console.log('\n✅ 演示材料生成完成！');
        console.log(`  📖 手册: ${manualPath}`);
        console.log(`  🎬 视频: ${videoPath}`);
      } catch (err) {
        spinner.fail(`错误: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  return cmd;
}