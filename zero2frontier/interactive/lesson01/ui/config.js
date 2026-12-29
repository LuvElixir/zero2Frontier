// 第一课实验的默认配置与模式说明。
// 这些值直接就是引擎 runExperiment(cfg, deps) 的输入，没有任何隐藏参数。

export const DEFAULTS = {
  mode: 'lm',
  input: '', // 启动时用环境里的任务问题填充
  system: 'A',
  history: false,
  window: 40,
  temperature: 1,
  topK: 0,
  topP: 1,
  sampling: true,
  seed: 1,
  maxTokens: 32,
  stop: '\n用户：',
  contextLimit: 4096,
  faultNetworkOnce: false,
  tools: { list_files: true, read_file: true, calc: true },
  verifier: true,
  stopCondition: true,
  maxSteps: 12,
  hardCap: 12,
  faults: { readFailOnce: false, corruptData: false, badJsonOnce: false },
};

export const MODES = [
  {
    id: 'lm',
    label: '语言模型',
    note: '只有模型：读提示、算概率、抽 token。没有工具，没有循环。',
  },
  {
    id: 'tools',
    label: '模型 + 工具',
    note: '模型加一次工具调用：它能看见仓库里有哪些箱子，但来不及读内容。',
  },
  {
    id: 'agent',
    label: '完整 Agent',
    note: 'Harness 驱动循环，模型可以反复调用工具，直到验证通过或预算用尽。',
  },
];

export const EXAMPLES = [
  { text: '仓库里一共有多少件物品？', hint: '本课任务' },
  { text: '今天天气怎么样？', hint: '' },
  { text: '咖啡在哪里？', hint: '' },
  { text: '你记得我刚才说了什么吗？', hint: '试试打开历史' },
  { text: '量子计算机怎么造？', hint: '语料里没有' },
];

export const LESSON_TITLE = '当你向 AI 发送一句话，究竟发生了什么？';
export const UNIT_ID = 'lesson-01';
