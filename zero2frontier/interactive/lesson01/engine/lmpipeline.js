// 纯语言模型管线：一句输入 → 一段输出。
// 每一步都是真实计算：分词、上下文窗口、上下文计数、概率、温度、top-k/top-p、采样、自回归。

import { getModel } from './model.js';
import { encode, EOS_ID, UNK_ID } from './tokenizer.js';
import { renderDialogue, segmentsOf } from './render.js';
import { sampleToken, makeRng } from './sampler.js';

export function runLM(cfg, deps) {
  const { corpus } = deps;
  const { vocab, model } = getModel(corpus);
  const trace = [];
  const push = (stage, title, data, extra = {}) => {
    trace.push({ i: trace.length, stage, title, data, sim: extra.sim || [], log: extra.log || '' });
  };

  const systemText = cfg.system && cfg.system !== 'none' ? corpus.systems[cfg.system] : null;
  const history = cfg.history ? corpus.history : [];
  const dialogue = { system: systemText, history, user: cfg.input };
  const prompt = renderDialogue(dialogue);
  const promptIds = encode(prompt, vocab);

  push('input', '用户输入', { text: cfg.input, chars: [...cfg.input].length });

  push('client', '客户端', { message: { role: 'user', content: cfg.input } });

  const body = {
    model: 'teaching-context-model',
    messages: [
      ...(systemText ? [{ role: 'system', content: systemText }] : []),
      ...history.flatMap((t) => [
        { role: 'user', content: t.user },
        { role: 'assistant', content: t.assistant },
      ]),
      { role: 'user', content: cfg.input },
    ],
    temperature: cfg.temperature,
    top_p: cfg.topP,
    top_k: cfg.topK,
    max_tokens: cfg.maxTokens,
    stop: cfg.stop ? [cfg.stop] : null,
    seed: cfg.seed,
    stream: false,
  };

  if (cfg.faultNetworkOnce) {
    push('request', '请求构建', { body, attempt: 1, ok: false, error: '网络错误：连接被重置（注入的故障）' });
    push('request', '请求重试', { body, attempt: 2, ok: true, error: null });
  } else {
    push('request', '请求构建', { body, attempt: 1, ok: true, error: null });
  }

  push('context', '上下文组装', {
    prompt,
    segments: segmentsOf(dialogue),
    systemOn: Boolean(systemText),
    historyOn: history.length > 0,
    window: cfg.window,
  });

  const tokens = [...prompt].map((ch) => {
    const id = vocab.idOf.has(ch) ? vocab.idOf.get(ch) : UNK_ID;
    return { id, token: ch, unknown: id === UNK_ID };
  });
  push('tokenize', 'Tokenization', {
    tokens,
    count: tokens.length,
    unknownCount: tokens.filter((t) => t.unknown).length,
  });

  if (promptIds.length > cfg.contextLimit) {
    const error = `上下文超限：${promptIds.length} 个 token，超过服务端上限 ${cfg.contextLimit}`;
    push('request', '服务端响应', {
      ok: false,
      attempt: 1,
      status: 400,
      error,
      promptTokens: promptIds.length,
      contextLimit: cfg.contextLimit,
    });
    push('output', '输出', { text: '', stopReason: 'rejected', generatedTokens: 0, promptTokens: promptIds.length });
    return {
      trace,
      result: {
        mode: 'lm',
        status: 'rejected',
        answer: '',
        verified: null,
        expected: null,
        found: null,
        stopReason: 'rejected',
        steps: 0,
        toolCalls: 0,
        parseErrors: 0,
        promptTokens: promptIds.length,
        generatedTokens: 0,
        tokensTotal: promptIds.length,
        reason: error,
      },
    };
  }

  const visibleFrom = Math.max(0, promptIds.length - cfg.window);
  push('model_input', '模型输入', {
    ids: promptIds,
    promptTokens: promptIds.length,
    window: cfg.window,
    visibleFrom,
    visibleCount: promptIds.length - visibleFrom,
    droppedCount: visibleFrom,
  });

  const rng = makeRng(cfg.seed);
  const ids = [...promptIds];
  let text = '';
  let stopReason = null;
  let generated = 0;

  for (let iter = 0; iter < cfg.maxTokens; iter += 1) {
    const dist = model.next(ids, cfg.window);
    const u = rng();
    const s = sampleToken(dist.probs, {
      temperature: cfg.temperature,
      topK: cfg.topK,
      topP: cfg.topP,
      sampling: cfg.sampling,
      u,
    });
    const matchedText = dist.contextIds.map((id) => vocab.tokens[id]).join('');
    const record = {
      step: iter + 1,
      matched: dist.matched,
      matchedText,
      hits: dist.hits,
      level: dist.level,
      candidates: s.raw,
      tempered: s.tempered,
      kept: s.afterTopP,
      u: s.u,
      greedy: s.greedy,
      interval: s.interval,
      chosen: { id: s.chosen.id, token: s.chosen.token, p: s.chosen.p },
      tail: ids.slice(-Math.min(ids.length, 24)).map((id) => vocab.tokens[id]).join(''),
      textSoFar: text,
    };

    if (iter === 0) {
      push('transformer', 'Transformer（本课未打开）', {
        matched: dist.matched,
        matchedText,
        hits: dist.hits,
        level: dist.level,
        contextIds: dist.contextIds,
      });
      push('probs', '下一 token 概率', {
        matched: dist.matched,
        matchedText,
        hits: dist.hits,
        candidates: s.raw,
        tempered: s.tempered,
        total: dist.total,
        temperature: cfg.temperature,
      });
      push('sample', 'Sampling', {
        kept: s.afterTopP,
        u: s.u,
        interval: s.interval,
        greedy: s.greedy,
        chosen: record.chosen,
        topK: cfg.topK,
        topP: cfg.topP,
        sampling: cfg.sampling,
      });
    }

    push('autoregress', `自回归生成 · 第 ${iter + 1} 步`, record);

    ids.push(s.chosen.id);
    if (s.chosen.id === EOS_ID) {
      stopReason = 'eos';
      break;
    }
    text += s.chosen.token;
    generated += 1;
    if (cfg.stop && text.endsWith(cfg.stop)) {
      stopReason = 'stop';
      text = text.slice(0, -cfg.stop.length);
      break;
    }
    if (iter === cfg.maxTokens - 1) stopReason = 'max_tokens';
  }
  if (stopReason === null) stopReason = 'max_tokens';

  push('output', '输出', {
    text,
    stopReason,
    generatedTokens: generated,
    promptTokens: promptIds.length,
    seed: cfg.seed,
  });

  return {
    trace,
    result: {
      mode: 'lm',
      status: 'ok',
      answer: text,
      verified: null,
      expected: null,
      found: null,
      stopReason,
      steps: 1,
      toolCalls: 0,
      parseErrors: 0,
      promptTokens: promptIds.length,
      generatedTokens: generated,
      tokensTotal: promptIds.length + generated,
      reason: null,
    },
  };
}
