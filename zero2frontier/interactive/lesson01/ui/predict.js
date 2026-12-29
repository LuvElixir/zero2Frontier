// 预测卡：先记录预测，再动手做实验，最后用真实运行的证据对照。
//
// 「哪个选项是对的」不是写死的：每个选项声明它预期的事实（expect），
// 事实由引擎当场算出（facts），两者一致才算「与观察一致」。

import { html } from '../../js/lib/dom.js';
import { run } from './lab.js';

const STATUS_LABELS = {
  ok: '完成',
  done: '完成',
  failed: '失败',
  budget: '预算用尽',
  runaway: '失控',
  rejected: '被拒绝',
  error: '出错',
};

const minMatched = (out) => {
  const steps = out.trace.filter((e) => e.stage === 'autoregress');
  return steps.length ? Math.min(...steps.map((e) => e.data.matched)) : 0;
};

const systemTokens = (out) => {
  const ctx = out.trace.find((e) => e.stage === 'context');
  if (!ctx) return 0;
  return ctx.data.segments.filter((s) => s.role === 'system').reduce((a, s) => a + [...s.text].length, 0);
};

const coherence = (out) => {
  const mm = minMatched(out);
  return { mm, coherent: out.result.status === 'ok' && mm >= 6 };
};

const savedFor = (state, id) => (state.progress?.predictions || []).find((p) => p.id === id) || null;
const resolved = (state, id) => Boolean(savedFor(state, id)?.evidence);

export const PREDICTIONS = [
  {
    id: 'p1',
    title: '预测 1',
    question: '如果把系统提示词切到「关」，模型的输出会怎样？',
    when: (s) => s.cfg.mode === 'lm' && s.stage === 'output',
    observed: (s) => s.cfg.mode === 'lm' && s.cfg.system === 'none' && s.stage === 'output',
    next: '把左侧「系统提示词」切到「关」，然后回到「输出结果」。',
    apply: { key: 'system', value: 'none', label: '帮我切到「关」' },
    options: [
      { id: 'a', label: '完全随机乱码', expect: { error: false, coherent: false } },
      { id: 'b', label: '句子仍然连贯，但语气和角色变了', expect: { error: false, changed: true, coherent: true } },
      { id: 'c', label: '直接报错', expect: { error: true } },
      { id: 'd', label: '毫无变化', expect: { error: false, changed: false } },
    ],
    facts: (s, variant) => {
      const base = run({ ...s.cfg, system: 'A' }, s.data);
      const error = variant.result.status !== 'ok';
      const changed = variant.result.answer !== base.result.answer;
      const { mm, coherent } = coherence(variant);
      return {
        rows: [
          { key: 'error', label: '报错了吗', value: error, text: error ? '是' : '没有' },
          {
            key: 'changed',
            label: '输出变了吗',
            value: changed,
            text: changed
              ? `变了：「${base.result.answer}」→「${variant.result.answer}」`
              : `没有变，仍是「${variant.result.answer}」`,
          },
          {
            key: 'coherent',
            label: '句子还连贯吗',
            value: coherent,
            text: error ? '—' : `${coherent ? '连贯' : '不连贯'}：每一步都在语料里找到了至少 ${mm} 个 token 的相同上下文`,
          },
        ],
        summary: `有系统提示词时答「${base.result.answer}」，关掉后答「${variant.result.answer}」`,
      };
    },
  },
  {
    id: 'p2',
    title: '预测 2',
    question: '如果把上下文窗口调到 12 个 token，输出会怎样？',
    when: (s) => resolved(s, 'p1') && s.cfg.mode === 'lm' && s.stage === 'output',
    observed: (s) => s.cfg.mode === 'lm' && s.cfg.window <= 12 && s.stage === 'output',
    next: '把左侧「上下文窗口」拖到 12，然后回到「输出结果」。',
    apply: { key: 'window', value: 12, label: '帮我把窗口调到 12' },
    options: [
      {
        id: 'a',
        label: '系统提示词被挤出窗口，输出在几种语气之间摇摆',
        expect: { error: false, systemInWindow: false, mixed: true, changed: true, coherent: true },
      },
      { id: 'b', label: '模型报错，因为输入被截断', expect: { error: true } },
      { id: 'c', label: '毫无变化', expect: { error: false, changed: false } },
      { id: 'd', label: '输出变成乱码', expect: { error: false, coherent: false } },
    ],
    facts: (s, variant) => {
      const base = run({ ...s.cfg, window: 40 }, s.data);
      const error = variant.result.status !== 'ok';
      const changed = variant.result.answer !== base.result.answer;
      const { mm, coherent } = coherence(variant);
      const sysLen = systemTokens(variant);
      const mi = variant.trace.find((e) => e.stage === 'model_input');
      const visible = mi ? Math.max(0, Math.min(sysLen, mi.data.promptTokens) - mi.data.visibleFrom) : 0;
      const systemInWindow = visible > 0;
      const probs = variant.trace.find((e) => e.stage === 'probs');
      const hits = probs ? probs.data.hits : [];
      const systems = new Set(hits.map((h) => s.data.corpus.entries[h.entry].system ?? 'none'));
      const mixed = systems.size >= 2;
      return {
        rows: [
          { key: 'error', label: '报错了吗', value: error, text: error ? '是' : '没有' },
          {
            key: 'systemInWindow',
            label: '系统提示词还在窗口里吗',
            value: systemInWindow,
            text: sysLen === 0 ? '这次没有系统提示词' : systemInWindow ? `还剩 ${visible} 个 token 在窗口里` : '不在了：被完全挤出窗口',
          },
          {
            key: 'mixed',
            label: '模型依据的语料',
            value: mixed,
            text: `第一个 token 有 ${probs ? probs.data.candidates.length : 0} 个候选，来自 ${systems.size} 种不同系统提示词下的语料`,
          },
          {
            key: 'changed',
            label: '输出变了吗',
            value: changed,
            text: changed
              ? `变了：「${base.result.answer}」→「${variant.result.answer}」`
              : `没有变，仍是「${variant.result.answer}」`,
          },
          {
            key: 'coherent',
            label: '句子还连贯吗',
            value: coherent,
            text: error ? '—' : `${coherent ? '连贯' : '不连贯'}：每一步至少匹配到 ${mm} 个 token 的上下文`,
          },
        ],
        summary: `窗口 40 时答「${base.result.answer}」，窗口 ${s.cfg.window} 时答「${variant.result.answer}」`,
      };
    },
  },
  {
    id: 'p3',
    title: '预测 3',
    question: '只给模型一次工具调用的机会（模型 + 工具），它能答对吗？',
    when: (s) => s.cfg.mode === 'tools' && s.stage === 'done',
    observed: (s) => s.cfg.mode === 'tools' && s.stage === 'done',
    next: '',
    apply: null,
    options: [
      { id: 'a', label: '能答对', expect: { verified: true } },
      { id: 'b', label: '答不对，只能说出仓库里有几个箱子', expect: { verified: false, toolCalls: 1 } },
      { id: 'c', label: '完全答不出来，任务失败', expect: { status: 'failed' } },
    ],
    facts: (s, variant) => {
      const r = variant.result;
      const verified = r.verified === true;
      return {
        rows: [
          {
            key: 'verified',
            label: '答对了吗',
            value: verified,
            text: verified ? '答对了' : `没有：答复是「${r.answer}」${r.expected === null ? '' : `，验证器独立复算得 ${r.expected}`}`,
          },
          { key: 'toolCalls', label: '调用了几次工具', value: r.toolCalls, text: `${r.toolCalls} 次` },
          { key: 'status', label: '结束状态', value: r.status, text: STATUS_LABELS[r.status] || r.status },
        ],
        summary: `模型 + 工具：调用 ${r.toolCalls} 次工具，答「${r.answer}」，验证${verified ? '通过' : '不通过'}`,
      };
    },
  },
  {
    id: 'p4',
    title: '预测 4',
    question: '如果关掉终止条件，会发生什么？',
    when: (s) => resolved(s, 'p3') && s.cfg.mode === 'agent' && s.stage === 'done',
    observed: (s) => s.cfg.mode === 'agent' && !s.cfg.stopCondition && s.stage === 'done',
    next: '把左侧 Harness 的「终止条件」切到「关」，然后回到「任务结束」。',
    apply: { key: 'stopCondition', value: false, label: '帮我关掉终止条件' },
    options: [
      { id: 'a', label: '照常答对并结束', expect: { status: 'done' } },
      { id: 'b', label: '一直重复调用工具，直到撞上硬上限', expect: { status: 'runaway' } },
      { id: 'c', label: '直接报错', expect: { status: 'error' } },
    ],
    facts: (s, variant) => {
      const r = variant.result;
      return {
        rows: [
          { key: 'status', label: '结束状态', value: r.status, text: STATUS_LABELS[r.status] || r.status },
          { key: 'steps', label: '模型请求次数', value: r.steps, text: `${r.steps} 次` },
          { key: 'toolCalls', label: '工具调用', value: r.toolCalls, text: `${r.toolCalls} 次` },
          { key: 'tokensTotal', label: '累计 token', value: r.tokensTotal, text: `${r.tokensTotal}` },
          { key: 'answer', label: '交付的答复', value: r.answer, text: r.answer ? `「${r.answer}」` : '没有交付任何答复' },
        ],
        summary: `关掉终止条件：${STATUS_LABELS[r.status] || r.status}，共 ${r.steps} 次模型请求、${r.toolCalls} 次工具调用、${r.tokensTotal} token`,
      };
    },
  },
];

/** 当前该显示哪一张预测卡：第一张「触发条件成立且尚未对照」的卡。 */
export function activePrediction(state) {
  for (const card of PREDICTIONS) {
    if (resolved(state, card.id)) continue;
    if (card.when(state)) return card;
  }
  return null;
}

/** 已经对照过、条件仍然成立的卡：留在页面上，让学习者看得到自己的预测与观察的对照。 */
export function resolvedPredictions(state) {
  return PREDICTIONS.filter((card) => resolved(state, card.id) && card.when(state));
}

export function cardFacts(card, state) {
  if (!card.observed(state)) return null;
  return card.facts(state, { trace: state.trace, result: state.result });
}

const optionMatches = (option, facts) =>
  Object.entries(option.expect).every(([key, value]) => facts.rows.find((r) => r.key === key)?.value === value);

export function matchingOptions(card, facts) {
  return card.options.filter((o) => optionMatches(o, facts)).map((o) => o.id);
}

export function renderPrediction(card, state, saveError) {
  const saved = savedFor(state, card.id);
  const facts = cardFacts(card, state);
  // 已对照的卡用存档的证据：即使参数后来又改回去，对照结果也不会消失。
  const stored = saved?.evidence || null;
  const rows = stored ? stored.rows : facts ? facts.rows : null;
  const matched = stored ? stored.matchedOptions || [] : facts ? matchingOptions(card, facts) : [];
  const summary = stored ? stored.summary : facts ? facts.summary : '';
  const myMatch = saved && saved.chosen != null ? matched.includes(saved.chosen) : null;

  let body;
  if (saved && rows) {
    body = html`
      <p class="note">观察结果（真实运行）${stored ? ' · 已对照' : ''}</p>
      ${summary ? html`<p>${summary}</p>` : ''}
      <div class="evidence" data-testid="predict-evidence">
        ${rows.map(
          (r) => html`<div class="evidence-row"><span class="label">${r.label}</span><span>${r.text}</span></div>`,
        )}
      </div>
      <p class="note">与预测对照</p>
      <div class="verdict">
        ${card.options.map((o) => {
          const isMatch = matched.includes(o.id);
          const mine = saved.chosen === o.id;
          return html`
            <div class="verdict-row" data-testid="predict-verdict" data-option="${o.id}" data-match="${isMatch ? 'true' : 'false'}">
              <span class="key">${o.id.toUpperCase()}</span>
              <span>${o.label}${mine ? '（你的预测）' : ''}</span>
              <span class="badge ${isMatch ? 'badge--real' : ''}">${isMatch ? '与观察一致' : '与观察不一致'}</span>
            </div>
          `;
        })}
      </div>
      ${saved.skipped ? html`<p class="note">你没有做预测，直接看了结果。</p>` : ''}
      ${myMatch === null
        ? ''
        : html`<p class="note">你的预测「${saved.chosenLabel || saved.chosen}」${myMatch ? '与观察一致' : '与观察不一致'}。</p>`}
    `;
  } else if (saved) {
    body = html`
      <div class="predict-recorded" data-testid="predict-recorded">
        <p>
          ${saved.skipped ? '已跳过预测。' : `已记录你的预测：${saved.chosenLabel || saved.chosen}`}${saved.source === 'tutor'
            ? '（在对话里回答的，已代记）'
            : ''}
        </p>
      </div>
      ${card.next ? html`<p>接下来：${card.next}</p>` : ''}
      ${card.apply ? html`<p><button class="btn" data-action="predict-apply">${card.apply.label}</button></p>` : ''}
    `;
  } else {
    body = html`
      <p class="note">先写下预测，再动手改参数。预测对错不重要，重要的是看到直觉和证据之间的差距。</p>
      <div class="predict-options">
        ${card.options.map(
          (o) => html`
            <button class="predict-option" data-testid="predict-option" data-option="${o.id}" data-action="predict-choose">
              <span class="key">${o.id.toUpperCase()}</span><span>${o.label}</span>
            </button>
          `,
        )}
      </div>
      <button class="predict-skip" data-action="predict-skip">先不预测，直接看结果</button>
      ${facts ? html`<p class="note">你已经看到结果了；现在补记预测也可以。</p>` : ''}
    `;
  }

  return html`
    <section class="predict" data-testid="predict-card" data-card="${card.id}">
      <p class="eyebrow">${card.title}</p>
      <h3 data-testid="predict-question">${card.question}</h3>
      ${body}
      ${saveError ? html`<p class="note error-text">保存到学习进度失败：${saveError}</p>` : ''}
    </section>
  `;
}

export const cardOptions = (card) => card.options.map((o) => ({ id: o.id, label: o.label }));
