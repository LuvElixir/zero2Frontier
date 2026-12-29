// Agent 循环：目标 → 请求 → 工具选择 → 工具执行 → 环境反馈 → 上下文更新 → 再请求 → 验证 → 结束。
//
// 真实的部分：工具执行、上下文增长、token 计数、验证器、终止条件、失败与重试。
// 模拟的部分：模型「决定调用哪个工具 / 给出什么答复」由 policy.js 里的透明规则代替（每一步都标注了）。

import { getModel } from './model.js';
import { encode } from './tokenizer.js';
import { renderMessages } from './render.js';
import { createEnv } from './env.js';
import { decide, initialState, resetForRecheck, RULES } from './policy.js';
import { verifyAnswer, isTask } from './verifier.js';

export function runAgent(cfg, deps) {
  const { corpus, env: envSpec } = deps;
  const { vocab } = getModel(corpus);
  const env = createEnv(envSpec, cfg.faults || {});
  const trace = [];
  const push = (stage, title, data, extra = {}) => {
    trace.push({ i: trace.length, stage, title, data, sim: extra.sim || [], log: extra.log || '' });
  };
  const countTokens = (msgs) => encode(`${renderMessages(msgs)}助手：`, vocab).length;

  const systemText = cfg.system && cfg.system !== 'none' ? corpus.systems[cfg.system] : null;
  const messages = [];
  if (systemText) messages.push({ role: 'system', content: systemText });
  messages.push({ role: 'user', content: cfg.input });

  const toolSchemas = Object.entries(envSpec.tools).map(([name, t]) => ({
    name,
    description: t.desc,
    parameters: t.args,
  }));
  const enabledTools = toolSchemas.filter((t) => cfg.tools && cfg.tools[t.name]);

  push('goal', '用户目标', {
    goal: cfg.input,
    success: envSpec.task.success,
    isTask: isTask(cfg.input, envSpec),
  });

  push('harness', 'Harness', {
    mode: cfg.mode,
    system: systemText,
    tools: enabledTools,
    disabledTools: toolSchemas.filter((t) => !(cfg.tools && cfg.tools[t.name])).map((t) => t.name),
    verifier: cfg.verifier,
    stopCondition: cfg.stopCondition,
    maxSteps: cfg.maxSteps,
    hardCap: cfg.hardCap,
    faults: cfg.faults || {},
    rules: RULES,
  });

  const state = initialState();
  const budget = cfg.stopCondition ? Math.min(cfg.maxSteps, cfg.hardCap) : cfg.hardCap;
  let steps = 0;
  let toolCalls = 0;
  let parseErrors = 0;
  let tokensTotal = 0;
  let firstTokens = null;
  let status = 'budget';
  let reason = null;
  let answerText = '';
  let verified = null;
  let expected = null;
  let found = null;

  for (;;) {
    if (steps >= budget) {
      status = cfg.stopCondition ? 'budget' : 'runaway';
      reason = cfg.stopCondition
        ? `步数预算用尽（${budget} 步），任务未完成。`
        : `没有终止条件：模型没有理由停下来。已运行到本课硬上限 ${cfg.hardCap} 步。`;
      break;
    }

    steps += 1;
    const tokens = countTokens(messages);
    if (firstTokens === null) firstTokens = tokens;
    tokensTotal += tokens;
    push(
      'model_request',
      `模型请求 · 第 ${steps} 次`,
      { step: steps, messages: JSON.parse(JSON.stringify(messages)), tools: enabledTools, tokens },
      { sim: ['模型决策由透明规则模拟'] },
    );

    const d = decide(state, cfg, envSpec);

    if (d.kind === 'fail') {
      status = 'failed';
      reason = d.reason;
      push('answer', '模型答复', { rule: d.rule, text: `无法完成：${d.reason}` }, { sim: ['答复由透明规则模拟'] });
      break;
    }

    if (d.kind === 'answer') {
      state.answered = true;
      answerText = d.text;
      messages.push({ role: 'assistant', content: d.text });
      push('answer', '模型答复', { rule: d.rule, text: d.text }, { sim: ['答复由透明规则模拟'] });

      if (isTask(cfg.input, envSpec)) {
        if (!cfg.verifier) {
          // 验证器关闭：这一步没有发生，没有任何环节知道正确答案。
          push('verify', '验证', { verifierOn: false, skipped: true });
        } else {
          const v = verifyAnswer(d.text, envSpec);
          expected = v.expected;
          found = v.found;
          verified = v.pass;
          push('verify', '验证', { ...v, verifierOn: true });

          if (!v.pass && cfg.mode === 'agent') {
            state.verifyFails += 1;
            if (state.verifyFails >= 2) {
              status = 'failed';
              reason = '验证两次不通过，重读后数据没有变化，交回人类。';
              answerText = '';
              break;
            }
            resetForRecheck(state);
            continue;
          }
        }
      }

      // 是否结束由 Harness 的终止条件决定，而不是「模型觉得自己说完了」。
      if (cfg.mode === 'tools' || cfg.stopCondition) {
        status = 'done';
        break;
      }
      continue;
    }

    // d.kind === 'tool'
    const callId = `call_${toolCalls + parseErrors + 1}`;
    let argsRaw = JSON.stringify(d.args);
    let args = d.args;
    let parseError = false;
    let parseErrorMessage = null;
    if (cfg.faults && cfg.faults.badJsonOnce && !state.badJsonUsed) {
      state.badJsonUsed = true;
      argsRaw = argsRaw.replace(/"([^"]+)":/, '$1:');
      try {
        args = JSON.parse(argsRaw);
      } catch {
        args = null;
        parseError = true;
        parseErrorMessage = '工具参数不是合法 JSON';
      }
    }
    push(
      'tool_select',
      '工具选择',
      { rule: d.rule, name: d.name, argsRaw, args, parseError, parseErrorMessage, callId },
      { sim: ['工具选择由透明规则模拟'] },
    );

    if (parseError) {
      parseErrors += 1;
      messages.push({ role: 'assistant', content: `调用 ${d.name}(${argsRaw})` });
      const obs = { role: 'tool', name: d.name, content: `错误：${parseErrorMessage}。原始参数：${argsRaw}` };
      messages.push(obs);
      push('env_feedback', '环境反馈', { observation: obs });
      push('context_update', '上下文更新', {
        added: obs,
        messagesCount: messages.length,
        tokens: countTokens(messages),
      });
      continue;
    }

    const r = env.call(d.name, args);
    toolCalls += 1;
    state.toolCallsMade += 1;
    if (d.name === 'list_files' && r.ok) {
      state.listed = true;
      state.files = r.result;
    } else if (d.name === 'read_file') {
      if (r.ok) state.contents[args.path] = r.result;
      else state.readFails[args.path] = (state.readFails[args.path] || 0) + 1;
    } else if (d.name === 'calc' && r.ok) {
      state.sum = r.result;
      state.sumExpr = args.expr;
    }

    const callMsg = { role: 'assistant', content: `调用 ${d.name}(${argsRaw})` };
    const obs = { role: 'tool', name: d.name, content: r.ok ? String(r.result) : `错误：${r.error}` };
    messages.push(callMsg, obs);
    push('tool_exec', '工具执行', {
      name: d.name,
      args,
      ok: r.ok,
      result: r.ok ? r.result : null,
      error: r.ok ? null : r.error,
      envFiles: env.snapshot().files,
    });
    push('env_feedback', '环境反馈', { observation: obs });
    push('context_update', '上下文更新', {
      added: obs,
      messagesCount: messages.length,
      tokens: countTokens(messages),
    });
  }

  const delivered = status === 'done' ? answerText : '';
  push('done', '任务结束', {
    status,
    answer: delivered,
    reason,
    steps,
    toolCalls,
    parseErrors,
    tokensTotal,
    verified,
    expected,
    found,
  });

  return {
    trace,
    result: {
      mode: cfg.mode,
      status,
      answer: delivered,
      verified,
      expected,
      found,
      stopReason: null,
      steps,
      toolCalls,
      parseErrors,
      promptTokens: firstTokens ?? 0,
      generatedTokens: 0,
      tokensTotal,
      reason,
    },
  };
}
