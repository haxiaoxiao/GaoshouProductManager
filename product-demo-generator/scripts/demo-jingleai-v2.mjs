import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const outDir = './output/jingleai-test';
mkdirSync(outDir, { recursive: true });

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function screenshot(name) {
  const tmp = '/tmp/pdg_' + Date.now() + '.png';
  execSync('screencapture -x ' + tmp);
  const buf = readFileSync(tmp);
  execSync('rm ' + tmp);
  writeFileSync(`${outDir}/${name}`, buf);
  console.log(`  截图: ${name} (${(buf.length / 1024).toFixed(0)} KB)`);
  return buf;
}

// 用 AppleScript 输入中文（通过剪贴板粘贴）
function typeText(text) {
  execSync(`osascript -e 'set the clipboard to "${text}"' -e 'tell application "System Events" to keystroke "v" using command down'`);
}

// 用 AppleScript 点击坐标
function clickAt(x, y) {
  execSync(`osascript -e 'tell application "System Events" to click at {${x}, ${y}}'`);
}

console.log('=== JingleAI 产品演示 (Computer Use) ===\n');

// Step 1: 激活 JingleAI
console.log('步骤 1: 激活 JingleAI 窗口');
execSync('osascript -e \'tell application "JingleAI" to activate\'');
await delay(2000);
const s1 = screenshot('demo_01_homepage.png');

// Step 2: 点击输入框（用 AppleScript 点击）
console.log('步骤 2: 点击输入框');
// 使用 AppleScript click 可能也需要权限，先用 cliclick 试
try {
  execSync('cliclick c:960,580');
} catch (e) {
  console.log('  (cliclick 权限受限，尝试 AppleScript)');
  execSync('osascript -e \'tell application "System Events" to tell process "JingleAI" to click at {960, 580}\'');
}
await delay(1000);
const s2 = screenshot('demo_02_input_clicked.png');

// Step 3: 通过剪贴板粘贴中文
console.log('步骤 3: 输入演示任务（剪贴板粘贴）');
const demoText = '帮我分析当前AI行业的最新趋势，生成一份简短的行业日报';
execSync(`osascript -e 'set the clipboard to "${demoText}"'`);
await delay(300);
execSync(`osascript -e 'tell application "System Events" to keystroke "v" using command down'`);
await delay(2000);
const s3 = screenshot('demo_03_text_entered.png');

// Step 4: 生成手册
console.log('步骤 4: 生成演示手册...');
const stepsInfo = [
  { name: 'demo_01_homepage.png', desc: 'JingleAI 首页 - 金融数智营销AI工作台' },
  { name: 'demo_02_input_clicked.png', desc: '点击任务输入框 - 准备输入自然语言任务' },
  { name: 'demo_03_text_entered.png', desc: '输入任务 - AI将自动分析行业趋势并生成日报' },
];

let md = '# JingleAI (小叮当AI) 产品演示手册\n\n';
md += '## 产品简介\n\nJingleAI 是一个金融数智营销平台，支持自然语言任务执行、数据分析、联网搜索、知识问答、创意写作、自动化等核心能力。\n\n';
md += '## 操作演示\n\n';

for (let i = 0; i < stepsInfo.length; i++) {
  md += `### 步骤 ${i + 1}: ${stepsInfo[i].desc}\n\n`;
  md += `![步骤${i + 1}](./${stepsInfo[i].name})\n\n---\n\n`;
}

md += '\n---\n*本手册由 Product Demo Generator (PDG) 自动生成*\n';
writeFileSync(`${outDir}/manual.md`, md, 'utf-8');

console.log('\n✅ 演示完成！');
console.log(`  📖 手册: ${outDir}/manual.md`);
console.log(`  📸 截图: ${outDir}/demo_01~03.png`);