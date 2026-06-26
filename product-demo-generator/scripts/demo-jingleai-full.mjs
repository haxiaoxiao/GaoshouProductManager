import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType } from 'docx';

// 代理支持
process.env.GLOBAL_AGENT_HTTP_PROXY = 'http://127.0.0.1:7897';
const { bootstrap } = await import('global-agent');
bootstrap();

const { loadAndValidateConfig, LLMService, StatusBar } = await import('../packages/core/dist/index.js');
const { config } = await loadAndValidateConfig();
const llm = new LLMService();
llm.initFromConfig(config);

const outDir = './output/jingleai-demo';
mkdirSync(outDir, { recursive: true });

// === 工具函数 ===
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function notify(title, message) {
  try {
    execSync(`osascript -e 'display notification "${message}" with title "${title}" sound name "Glass"'`);
  } catch {}
}

// 截图：只截 JingleAI 窗口区域（通过 -R 裁剪）
let winBounds = null; // 会在 getWindowBounds() 后设置

function screenshot(name) {
  const tmp = '/tmp/pdg_' + Date.now() + '.png';
  if (winBounds) {
    // 只截窗口区域
    execSync(`screencapture -x -R${winBounds.x},${winBounds.y},${winBounds.w},${winBounds.h} ${tmp}`);
  } else {
    execSync('screencapture -x ' + tmp);
  }
  const buf = readFileSync(tmp);
  execSync('rm ' + tmp);
  if (name) writeFileSync(`${outDir}/${name}`, buf);
  return buf;
}

// 用 LLM Vision 分析当前屏幕截图
async function analyzeScreen(buf, question) {
  try {
    const resp = await llm.vision(question, [buf], { maxTokens: 300 });
    return resp.content;
  } catch (e) {
    return `[Vision分析失败: ${e.message}]`;
  }
}

// 截两张图比较是否变化（文件大小+内容采样）
function screenshotsAreDifferent(buf1, buf2) {
  // 大小差异超过0.5%视为变化
  const sizeDiff = Math.abs(buf1.length - buf2.length);
  if (sizeDiff > Math.max(buf1.length, buf2.length) * 0.005) return true;
  // 从中间开始密集采样500点（跳过PNG header）
  const startOffset = Math.min(1000, Math.floor(buf1.length * 0.1));
  const sampleRange = Math.min(buf1.length, buf2.length) - startOffset;
  const step = Math.max(1, Math.floor(sampleRange / 500));
  let diff = 0;
  for (let i = startOffset; i < startOffset + sampleRange; i += step) {
    if (buf1[i] !== buf2[i]) diff++;
  }
  return diff > 20; // 500个采样点中超过20个不同
}

// 等待界面变化（截图对比），超时返回false
async function waitForChange(beforeBuf, timeoutMs = 15000, intervalMs = 1500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await delay(intervalMs);
    const current = screenshot(null);
    if (screenshotsAreDifferent(beforeBuf, current)) {
      return current;
    }
  }
  return null; // 超时未变化
}

function getWindowBounds() {
  try {
    const script = `tell application "System Events" to tell process "JingleAI" to return (position of window 1) & (size of window 1)`;
    const result = execSync(`osascript -e '${script}'`).toString().trim();
    const parts = result.split(', ').map(Number);
    return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
  } catch {
    return null;
  }
}

function click(x, y) { execSync(`cliclick c:${x},${y}`); }
function typeText(text) {
  execSync(`osascript -e 'set the clipboard to "${text}"'`);
  execSync(`osascript -e 'tell application "System Events" to keystroke "v" using command down'`);
}
function pressEnter() {
  execSync(`osascript -e 'tell application "System Events" to key code 36'`);
}

// === 开始 ===
notify('PDG 录制开始', '正在录制 JingleAI 联网搜索演示...');

const bar = new StatusBar('JingleAI 联网搜索演示');
bar.init([
  { name: '初始化检查' }, { name: '选择模式' }, { name: '聚焦输入' },
  { name: '输入任务' }, { name: '发送执行' }, { name: '等待结果' },
  { name: 'LLM文案' }, { name: '生成DOCX' },
]);

const steps = [];

// ====== Step 0: 初始化检查 ======
bar.begin(0, '激活窗口 + 新对话重置...');

// 激活窗口
execSync('osascript -e \'tell application "JingleAI" to activate\'');
await delay(2000);

// 获取窗口位置
const win = getWindowBounds();
if (!win) {
  notify('PDG 错误', 'JingleAI 窗口未找到');
  console.error('❌ 无法获取 JingleAI 窗口位置，请确保应用已打开');
  process.exit(1);
}
winBounds = win;
console.log(`  窗口: x=${win.x} y=${win.y} w=${win.w} h=${win.h}`);

// 点击左上角「新对话」按钮，重置窗口到初始状态
console.log('  点击「新对话」重置窗口...');
click(win.x + Math.round(win.w * 0.08), win.y + Math.round(win.h * 0.05));
await delay(2000);

// 初始截图 + Vision 检查界面状态
const initBuf = screenshot('step_01_homepage.png');
const initAnalysis = await analyzeScreen(initBuf, '这是一个桌面应用的截图。请简要描述你看到的界面内容（20字以内），以及是否有输入框和按钮。');
console.log(`  Vision检查: ${initAnalysis}`);
steps.push({ name: 'step_01_homepage.png', buf: initBuf, title: '打开工作台首页', desc: `启动 JingleAI 应用，点击「新对话」重置到初始界面。AI分析: ${initAnalysis.slice(0, 50)}` });
bar.done('已重置+确认');

// ====== Step 1: 选择联网搜索 ======
bar.begin(1, '点击「联网搜索」...');
// Vision分析：联网搜索按钮在 21.6%, 39.0% (第一排功能按钮最左侧)
click(win.x + Math.round(win.w * 0.216), win.y + Math.round(win.h * 0.39));
await delay(2500);
const s2Buf = screenshot('step_02_search_mode.png');
// Vision验证是否进入了联网搜索模式
const modeCheck = await analyzeScreen(s2Buf, '这个截图中是否显示了"联网搜索"相关的界面或输入框？简要描述（20字以内）。');
console.log(`  模式验证: ${modeCheck}`);
steps.push({ name: 'step_02_search_mode.png', buf: s2Buf, title: '选择「联网搜索」模式', desc: `点击联网搜索按钮。${modeCheck.slice(0, 30)}` });
bar.done();

// ====== Step 2: 聚焦输入框 ======
bar.begin(2, '点击输入框...');
// 输入框在底部区域约 50%, 92%
click(win.x + Math.round(win.w * 0.5), win.y + Math.round(win.h * 0.92));
await delay(1000);
click(win.x + Math.round(win.w * 0.5), win.y + Math.round(win.h * 0.92));
await delay(1500);
const s3Buf = screenshot('step_03_input_focus.png');
steps.push({ name: 'step_03_input_focus.png', buf: s3Buf, title: '聚焦任务输入框', desc: '点击主输入区域，准备输入任务' });
bar.done();

// ====== Step 3: 输入文本 ======
bar.begin(3, '粘贴搜索任务...');
const beforeType = screenshot(null);
const taskText = '搜索2024年AI Agent行业最新发展动态，列出TOP5热门事件';
typeText(taskText);
await delay(1500);
const afterType = await waitForChange(beforeType, 5000, 1000) || screenshot(null);
writeFileSync(`${outDir}/step_04_text_input.png`, afterType);

// Vision 确认文本已输入
const typeCheck = await analyzeScreen(afterType, '截图中的输入框里是否有中文文字？回答"有"或"没有"加简要说明。');
console.log(`  输入验证: ${typeCheck}`);
steps.push({ name: 'step_04_text_input.png', buf: afterType, title: '输入搜索任务', desc: `输入: "${taskText}"` });
bar.done(typeCheck.includes('有') ? '文本已确认' : '需人工确认');

// ====== Step 4: 发送任务 ======
bar.begin(4, '回车发送...');
const beforeSend = screenshot(null);
pressEnter();
await delay(3000);
const afterSend = await waitForChange(beforeSend, 10000, 2000) || screenshot(null);
writeFileSync(`${outDir}/step_05_executing.png`, afterSend);
steps.push({ name: 'step_05_executing.png', buf: afterSend, title: 'AI 执行联网搜索', desc: '系统开始联网搜索，实时展示搜索进度' });
bar.done('任务已发送');

// ====== Step 5: 等待搜索结果 ======
bar.begin(5, '等待AI搜索完成...');
// 多轮等待，直到界面稳定（连续两次截图相同 = 加载完成）
let lastBuf = afterSend;
let stableCount = 0;
for (let i = 0; i < 10; i++) {
  await delay(3000);
  const current = screenshot(null);
  if (!screenshotsAreDifferent(lastBuf, current)) {
    stableCount++;
    if (stableCount >= 2) break; // 连续2次无变化 = 稳定
  } else {
    stableCount = 0;
  }
  lastBuf = current;
  bar.update(`等待搜索完成... (${(i + 1) * 3}s)`);
}
const resultBuf = screenshot('step_06_result.png');
const resultAnalysis = await analyzeScreen(resultBuf, '截图中是否显示了AI的回答/搜索结果？简要描述内容（30字以内）。');
console.log(`  结果验证: ${resultAnalysis}`);
steps.push({ name: 'step_06_result.png', buf: resultBuf, title: '查看搜索结果', desc: `AI结果: ${resultAnalysis.slice(0, 60)}` });
bar.done();

// ====== Step 6: LLM 生成文案 ======
bar.begin(6, '调用 LLM 生成手册文案...');
let overview = '';
try {
  const resp = await llm.chat([{
    role: 'user',
    content: `为JingleAI的"联网搜索"功能写一段产品介绍（3句话）和3条使用注意事项。简洁专业。`
  }]);
  overview = resp.content;
  bar.done('AI文案已生成');
} catch (e) {
  overview = 'JingleAI 联网搜索功能允许用户通过自然语言描述即可实时获取互联网最新信息。系统自动执行搜索、信息提取和结构化整理，生成易于阅读的摘要报告。';
  bar.done('使用预设文案');
}

// ====== Step 7: 生成 DOCX ======
bar.begin(7, '生成 Word 格式手册...');

const docChildren = [];
docChildren.push(new Paragraph({ text: 'JingleAI 产品演示手册', heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }));
docChildren.push(new Paragraph({ text: '联网搜索功能', heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER }));
docChildren.push(new Paragraph({ text: '' }));
docChildren.push(new Paragraph({ text: '一、功能概述', heading: HeadingLevel.HEADING_1 }));
docChildren.push(new Paragraph({ text: overview, spacing: { after: 200 } }));
docChildren.push(new Paragraph({ text: '' }));
docChildren.push(new Paragraph({ text: '二、注意事项', heading: HeadingLevel.HEADING_1 }));
docChildren.push(new Paragraph({ text: '• 需要网络连接，请确保设备已联网' }));
docChildren.push(new Paragraph({ text: '• 搜索结果的时效性取决于互联网数据更新情况' }));
docChildren.push(new Paragraph({ text: '• 建议使用具体、明确的任务描述以获得更精准的结果' }));
docChildren.push(new Paragraph({ text: '' }));
docChildren.push(new Paragraph({ text: '三、操作步骤', heading: HeadingLevel.HEADING_1 }));
docChildren.push(new Paragraph({ text: '' }));

for (let i = 0; i < steps.length; i++) {
  const s = steps[i];
  docChildren.push(new Paragraph({ text: `步骤 ${i + 1}: ${s.title}`, heading: HeadingLevel.HEADING_2 }));
  docChildren.push(new Paragraph({ text: s.desc, spacing: { after: 100 } }));
  docChildren.push(new Paragraph({
    children: [new ImageRun({ data: s.buf, transformation: { width: 560, height: Math.round(560 * (win.h / win.w)) }, type: 'png' })],
    spacing: { after: 300 }
  }));
}

docChildren.push(new Paragraph({ text: '' }));
docChildren.push(new Paragraph({ text: `生成时间: ${new Date().toLocaleString('zh-CN')} | PDG`, alignment: AlignmentType.CENTER }));

const doc = new Document({ sections: [{ children: docChildren }] });
const buffer = await Packer.toBuffer(doc);
writeFileSync(`${outDir}/manual.docx`, buffer);
bar.done(`${(buffer.length / 1024).toFixed(0)} KB`);

// === 完成 ===
bar.finish();
console.log(`\n  📄 手册: ${outDir}/manual.docx`);
console.log(`  📸 截图: ${steps.length} 张`);

// 系统弹窗通知完成
notify('PDG 录制完成 ✅', `手册已生成 (${(buffer.length / 1024 / 1024).toFixed(1)}MB)，共${steps.length}步截图`);

// 打开生成的文件
execSync(`open "${outDir}/manual.docx"`);