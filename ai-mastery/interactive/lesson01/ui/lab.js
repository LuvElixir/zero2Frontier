// 浏览器里加载第一课引擎与数据。引擎是原生 ES modules，浏览器直接 import，不需要构建。

import { RULES, runExperiment } from '../engine/index.js';

export { RULES };

async function fetchJSON(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

export async function loadData() {
  const [corpus, env] = await Promise.all([
    fetchJSON(new URL('../data/corpus.json', import.meta.url)),
    fetchJSON(new URL('../data/env.json', import.meta.url)),
  ]);
  return { corpus, env };
}

const EMPTY_RESULT = {
  status: 'error',
  answer: '',
  verified: null,
  expected: null,
  found: null,
  stopReason: null,
  steps: 0,
  toolCalls: 0,
  parseErrors: 0,
  promptTokens: 0,
  generatedTokens: 0,
  tokensTotal: 0,
  reason: null,
};

/** 跑一次实验。引擎抛错时返回一个明确标记为 error 的结果，而不是让界面假装成功。 */
export function run(cfg, data) {
  try {
    return runExperiment(cfg, data);
  } catch (err) {
    return {
      trace: [],
      result: { ...EMPTY_RESULT, mode: cfg.mode, reason: `引擎出错：${err && err.message ? err.message : err}` },
    };
  }
}
