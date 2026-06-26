import { execSync } from 'node:child_process';
import { readFileSync, unlinkSync, mkdirSync, writeFileSync } from 'node:fs';

const { loadAndValidateConfig, LLMService } = await import('../packages/core/dist/index.js');

// 1. 截屏
const tmp = '/tmp/pdg_jingle_' + Date.now() + '.png';
execSync('screencapture -x ' + tmp);
const screenshot = readFileSync(tmp);
unlinkSync(tmp);
mkdirSync('./output/jingleai-test', { recursive: true });
writeFileSync('./output/jingleai-test/step_01_desktop.png', screenshot);
console.log('1. 桌面截图完成:', screenshot.length, 'bytes');

// 2. 用 LLM Vision 分析当前屏幕
const { config } = await loadAndValidateConfig();
const llm = new LLMService();
llm.initFromConfig(config);

console.log('2. 正在用 LLM Vision 分析 JingleAI 界面...');
const prompt = '请分析这张桌面截图，找到 JingleAI 应用窗口，描述它的界面布局、主要功能区域和可交互元素（按钮、输入框、菜单等）。列出你建议的演示操作步骤。用中文回答。';

try {
  const resp = await llm.vision(prompt, [screenshot], undefined, 'vision');
  console.log('3. LLM 分析结果:');
  console.log('---');
  console.log(resp.content);
  console.log('---');
  writeFileSync('./output/jingleai-test/analysis.txt', resp.content, 'utf-8');
  console.log('\n分析结果已保存到 ./output/jingleai-test/analysis.txt');
} catch (e) {
  console.error('LLM 调用失败:', e.message);
}