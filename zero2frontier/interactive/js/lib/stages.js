// 首页与第一课共用的阶段名与模式名，保证「继续学习」和实验台说的是同一套词。

export const STAGE_LABELS = {
  input: '用户输入',
  client: '客户端',
  request: '请求构建',
  context: '上下文组装',
  tokenize: 'Tokenization',
  model_input: '模型输入',
  transformer: 'Transformer',
  probs: '下一 token 概率',
  sample: 'Sampling',
  autoregress: '自回归生成',
  output: '输出结果',
  goal: '用户目标',
  harness: 'Harness',
  model_request: '模型请求',
  tool_select: '工具选择',
  tool_exec: '工具执行',
  env_feedback: '环境反馈',
  context_update: '上下文更新',
  answer: '模型答复',
  verify: '验证',
  done: '任务结束',
};

export const MODE_LABELS = {
  lm: '语言模型',
  tools: '模型 + 工具',
  agent: '完整 Agent',
};

export const stageLabel = (id) => STAGE_LABELS[id] || id;
export const modeLabel = (id) => MODE_LABELS[id] || id;
