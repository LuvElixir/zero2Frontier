// 第一课引擎的测试。
// 约定：先写测试、看到它失败，再写实现。
// 单元测试用这里手写的小语料（独立于真实语料与实现），集成测试用仓库里的真实语料与环境。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(ROOT, 'interactive/lesson01/engine');
const load = (name) => import(pathToFileURL(path.join(ENGINE, name)).href);
const readJSON = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

const MIN = {
  systems: { A: '只根据资料回答，一句话。' },
  history: [{ user: '你好', assistant: '你好。' }],
  entries: [
    { system: 'A', history: false, user: '天气', assistant: '晴。' },
    { system: 'A', history: false, user: '天气', assistant: '晴。' },
    { system: 'A', history: false, user: '天气', assistant: '雨。' },
    { system: null, history: false, user: '天气', assistant: '不知道。' },
  ],
};

const REAL_CORPUS = readJSON('interactive/lesson01/data/corpus.json');
const REAL_ENV = readJSON('interactive/lesson01/data/env.json');

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const entropy = (ps) => -sum(ps.filter((p) => p > 0).map((p) => p * Math.log2(p)));
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------- tokenizer ----------
test('分词：编码再解码，普通文本保持不变', async () => {
  const { buildVocab, encode, decode } = await load('tokenizer.js');
  const vocab = buildVocab([MIN.entries.map((e) => e.user + e.assistant).join('')]);
  const text = '天气晴';
  assert.equal(decode(encode(text, vocab), vocab), text);
});

test('分词：词表外的字符编码为 <unk>，且不出现在解码文本里', async () => {
  const { buildVocab, encode, decode, UNK, UNK_ID } = await load('tokenizer.js');
  const vocab = buildVocab(['天气晴。']);
  const ids = encode('天气？', vocab);
  assert.equal(ids.length, 3);
  assert.equal(ids[2], UNK_ID);
  assert.equal(vocab.tokens[UNK_ID], UNK);
  assert.equal(decode(ids, vocab), '天气');
});

test('分词：词表确定——特殊 token 在前，其余按码点排序', async () => {
  const { buildVocab, EOS, UNK, EOS_ID, UNK_ID } = await load('tokenizer.js');
  const a = buildVocab(['天气晴。']);
  const b = buildVocab(['。晴天气']);
  assert.equal(EOS_ID, 0);
  assert.equal(UNK_ID, 1);
  assert.deepEqual(a.tokens, b.tokens);
  assert.equal(a.tokens[0], EOS);
  assert.equal(a.tokens[1], UNK);
  const rest = a.tokens.slice(2);
  const sorted = [...rest].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  assert.deepEqual(rest, sorted);
});

test('分词：<eos> 与 <unk> 的 id 固定', async () => {
  const { EOS_ID, UNK_ID } = await load('tokenizer.js');
  assert.equal(EOS_ID, 0);
  assert.equal(UNK_ID, 1);
});

// ---------- render ----------
test('渲染：无系统提示词时只有用户块与助手标记', async () => {
  const { renderDialogue } = await load('render.js');
  assert.equal(renderDialogue({ system: null, history: [], user: '天气' }), '用户：天气\n助手：');
});

test('渲染：系统块在最前，历史块在系统块与当前用户块之间', async () => {
  const { renderDialogue } = await load('render.js');
  assert.equal(
    renderDialogue({ system: 'S', history: [], user: '天气' }),
    '系统：S\n用户：天气\n助手：',
  );
  assert.equal(
    renderDialogue({ system: 'S', history: MIN.history, user: '天气' }),
    '系统：S\n用户：你好\n助手：你好。\n用户：天气\n助手：',
  );
});

test('渲染：完整语料条目 = 提示 + 答复', async () => {
  const { renderDialogue, renderFull } = await load('render.js');
  const e = MIN.entries[0];
  const sys = MIN.systems[e.system];
  assert.equal(renderFull({ ...e, system: sys }), renderDialogue({ system: sys, history: [], user: e.user }) + e.assistant);
});

// ---------- contextmodel ----------
async function miniModel(order = 40) {
  const { buildVocab, encode } = await load('tokenizer.js');
  const { renderFull } = await load('render.js');
  const { buildModel } = await load('contextmodel.js');
  const texts = MIN.entries.map((e) => renderFull({ ...e, system: e.system ? MIN.systems[e.system] : null }));
  const vocab = buildVocab(texts);
  const sequences = texts.map((t) => [...encode(t, vocab), 0]);
  const model = buildModel(sequences, vocab, { maxOrder: order });
  return { vocab, encode, model };
}

test('上下文模型：更长的上下文优先匹配', async () => {
  const { vocab, encode, model } = await miniModel();
  const A = MIN.systems.A;
  const full = model.next(encode(`系统：${A}\n用户：天气\n助手：`, vocab), 40);
  assert.equal(full.matched, 25);
  assert.deepEqual(full.counts, { 晴: 2, 雨: 1 });

  const short = model.next(encode('用户：天气\n助手：', vocab), 40);
  assert.equal(short.matched, 9);
  assert.deepEqual(short.counts, { 晴: 2, 雨: 1, 不: 1 });

  const after晴 = model.next(encode(`系统：${A}\n用户：天气\n助手：晴`, vocab), 40);
  assert.equal(after晴.matched, 26);
  assert.deepEqual(after晴.counts, { '。': 2 });

  const after雨 = model.next(encode(`系统：${A}\n用户：天气\n助手：雨`, vocab), 40);
  assert.equal(after雨.matched, 26);
  assert.deepEqual(after雨.counts, { '。': 1 });
});

test('上下文模型：匹配不到时回退到更短的上下文', async () => {
  const { vocab, encode, model } = await miniModel();
  const r = model.next(encode('？？？天气\n助手：', vocab), 40);
  assert.equal(r.matched, 6);
  assert.deepEqual(r.counts, { 晴: 2, 雨: 1, 不: 1 });
});

test('上下文模型：窗口小于最长匹配时看不到长上下文', async () => {
  const { vocab, encode, model } = await miniModel();
  const ctx = encode(`系统：${MIN.systems.A}\n用户：天气\n助手：`, vocab);
  const wide = model.next(ctx, 40);
  const narrow = model.next(ctx, 4);
  assert.equal(wide.matched, 25);
  assert.equal(narrow.matched, 4);
  assert.deepEqual(narrow.counts, { 晴: 2, 雨: 1, 不: 1 });
});

test('上下文模型：概率归一化，且等于计数除以总数', async () => {
  const { vocab, encode, model } = await miniModel();
  const r = model.next(encode('用户：天气\n助手：', vocab), 40);
  assert.equal(r.total, 4);
  assert.ok(near(sum(r.probs.map((c) => c.p)), 1, 1e-12));
  for (const c of r.probs) assert.ok(near(c.p, c.count / r.total, 1e-12));
  for (let i = 1; i < r.probs.length; i += 1) {
    assert.ok(r.probs[i - 1].count >= r.probs[i].count, '候选应按计数降序排列');
  }
});

test('上下文模型：完全没见过的上下文回退到一元分布', async () => {
  const { model } = await miniModel();
  const r = model.next([1, 1, 1], 40);
  assert.equal(r.matched, 0);
  assert.ok(near(sum(r.probs.map((c) => c.p)), 1, 1e-12));
  assert.ok(r.probs.some((c) => c.id === 0), '一元分布里应当包含 <eos>');
});

test('上下文模型：返回每次出现的来源，供人工核对', async () => {
  const { vocab, encode, model } = await miniModel();
  const r = model.next(encode('用户：天气\n助手：', vocab), 40);
  assert.equal(r.hits.length, r.total);
  assert.ok(r.hits.every((h) => Number.isInteger(h.entry) && Number.isInteger(h.pos)));
});

// ---------- sampler ----------
const P3 = [
  { id: 1, p: 0.5 },
  { id: 2, p: 0.3 },
  { id: 3, p: 0.2 },
];

test('采样：temperature=1 时分布不变', async () => {
  const { applyTemperature } = await load('sampler.js');
  const out = applyTemperature(P3, 1);
  assert.equal(out.length, 3);
  out.forEach((c, i) => assert.ok(near(c.p, P3[i].p, 1e-12)));
});

test('采样：temperature>1 让分布更平，<1 让分布更尖', async () => {
  const { applyTemperature } = await load('sampler.js');
  const base = entropy(P3.map((c) => c.p));
  const hot = entropy(applyTemperature(P3, 2).map((c) => c.p));
  const cold = entropy(applyTemperature(P3, 0.5).map((c) => c.p));
  assert.ok(hot > base + 1e-6, `热分布熵应更高：${hot} vs ${base}`);
  assert.ok(cold < base - 1e-6, `冷分布熵应更低：${cold} vs ${base}`);
  assert.ok(near(sum(applyTemperature(P3, 2).map((c) => c.p)), 1, 1e-12));
});

test('采样：top-k 只保留前 k 个并重新归一化', async () => {
  const { topK } = await load('sampler.js');
  const out = topK(P3, 2);
  assert.deepEqual(out.map((c) => c.id), [1, 2]);
  assert.ok(near(sum(out.map((c) => c.p)), 1, 1e-12));
  assert.ok(near(out[0].p, 0.5 / 0.8, 1e-12));
});

test('采样：top-p 保留累积概率首次达到 p 的最小集合', async () => {
  const { topP } = await load('sampler.js');
  assert.deepEqual(topP(P3, 0.6).map((c) => c.id), [1, 2]);
  assert.deepEqual(topP(P3, 0.4).map((c) => c.id), [1]);
  assert.deepEqual(topP(P3, 1).map((c) => c.id), [1, 2, 3]);
  assert.ok(near(sum(topP(P3, 0.6).map((c) => c.p)), 1, 1e-12));
});

test('采样：sampleFrom 选中 u 落入的累积区间', async () => {
  const { sampleFrom } = await load('sampler.js');
  assert.equal(sampleFrom(P3, 0).id, 1);
  assert.equal(sampleFrom(P3, 0.49).id, 1);
  assert.equal(sampleFrom(P3, 0.5).id, 2);
  assert.equal(sampleFrom(P3, 0.79).id, 2);
  assert.equal(sampleFrom(P3, 0.8).id, 3);
  assert.equal(sampleFrom(P3, 0.999).id, 3);
});

test('采样：随机数发生器可复现', async () => {
  const { makeRng } = await load('sampler.js');
  const a = makeRng(42);
  const b = makeRng(42);
  const c = makeRng(43);
  const seqA = [a(), a(), a()];
  const seqB = [b(), b(), b()];
  const seqC = [c(), c(), c()];
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every((x) => x >= 0 && x < 1));
});

test('采样：关闭采样或 temperature=0 时取最大概率', async () => {
  const { sampleToken } = await load('sampler.js');
  const off = sampleToken(P3, { temperature: 1, topK: 0, topP: 1, sampling: false, u: 0.99 });
  assert.equal(off.chosen.id, 1);
  assert.equal(off.greedy, true);
  const zero = sampleToken(P3, { temperature: 0, topK: 0, topP: 1, sampling: true, u: 0.99 });
  assert.equal(zero.chosen.id, 1);
  assert.equal(zero.greedy, true);
});

test('采样：只会选中过滤后的候选，并给出 u 所在区间', async () => {
  const { sampleToken } = await load('sampler.js');
  const r = sampleToken(P3, { temperature: 1, topK: 2, topP: 1, sampling: true, u: 0.95 });
  assert.ok([1, 2].includes(r.chosen.id));
  assert.deepEqual(r.afterTopK.map((c) => c.id), [1, 2]);
  assert.ok(r.interval[0] <= 0.95 && 0.95 < r.interval[1]);
  const r2 = sampleToken(P3, { temperature: 1, topK: 2, topP: 1, sampling: true, u: 0.1 });
  assert.equal(r2.chosen.id, 1);
});

// ---------- LM 管线 ----------
function lmConfig(over = {}) {
  return {
    mode: 'lm',
    input: '天气',
    system: 'A',
    history: false,
    window: 40,
    temperature: 1,
    topK: 0,
    topP: 1,
    sampling: true,
    seed: 1,
    maxTokens: 32,
    stop: '',
    contextLimit: 512,
    faultNetworkOnce: false,
    ...over,
  };
}

async function runMini(over = {}) {
  const { runExperiment } = await load('index.js');
  return runExperiment(lmConfig(over), { corpus: MIN, env: REAL_ENV });
}

test('管线：生成在 <eos> 处停止', async () => {
  const { result, trace } = await runMini();
  assert.equal(result.status, 'ok');
  assert.equal(result.stopReason, 'eos');
  assert.ok(['晴。', '雨。'].includes(result.answer));
  assert.equal(result.generatedTokens, 2);
  const probs = trace.find((e) => e.stage === 'probs');
  assert.equal(probs.data.matched, 25);
  assert.equal(probs.data.candidates.length, 2);
  assert.equal(probs.data.candidates[0].count, 2);
});

test('管线：maxTokens 会截断生成', async () => {
  const { result } = await runMini({ maxTokens: 1 });
  assert.equal(result.stopReason, 'max_tokens');
  assert.equal(result.answer.length, 1);
});

test('管线：stop 序列命中时停止，且不包含 stop 文本', async () => {
  const { result } = await runMini({ stop: '。' });
  assert.equal(result.stopReason, 'stop');
  assert.ok(['晴', '雨'].includes(result.answer));
});

test('管线：系统提示词改变输出', async () => {
  const { result } = await runMini({ system: 'none' });
  const { result: r2 } = await runMini({ system: 'none', seed: 2 });
  assert.ok(['晴。', '雨。', '不知道。'].includes(result.answer));
  assert.ok(['晴。', '雨。', '不知道。'].includes(r2.answer));
});

test('管线：关掉系统提示词后首个 token 有多个候选（混合分布）', async () => {
  const { trace } = await runMini({ system: 'none' });
  const probs = trace.find((e) => e.stage === 'probs');
  assert.equal(probs.data.matched, 9);
  assert.equal(probs.data.candidates.length, 3);
});

test('管线：窗口变小会把系统提示词挤出视野，分布随之改变', async () => {
  const wide = await runMini({ window: 40 });
  const narrow = await runMini({ window: 4 });
  const w = wide.trace.find((e) => e.stage === 'probs');
  const n = narrow.trace.find((e) => e.stage === 'probs');
  assert.equal(w.data.candidates.length, 2);
  assert.equal(n.data.candidates.length, 3);
  assert.equal(n.data.matched, 4);
});

test('管线：上下文超过服务端上限时请求被拒绝，不生成任何 token', async () => {
  const { result, trace } = await runMini({ contextLimit: 5 });
  assert.equal(result.status, 'rejected');
  assert.equal(result.generatedTokens, 0);
  assert.equal(result.answer, '');
  const rejected = trace.find((e) => e.stage === 'request' && e.data.ok === false);
  assert.ok(rejected && rejected.data.error, '被拒绝的请求应当带错误信息');
  assert.equal(trace.some((e) => e.stage === 'probs'), false);
});

test('管线：注入一次网络错误后客户端重试并成功', async () => {
  const { result, trace } = await runMini({ faultNetworkOnce: true });
  assert.equal(result.status, 'ok');
  const reqs = trace.filter((e) => e.stage === 'request');
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].data.ok, false);
  assert.equal(reqs[0].data.attempt, 1);
  assert.equal(reqs[1].data.ok, true);
  assert.equal(reqs[1].data.attempt, 2);
});

test('管线：阶段顺序固定', async () => {
  const { trace } = await runMini();
  const order = [];
  for (const e of trace) if (order[order.length - 1] !== e.stage) order.push(e.stage);
  assert.deepEqual(order, [
    'input', 'client', 'request', 'context', 'tokenize', 'model_input',
    'transformer', 'probs', 'sample', 'autoregress', 'output',
  ]);
});

test('管线：prompt token 数等于渲染后提示的编码长度', async () => {
  const { result } = await runMini();
  assert.equal(result.promptTokens, 25);
});

test('管线：同种子完全可复现；换种子会走出不同分支', async () => {
  const a = await runMini({ seed: 7 });
  const b = await runMini({ seed: 7 });
  assert.equal(a.result.answer, b.result.answer);
  const answers = new Set();
  for (let s = 1; s <= 30; s += 1) answers.add((await runMini({ seed: s })).result.answer);
  assert.ok(answers.size >= 2, `30 个种子应当走出多个分支，实际：${[...answers]}`);
});

test('管线：请求体把 stop 序列写成数组，没有则为 null（与真实 API 的形状一致）', async () => {
  const withStop = await runMini({ stop: '。' });
  const without = await runMini();
  const body = (r) => r.trace.find((e) => e.stage === 'request').data.body;
  assert.deepEqual(body(withStop).stop, ['。']);
  assert.equal(body(without).stop, null);
});

test('管线：带默认 stop 序列时，示例问题在多种温度与种子下都能把话说完', async () => {
  const { runExperiment } = await load('index.js');
  const inputs = ['今天天气怎么样？', REAL_ENV.task.goal, '咖啡在哪里？'];
  const unfinished = [];
  for (const input of inputs) {
    for (const system of ['A', 'B']) {
      for (const temperature of [0.2, 1, 2]) {
        for (let seed = 1; seed <= 6; seed += 1) {
          const cfg = lmConfig({ input, system, temperature, seed, maxTokens: 32, stop: '\n用户：' });
          const { result } = runExperiment(cfg, { corpus: REAL_CORPUS, env: REAL_ENV });
          if (!['eos', 'stop'].includes(result.stopReason) || result.answer.includes('\n')) {
            unfinished.push({ input, system, temperature, seed, stopReason: result.stopReason, answer: result.answer });
          }
        }
      }
    }
  }
  assert.deepEqual(unfinished, []);
});

test('管线：去掉 stop 序列后，模型有时会自己开始下一轮对话（这正是默认 stop 的原因）', async () => {
  const { runExperiment } = await load('index.js');
  const runaway = [];
  for (const system of ['A', 'B']) {
    for (const temperature of [0.2, 1, 2]) {
      for (let seed = 1; seed <= 6; seed += 1) {
        const cfg = lmConfig({ input: '今天天气怎么样？', system, temperature, seed, maxTokens: 32, stop: '' });
        const { result } = runExperiment(cfg, { corpus: REAL_CORPUS, env: REAL_ENV });
        if (result.stopReason === 'max_tokens' && result.answer.includes('\n用户：')) {
          runaway.push({ system, temperature, seed });
        }
      }
    }
  }
  assert.ok(runaway.length > 0, '没有 stop 序列时应当至少有一个组合续写到上限');
});

// ---------- 环境与工具 ----------
async function realEnv(faults = {}) {
  const { createEnv } = await load('env.js');
  return createEnv(REAL_ENV, faults);
}

test('环境：list_files 返回目录下的文件名', async () => {
  const env = await realEnv();
  const r = env.call('list_files', { dir: '仓库' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.result, ['仓库/零件箱.txt', '仓库/工具箱.txt', '仓库/资料箱.txt']);
});

test('环境：read_file 返回内容；不存在的路径返回错误', async () => {
  const env = await realEnv();
  const ok = env.call('read_file', { path: '仓库/零件箱.txt' });
  assert.equal(ok.ok, true);
  assert.equal(ok.result, '齿轮 3 个\n轴承 4 个\n');
  const bad = env.call('read_file', { path: '仓库/不存在.txt' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /不存在/);
});

test('环境：calc 只做四则运算，拒绝其他一切输入', async () => {
  const env = await realEnv();
  assert.equal(env.call('calc', { expr: '3+4+2+5+1' }).result, 15);
  assert.equal(env.call('calc', { expr: '2*(3+4)' }).result, 14);
  assert.equal(env.call('calc', { expr: '7/2' }).result, 3.5);
  for (const expr of ['process.exit(1)', '1;2', 'Math.max(1,2)', 'a+b', '', '1/0']) {
    const r = env.call('calc', { expr });
    assert.equal(r.ok, false, `应当拒绝：${expr}`);
  }
});

test('环境：故障 readFailOnce 只让第一次读取失败', async () => {
  const env = await realEnv({ readFailOnce: true });
  const first = env.call('read_file', { path: '仓库/零件箱.txt' });
  assert.equal(first.ok, false);
  const second = env.call('read_file', { path: '仓库/零件箱.txt' });
  assert.equal(second.ok, true);
  assert.equal(second.result, '齿轮 3 个\n轴承 4 个\n');
});

test('环境：故障 corruptData 持续损坏指定文件，不影响其他文件', async () => {
  const env = await realEnv({ corruptData: true });
  const a = env.call('read_file', { path: '仓库/零件箱.txt' });
  const b = env.call('read_file', { path: '仓库/零件箱.txt' });
  assert.equal(a.result, b.result);
  assert.match(a.result, /\?/);
  assert.equal(env.call('read_file', { path: '仓库/工具箱.txt' }).result, '扳手 2 把\n螺丝刀 5 把\n');
});

// ---------- Agent 循环 ----------
function agentConfig(over = {}) {
  return {
    mode: 'agent',
    input: REAL_ENV.task.goal,
    system: 'A',
    history: false,
    window: 40,
    temperature: 1,
    topK: 0,
    topP: 1,
    sampling: true,
    seed: 1,
    maxTokens: 32,
    stop: '',
    contextLimit: 4096,
    faultNetworkOnce: false,
    tools: { list_files: true, read_file: true, calc: true },
    verifier: true,
    stopCondition: true,
    maxSteps: 12,
    hardCap: 12,
    faults: { readFailOnce: false, corruptData: false, badJsonOnce: false },
    ...over,
  };
}

async function runAgent(over = {}) {
  const { runExperiment } = await load('index.js');
  return runExperiment(agentConfig(over), { corpus: REAL_CORPUS, env: REAL_ENV });
}

test('Agent：完整循环得到正确答案并通过验证', async () => {
  const { result, trace } = await runAgent();
  assert.equal(result.status, 'done');
  assert.equal(result.answer, '仓库里一共有 15 件物品。');
  assert.equal(result.verified, true);
  assert.equal(result.expected, 15);
  assert.equal(result.toolCalls, 5);
  const stages = trace.map((e) => e.stage);
  for (const s of ['goal', 'harness', 'model_request', 'tool_select', 'tool_exec', 'env_feedback', 'context_update', 'verify', 'done']) {
    assert.ok(stages.includes(s), `缺少阶段 ${s}`);
  }
});

test('Agent：纯模型模式不调用工具，验证不通过', async () => {
  const { result, trace } = await runAgent({ mode: 'lm' });
  assert.equal(result.toolCalls, 0);
  assert.equal(result.answer, '资料里没有物品总数。');
  assert.equal(result.verified, false);
  assert.equal(trace.some((e) => e.stage === 'tool_exec'), false);
});

test('Agent：模型+工具（无循环）只调用一次工具，验证不通过', async () => {
  const { result } = await runAgent({ mode: 'tools' });
  assert.equal(result.toolCalls, 1);
  assert.match(result.answer, /三个箱子/);
  assert.equal(result.verified, false);
});

test('Agent：禁用 calc 时如实报告无法完成', async () => {
  const { result } = await runAgent({ tools: { list_files: true, read_file: true, calc: false } });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /calc/);
  assert.equal(result.answer, '');
});

test('Agent：禁用 read_file 时如实报告无法完成', async () => {
  const { result } = await runAgent({ tools: { list_files: true, read_file: false, calc: true } });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /read_file/);
});

test('Agent：禁用 list_files 时如实报告无法完成', async () => {
  const { result } = await runAgent({ tools: { list_files: false, read_file: true, calc: true } });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /list_files/);
});

test('Agent：关闭验证器 + 损坏数据 → 交付错误答案且无人发现', async () => {
  const { result } = await runAgent({ verifier: false, faults: { readFailOnce: false, corruptData: true, badJsonOnce: false } });
  assert.equal(result.status, 'done');
  assert.equal(result.answer, '仓库里一共有 12 件物品。');
  assert.equal(result.verified, null);
});

test('Agent：关闭验证器 → 没有任何环节算出正确答案', async () => {
  const { result, trace } = await runAgent({ verifier: false, faults: { readFailOnce: false, corruptData: true, badJsonOnce: false } });
  assert.equal(result.status, 'done');
  assert.equal(result.answer, '仓库里一共有 12 件物品。');
  assert.equal(result.verified, null);
  assert.equal(result.expected, null, '验证器关闭时不应有人算出正确答案');
  assert.equal(result.found, null);
  const verifies = trace.filter((e) => e.stage === 'verify');
  assert.equal(verifies.length, 1);
  assert.equal(verifies[0].data.verifierOn, false);
  assert.equal(verifies[0].data.skipped, true);
  assert.equal(verifies[0].data.pass, undefined);
});

test('Agent：开启验证器 + 损坏数据 → 发现不一致并如实上报', async () => {
  const { result, trace } = await runAgent({ faults: { readFailOnce: false, corruptData: true, badJsonOnce: false } });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /验证/);
  const verifies = trace.filter((e) => e.stage === 'verify');
  assert.ok(verifies.length >= 2, '应当至少验证两次');
  assert.equal(verifies[0].data.pass, false);
});

test('Agent：关闭终止条件 → 一直运行到硬上限', async () => {
  const { result } = await runAgent({ stopCondition: false });
  assert.equal(result.status, 'runaway');
  assert.equal(result.steps, 12);
});

test('Agent：步数预算过低 → 任务未完成', async () => {
  const { result } = await runAgent({ maxSteps: 3 });
  assert.equal(result.status, 'budget');
  assert.equal(result.answer, '');
});

test('Agent：读取失败后重试成功', async () => {
  const { result, trace } = await runAgent({ faults: { readFailOnce: true, corruptData: false, badJsonOnce: false } });
  assert.equal(result.status, 'done');
  assert.equal(result.verified, true);
  assert.ok(trace.some((e) => e.stage === 'tool_exec' && e.data.ok === false));
});

test('Agent：非法 JSON 工具参数 → 解析失败后重试成功', async () => {
  const { result, trace } = await runAgent({ faults: { readFailOnce: false, corruptData: false, badJsonOnce: true } });
  assert.equal(result.status, 'done');
  assert.equal(result.verified, true);
  assert.ok(trace.some((e) => e.stage === 'tool_select' && e.data.parseError === true));
});

test('Agent：每一步的上下文 token 数只增不减', async () => {
  const { trace } = await runAgent();
  const tokens = trace.filter((e) => e.stage === 'model_request').map((e) => e.data.tokens);
  assert.ok(tokens.length >= 5);
  for (let i = 1; i < tokens.length; i += 1) assert.ok(tokens[i] >= tokens[i - 1], `第 ${i} 次调用 token 数下降`);
});

test('Agent：没有验证目标时不强行验证（自由提问）', async () => {
  const { result } = await runAgent({ mode: 'lm', input: '今天天气怎么样？' });
  assert.equal(result.status, 'ok');
  assert.equal(result.verified, null);
});
