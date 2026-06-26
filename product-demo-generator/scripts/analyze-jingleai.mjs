import { readFileSync, writeFileSync } from 'node:fs';

const { loadAndValidateConfig, LLMService } = await import('../packages/core/dist/index.js');

const screenshot = readFileSync('./output/jingleai-test/step_02_jingleai.png');
console.log('截图大小:', screenshot.length, 'bytes');

const { config } = await loadAndValidateConfig();
const llm = new LLMService();
llm.initFromConfig(config);

console.log('正在分析 JingleAI 界面...');
const prompt = `请仔细分析这张截图中的 JingleAI 应用界面：
1. 描述界面整体布局（顶部、左侧、中间、右侧等区域）
2. 列出所有可见的按钮、输入框、菜单项等可交互元素
3. 描述当前界面的功能状态（是在首页、聊天页、设置页等）
4. 建议一个完整的演示操作流程（5-8步），用于展示产品核心功能
请用中文详细回答。`;

try {
  const resp = await llm.vision(prompt, [screenshot], undefined, 'vision');
  console.log('\n=== JingleAI 界面分析 ===\n');
  console.log(resp.content);
  writeFileSync('./output/jingleai-test/jingleai_analysis.txt', resp.content, 'utf-8');
  console.log('\n结果已保存');
} catch (e) {
  console.error('错误:', e.message);
}