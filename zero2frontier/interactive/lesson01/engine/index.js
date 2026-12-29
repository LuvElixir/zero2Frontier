// 统一入口：一次实验 = 一份配置 + 语料 + 环境。
// 纯模型模式走真实的语言模型管线；工具模式与完整 Agent 走 Agent 循环。

import { runLM } from './lmpipeline.js';
import { runAgent } from './agentloop.js';
import { verifyAnswer, isTask } from './verifier.js';

export { getModel } from './model.js';
export { RULES } from './policy.js';

export function runExperiment(cfg, deps) {
  if (cfg.mode === 'lm') {
    const out = runLM(cfg, deps);
    if (out.result.status === 'ok' && isTask(cfg.input, deps.env)) {
      const v = verifyAnswer(out.result.answer, deps.env);
      out.trace.push({
        i: out.trace.length,
        stage: 'verify',
        title: '验证',
        data: { ...v, verifierOn: true },
        sim: [],
        log: '',
      });
      out.trace.push({
        i: out.trace.length,
        stage: 'done',
        title: '任务结束',
        data: { status: 'ok', answer: out.result.answer },
        sim: [],
        log: '',
      });
      out.result.verified = v.pass;
      out.result.expected = v.expected;
      out.result.found = v.found;
    }
    return out;
  }
  return runAgent(cfg, deps);
}
