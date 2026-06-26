import { Command } from 'commander';
import { writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function initCommand(): Command {
  const cmd = new Command('init')
    .description('初始化配置文件 config.toml')
    .option('-f, --force', '覆盖已存在的配置文件')
    .action(async (options) => {
      const ora = (await import('ora')).default;
      const spinner = ora('生成配置文件...').start();

      const targetPath = resolve(process.cwd(), 'config.toml');

      if (existsSync(targetPath) && !options.force) {
        spinner.fail('config.toml 已存在，使用 --force 覆盖');
        process.exit(1);
      }

      try {
        const { DEFAULT_CONFIG } = await import('@pdg/core');
        // 生成带注释的 TOML 模板
        const template = generateTomlTemplate();
        writeFileSync(targetPath, template, 'utf-8');
        spinner.succeed(`配置文件已生成: ${targetPath}`);
      } catch (err) {
        spinner.fail(`错误: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  return cmd;
}

function generateTomlTemplate(): string {
  return `# Product Demo Generator 配置文件
# 生成时间: ${new Date().toISOString()}

[app]
mode = "browser"           # browser | computer | auto
interaction_mode = "semi-auto"  # auto | script | semi-auto
output_dir = "./output"
language = "zh-CN"

# LLM 模型配置 - 至少配置一个 provider
[llm]
provider = "openai"

[llm.default]
api_key = ""               # 你的 API Key
base_url = "https://api.openai.com/v1"
model_name = "gpt-4o"

# 可选：为不同任务使用不同模型
# [llm.vision]
# api_key = ""
# base_url = "https://api.openai.com/v1"
# model_name = "gpt-4o"

# [llm.copywriting]
# api_key = ""
# base_url = "https://api.deepseek.com/v1"
# model_name = "deepseek-chat"

[video]
resolution = "1920x1080"
fps = 30
codec = "libx264"
mouse_speed = 1.0
highlight_style = "glow"   # glow | zoom | arrow | pulse

[subtitle]
enabled = true
font = "Microsoft YaHei"
font_size = 28
color = "#FFFFFF"
position = "bottom"        # top | center | bottom
stroke_color = "#000000"
stroke_width = 2

# TTS 配置 (Phase 2，暂时可忽略)
[tts]
enabled = false
provider = "edge"          # edge | openai | azure
voice_name = "zh-CN-XiaoxiaoNeural"
speed = 1.0

[server]
port = 3210
host = "127.0.0.1"
`;
}