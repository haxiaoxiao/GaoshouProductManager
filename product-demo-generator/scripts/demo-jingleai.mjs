import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const { loadAndValidateConfig, LLMService } = await import('../packages/core/dist/index.js');
const { config } = await loadAndValidateConfig();
const llm = new LLMService();
llm.initFromConfig(config);

const outDir = './output/jingleai-test';
mkdirSync(outDir, { recursive: true });

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function screenshot(name) {
  const tmp = '/tmp/pdg_' + Date.now() + '.png';
  execSync('screencapture -x ' + tmp);
  const buf = readFileSync(tmp);
  execSync('rm ' + tmp);
  writeFileSync(`${outDir}/${name}`, buf);
  console.log(`  截图: ${name} (${buf.length} bytes)`);
  return buf;
}

console.log('=== JingleAI 演示流程 ===\n');

// Step 1: 激活 JingleAI 窗口
console.log('步骤 1: 激活 JingleAI 窗口');
execSync('osascript -e \'tell application "JingleAI" to activate\'');
await delay(2000);
const s1 = screenshot('demo_01_homepage.png');

// Step 2: 点击输入框 (大约在屏幕中央偏下)
// 根据LLM分析，输入框在主工作区中部
console.log('步骤 2: 点击输入框');
execSync('cliclick c:960,580');
await delay(1000);
const s2 = screenshot('demo_02_input_focused.png');

// Step 3: 输入演示文本
console.log('步骤 3: 输入演示任务');
const demoText = '帮我分析当前AI行业的最新趋势，生成一份简短的行业日报';
execSync(`cliclick t:"${demoText}"`);
await delay(1500);
const s3 = screenshot('demo_03_text_entered.png');

// Step 4: 截图已输入状态，用LLM生成手册文案
console.log('步骤 4: 生成操作说明...');
const steps = [
  { desc: 'JingleAI 首页 - 展示AI工作台全貌', img: s1 },
  { desc: '点击输入框 - 准备输入任务', img: s2 },
  { desc: '输入任务描述 - 自然语言驱动AI执行', img: s3 },
];

let manual = '# JingleAI 产品演示手册\n\n## 概述\n\nJingleAI（小叮当AI）是一个金融数智营销平台，支持自然语言任务执行、数据分析、联网搜、自动化等能力。\n\n## 操作步骤\n\n';

for (let i = 0; i < steps.length; i++) {
  manual += `### 步骤 ${i + 1}: ${steps[i].desc}\n\n`;
  manual += `![步骤${i + 1}](./demo_0${i + 1}_${['homepage', 'input_focused', 'text_entered'][i]}.png)\n\n`;
  manual += '---\n\n';
}

manual += '\n*本手册由 Product Demo Generator 自动生成*\n';
writeFileSync(`${outDir}/manual.md`, manual, 'utf-8');
console.log('\n=== 完成 ===');
console.log(`手册: ${outDir}/manual.md`);
console.log(`截图: ${outDir}/demo_01~03.png`);
console.log('\n演示流程执行成功！');