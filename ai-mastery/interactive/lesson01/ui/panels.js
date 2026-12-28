// 阶段面板：把引擎算出的真实数据画出来。
// 这里的每个数字、每根柱子、每个 token 都来自 trace，不做任何「看起来像」的填充。

import { html, join, jsonHtml, pct, raw } from '../../js/lib/dom.js';
import { STAGE_LABELS } from '../../js/lib/stages.js';
import { META } from './meta.js';

export const displayToken = (token) => {
  if (token === '\n') return '↵';
  if (token === ' ') return '␣';
  if (token === '\t') return '⇥';
  return token;
};

const displayText = (text) => String(text ?? '').replace(/\n/g, '↵').replace(/\t/g, '⇥');

const isSpecial = (token) => token === '<eos>' || token === '<unk>';

const tok = (text, o = {}) => {
  const cls = [
    o.plain ? 'is-plain' : '',
    o.out ? 'is-out' : '',
    o.unk ? 'is-unk' : '',
    o.isNew ? 'is-new' : '',
    o.special ? 'is-special' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return html`<span class="tok ${cls}">${text}${o.id !== undefined ? html`<small>${o.id}</small>` : ''}</span>`;
};

const kv = (rows) => html`
  <table class="kv">
    <tbody>
      ${rows.map(([k, v]) => html`<tr><th>${k}</th><td>${v}</td></tr>`)}
    </tbody>
  </table>
`;

const bars = (candidates, { chosenId = null, cutIds = null, max = 8 } = {}) => {
  const shown = candidates.slice(0, max);
  const rest = candidates.length - shown.length;
  return html`
    <div class="bars">
      ${shown.map((c) => {
        const chosen = c.id === chosenId;
        const cut = cutIds ? cutIds.has(c.id) : false;
        return html`
          <div class="bar-row ${chosen ? 'is-chosen' : ''} ${cut ? 'is-cut' : ''}">
            ${tok(displayToken(c.token), { plain: true, special: isSpecial(c.token) })}
            <div class="bar-track"><div class="bar-fill" style="width: ${(Math.max(c.p, 0) * 100).toFixed(2)}%"></div></div>
            <span class="bar-pct">${pct(c.p)}</span>
            <span class="bar-count">${c.count} 次</span>
          </div>
        `;
      })}
      ${rest > 0 ? html`<p class="note">还有 ${rest} 个候选，概率更小。</p>` : ''}
    </div>
  `;
};

const strip = (kept, u, chosenId) => html`
  <div class="strip-wrap">
    <div class="strip">
      ${kept.map(
        (c) => html`
          <div
            class="strip-seg ${c.id === chosenId ? 'is-chosen' : ''}"
            style="flex: ${c.p} 0 0"
            title="${displayToken(c.token)} ${pct(c.p)}"
          >
            ${c.p >= 0.05 ? displayToken(c.token) : ''}
          </div>
        `,
      )}
      ${u === null ? '' : html`<div class="strip-marker" style="left: ${(u * 100).toFixed(2)}%"></div>`}
    </div>
    <div class="scale"><span>0</span><span>1</span></div>
  </div>
`;

const messages = (msgs, { highlight = -1 } = {}) => html`
  <div class="msgs">
    ${msgs.map(
      (m, i) => html`
        <div class="msg ${i === highlight ? 'is-new' : ''}">
          <span class="msg-role">${m.role}${m.name ? ` · ${m.name}` : ''}</span>
          <span class="msg-content">${m.content}</span>
        </div>
      `,
    )}
  </div>
`;

const STATUS = {
  ok: ['完成', 'badge--real'],
  done: ['完成', 'badge--real'],
  failed: ['失败', 'badge--bad'],
  budget: ['预算用尽', 'badge--simp'],
  runaway: ['失控', 'badge--bad'],
  rejected: ['被拒绝', 'badge--bad'],
  error: ['出错', 'badge--bad'],
};

export const statusLabel = (status) => (STATUS[status] ? STATUS[status][0] : status);
export const verifiedLabel = (verified) => (verified === true ? '通过' : verified === false ? '不通过' : '未验证');

const findStage = (trace, stage) => trace.find((e) => e.stage === stage) || null;

const VISUALS = {
  input: (e) => html`
    <p class="quote">「${e.data.text}」</p>
    <p class="note">${e.data.chars} 个字符。这是整个系统唯一的原材料——模型此刻还不知道你说了什么。</p>
  `,

  client: (e) => html`
    ${messages([e.data.message])}
    <p class="note">role 的常见取值：system（系统指令）、user（用户）、assistant（模型）、tool（工具结果）。这条消息先留在本地，下一步才发出去。</p>
  `,

  request: (e) => {
    const d = e.data;
    if (d.status === 400) {
      return html`
        <div class="callout callout--bad" data-testid="request-attempt" data-ok="false">
          <p><strong>服务端拒绝（HTTP ${d.status}）</strong></p>
          <p>${d.error}</p>
        </div>
        <p class="note">请求发出去了，但服务端算了一下：提示有 ${d.promptTokens} 个 token，超过了它允许的 ${d.contextLimit} 个。于是没有生成任何 token。模型对此一无所知。</p>
      `;
    }
    const b = d.body;
    const rows = [
      ['model', b.model],
      ['messages', `${b.messages.length} 条`],
      ['temperature', b.temperature],
      ['top_p', b.top_p],
      ['top_k', b.top_k],
      ['max_tokens', b.max_tokens],
      ['stop', b.stop ? b.stop.map(displayText).join('  或  ') : 'null（不设）'],
      ['seed', b.seed],
      ['stream', String(b.stream)],
    ];
    return html`
      <div class="callout ${d.ok ? '' : 'callout--bad'}" data-testid="request-attempt" data-ok="${d.ok ? 'true' : 'false'}">
        <p>
          <strong>第 ${d.attempt} 次发送${d.attempt > 1 ? '（重试）' : ''}：${d.ok ? '成功' : '失败'}</strong>${d.ok ? '' : `　${d.error}`}
        </p>
        ${d.ok ? '' : html`<p>客户端会重试。模型对此一无所知——只有重试成功的那一次，模型才真正收到请求。</p>`}
      </div>
      ${kv(rows)}
      ${messages(b.messages)}
      <p class="note">这就是「实际请求结构」。展开下方的原始数据可以看到完整 JSON。</p>
    `;
  },

  context: (e) => {
    const d = e.data;
    const roles = [...new Set(d.segments.map((s) => s.role))];
    const legend = [
      ['system', '系统提示词', 'border-bottom: 2px solid var(--ink-strong)'],
      ['history-user', '历史对话', 'border-bottom: 1px dashed var(--ink-2)'],
      ['history-assistant', '历史对话', 'border-bottom: 1px dashed var(--ink-2)'],
      ['user', '你的输入', 'border-bottom: 1px solid var(--ink-2)'],
      ['marker', '模型从这里开始写', ''],
    ].filter(([role]) => roles.includes(role));
    return html`
      <div class="prompt">${d.segments.map((s) => html`<span class="seg-${s.role}">${s.text}</span>`)}</div>
      <div class="legend">
        ${legend.map(([, label, style]) => html`<span><i style="${style}"></i>${label}</span>`)}
      </div>
      <p class="note">共 ${[...d.prompt].length} 个字符。系统提示词：${d.systemOn ? '开' : '关'}；历史对话：${d.historyOn ? '开' : '关'}。</p>
    `;
  },

  tokenize: (e) => {
    const d = e.data;
    return html`
      <div class="tokens">
        ${d.tokens.map((t) => tok(displayToken(t.token), { id: t.id, unk: t.unknown, special: isSpecial(t.token) }))}
      </div>
      <p class="note">
        ${d.count} 个 token${d.unknownCount ? `，其中 ${d.unknownCount} 个不在词表里（标红，模型看到的是 ${'<unk>'}）` : '，全部在词表里'}。本课一个字符 = 一个 token。
      </p>
    `;
  },

  model_input: (e, ctx) => {
    const d = e.data;
    const tokenize = findStage(ctx.trace, 'tokenize');
    const contextEvent = findStage(ctx.trace, 'context');
    const sysLen = contextEvent
      ? contextEvent.data.segments.filter((s) => s.role === 'system').reduce((a, s) => a + [...s.text].length, 0)
      : 0;
    const sysVisible = Math.max(0, Math.min(sysLen, d.promptTokens) - d.visibleFrom);
    return html`
      <div class="tokens">
        ${d.ids.map((id, i) => {
          const token = tokenize && tokenize.data.tokens[i] ? tokenize.data.tokens[i].token : String(id);
          return tok(displayToken(token), { id, out: i < d.visibleFrom });
        })}
      </div>
      <p class="note" data-testid="window-dropped">
        窗口 ${d.window} 个 token：提示共 ${d.promptTokens} 个，${d.droppedCount
          ? `前 ${d.droppedCount} 个被挤出视野（虚线、划掉）`
          : '全部在视野里'}。
      </p>
      <p class="note">
        ${sysLen === 0
          ? '这次没有系统提示词。'
          : sysVisible === 0
            ? '系统提示词已经被完全挤出窗口——模型看不到它了。'
            : sysVisible < sysLen
              ? `系统提示词只剩 ${sysVisible} 个 token 在窗口里。`
              : '系统提示词完整地在窗口里。'}
      </p>
    `;
  },

  transformer: (e) => {
    const d = e.data;
    return html`
      ${kv([
        ['匹配到的上下文', d.matchedText ? `${displayText(d.matchedText)}（${d.matched} 个 token）` : '没有匹配到任何上下文'],
        ['语料里的出现', `${d.hits.length} 次`],
        ['依据层级', d.level === 'longest' ? '最长匹配' : '一元分布（完全没见过的上下文）'],
      ])}
      <p class="note">替身只做一件事：看窗口里最后这段文本在语料中后面跟了什么、各多少次。命中位置可以展开原始数据逐条核对。</p>
    `;
  },

  probs: (e) => html`
    ${bars(e.data.candidates, { max: 10 })}
    <p class="note">每个候选的概率 = 它在匹配上下文后出现的次数 ÷ 总次数（${e.data.total}）。温度 ${e.data.temperature} 在下一步才生效。</p>
  `,

  sample: (e, ctx) => {
    const d = e.data;
    if (d.greedy) {
      return html`
        ${bars(d.kept, { chosenId: d.chosen.id })}
        <p class="note">随机采样已关闭（或温度为 0）：不掷骰子，直接取概率最大的候选。</p>
      `;
    }
    const probs = findStage(ctx.trace, 'probs');
    const keptIds = new Set(d.kept.map((c) => c.id));
    const cut = probs ? probs.data.candidates.filter((c) => !keptIds.has(c.id)) : [];
    return html`
      ${strip(d.kept, d.u, d.chosen.id)}
      <p class="note">
        随机数 u = ${d.u.toFixed(4)} 落在「${displayToken(d.chosen.token)}」的区间 [${d.interval[0].toFixed(4)}, ${d.interval[1].toFixed(4)})，所以选中它。
      </p>
      ${bars([...d.kept, ...cut], { chosenId: d.chosen.id, cutIds: new Set(cut.map((c) => c.id)), max: 12 })}
      <p class="note">
        顺序：原始概率 → 温度 → top-k（${d.topK || '不限'}）→ top-p（${d.topP}）→ 重新归一化 → 抽取。划掉的是被过滤掉的候选。
      </p>
    `;
  },

  autoregress: (e, ctx) => {
    const d = e.data;
    const total = ctx.trace.filter((x) => x.stage === 'autoregress').length;
    const special = isSpecial(d.chosen.token);
    return html`
      <div class="ar">
        <div>
          <p class="ar-step" data-testid="autoregress-step">第 ${d.step} 步 / 共 ${total} 步</p>
          <p class="ar-out">
            <span data-testid="output-so-far">${d.textSoFar}${tok(displayToken(d.chosen.token), { plain: true, isNew: true, special })}</span>
          </p>
          <p class="note">
            这一步模型看到的最后一段上下文：<code>${displayText(d.tail)}</code>（匹配到 ${d.matched} 个 token，语料里出现 ${d.hits.length} 次）。
          </p>
        </div>
        <div>
          ${bars(d.kept, { chosenId: d.chosen.id, max: 6 })}
          <p class="note">
            ${d.greedy ? '取概率最大的候选。' : `u = ${d.u.toFixed(4)} → 选中「${displayToken(d.chosen.token)}」`}${special ? '。结束符被选中，生成到此为止。' : ''}
          </p>
        </div>
      </div>
    `;
  },

  output: (e, ctx) => {
    const d = e.data;
    const r = ctx.result;
    if (d.stopReason === 'rejected') {
      return html`
        <p class="answer" data-testid="output-text"></p>
        <div class="callout callout--bad" data-testid="output-rejected">
          <p><strong>请求被拒绝，没有任何输出。</strong></p>
          <p>${r.reason}</p>
        </div>
      `;
    }
    const stopHtml = {
      eos: html`${'<eos>'}：模型自己说完了`,
      stop: html`撞上了停止序列「${displayText(ctx.cfg.stop)}」，它被截掉，不出现在输出里`,
      max_tokens: html`到了长度上限 ${ctx.cfg.maxTokens} 个 token，句子可能没说完`,
    }[d.stopReason] || d.stopReason;
    return html`
      <p class="answer" data-testid="output-text">${d.text}</p>
      <p class="note" data-testid="output-meta">
        停止原因：${stopHtml} · 提示 ${d.promptTokens} token · 生成 ${d.generatedTokens} token · 种子 ${d.seed}
      </p>
      ${d.stopReason === 'stop' ? html`<p class="note">模型写出了停止序列：它想接着往下写（常见的是自己开始下一轮对话），Harness 在这里叫停。</p>` : ''}
    `;
  },

  verify: (e) => {
    const d = e.data;
    if (d.skipped) {
      return html`
        <div class="callout" data-testid="verify-skipped">
          <p><strong>验证器已关闭：这一步没有发生。</strong></p>
          <p>没有任何环节知道正确答案是什么。错误答案会被原样交付。</p>
        </div>
      `;
    }
    return html`
      ${kv([
        ['答复里的数量', d.found === null ? '没有数量' : d.found],
        ['独立复算', d.expected],
        ['结论', d.reason],
      ])}
      <p><span class="badge ${d.pass ? 'badge--real' : 'badge--bad'}">${d.pass ? '验证通过' : '验证不通过'}</span></p>
    `;
  },

  done: (e, ctx) => {
    const r = ctx.result;
    const [label, cls] = STATUS[e.data.status] || [e.data.status, ''];
    return html`
      <p><span class="badge ${cls}" data-testid="done-status">${label}</span></p>
      <p class="answer" data-testid="done-answer">${e.data.answer || ''}</p>
      ${e.data.reason ? html`<div class="callout callout--bad" data-testid="done-reason">${e.data.reason}</div>` : ''}
      <div class="metrics">
        <div class="metric"><div class="metric-label">模型请求</div><div class="metric-value" data-testid="done-steps">${r.steps}</div></div>
        <div class="metric"><div class="metric-label">工具调用</div><div class="metric-value" data-testid="done-toolcalls">${r.toolCalls}</div></div>
        <div class="metric"><div class="metric-label">累计 token</div><div class="metric-value" data-testid="done-tokens">${r.tokensTotal}</div></div>
        <div class="metric"><div class="metric-label">验证</div><div class="metric-value" data-testid="done-verified">${verifiedLabel(r.verified)}</div></div>
      </div>
    `;
  },

  goal: (e) => html`
    <p class="quote">「${e.data.goal}」</p>
    ${kv([
      ['成功标准', e.data.success],
      ['这是可验证的任务', e.data.isTask ? '是' : '否'],
    ])}
  `,

  harness: (e) => {
    const d = e.data;
    const faults = Object.entries(d.faults || {})
      .filter(([, on]) => on)
      .map(([k]) => k);
    return html`
      ${kv([
        ['系统提示词', d.system || '（没有）'],
        ['可用工具', d.tools.map((t) => t.name).join('、') || '（全部禁用）'],
        ['被禁用的工具', d.disabledTools.join('、') || '无'],
        ['验证器', d.verifier ? '开' : '关'],
        ['终止条件', d.stopCondition ? '开' : '关'],
        ['步数预算', `${d.maxSteps}（硬上限 ${d.hardCap}）`],
        ['注入的故障', faults.join('、') || '无'],
      ])}
      <details data-layer="rules">
        <summary>透明规则：本课里「模型决策」的替代品</summary>
        <div class="details-body">
          <div class="rules">
            ${d.rules.map((r) => html`<div class="rule"><span class="rule-id">${r.id}</span><span>${r.when} → ${r.then}</span></div>`)}
          </div>
        </div>
      </details>
    `;
  },

  model_request: (e, ctx) => {
    const d = e.data;
    const reqs = ctx.trace.filter((x) => x.stage === 'model_request');
    const maxTokens = Math.max(1, ...reqs.map((x) => x.data.tokens));
    return html`
      ${messages(d.messages, { highlight: d.messages.length - 1 })}
      <p class="note">第 ${d.step} 次请求 · 这次要重读 ${d.tokens} 个 token · 可用工具：${d.tools.map((t) => t.name).join('、') || '无'}</p>
      <div class="spark">
        ${reqs.map(
          (x) => html`<i class="${x.i === e.i ? 'is-current' : ''}" style="height: ${Math.max(2, Math.round((x.data.tokens / maxTokens) * 44))}px" title="第 ${x.data.step} 次：${x.data.tokens} token"></i>`,
        )}
      </div>
      <p class="note">每次请求的 token 数（真实计数）。消息只增不减，所以柱子越来越高。</p>
    `;
  },

  tool_select: (e, ctx) => {
    const d = e.data;
    const rule = ctx.rules.find((r) => r.id === d.rule);
    return html`
      <div class="rule is-used">
        <span class="rule-id">${d.rule}</span>
        <span>${rule ? `${rule.when} → ${rule.then}` : ''}</span>
      </div>
      ${kv([
        ['工具', d.name],
        ['参数（模型给出的原文）', d.argsRaw],
      ])}
      ${d.parseError
        ? html`
            <div class="callout callout--bad" data-testid="parse-error">
              <p><strong>${d.parseErrorMessage}</strong></p>
              <p>Harness 解析失败，工具没有被执行。错误信息会作为工具消息回到上下文，模型据此重试。</p>
            </div>
          `
        : html`<p class="note">参数是合法 JSON，Harness 可以执行它。</p>`}
    `;
  },

  tool_exec: (e) => {
    const d = e.data;
    return html`
      ${kv([
        ['工具', d.name],
        ['参数', JSON.stringify(d.args)],
        ['结果', d.ok ? String(d.result) : `错误：${d.error}`],
      ])}
      <p><span class="badge ${d.ok ? 'badge--real' : 'badge--bad'}">${d.ok ? '执行成功' : '执行失败'}</span></p>
      <p class="note">环境里的文件：${d.envFiles.join('、')}</p>
    `;
  },

  env_feedback: (e) => html`
    ${messages([e.data.observation], { highlight: 0 })}
    <p class="note">这条消息会进入上下文。模型只能通过这样的文本了解环境。</p>
  `,

  context_update: (e) => {
    const d = e.data;
    return html`
      ${kv([
        ['新增的消息', `${d.added.role}${d.added.name ? ` · ${d.added.name}` : ''}`],
        ['消息条数', d.messagesCount],
        ['当前 token 数', d.tokens],
      ])}
    `;
  },

  answer: (e) => html`
    <p class="answer">${e.data.text}</p>
    <p class="note">答复文本来自工具算出的结果（真实计算）；「决定现在回答」这个动作由规则 ${e.data.rule} 代替。</p>
  `,
};

const responseDetails = (event, open) => {
  const d = event.data;
  if (d.stopReason === 'rejected') return '';
  const body = {
    id: 'resp_teaching_0001',
    object: 'chat.completion',
    model: 'teaching-context-model',
    choices: [{ index: 0, message: { role: 'assistant', content: d.text }, finish_reason: d.stopReason }],
    usage: {
      prompt_tokens: d.promptTokens,
      completion_tokens: d.generatedTokens,
      total_tokens: d.promptTokens + d.generatedTokens,
    },
  };
  return html`
    <details data-layer="resp" ${open.resp ? 'open' : ''}>
      <summary>实际响应结构（按常见 API 的形状重建）</summary>
      <div class="details-body">
        <pre class="json">${jsonHtml(body)}</pre>
        <p class="note">字段值来自本次真实计算；id 是教学用的占位。</p>
      </div>
    </details>
  `;
};

export function renderRail(ctx) {
  const { order, trace, event } = ctx;
  const currentIdx = event ? order.indexOf(event.stage) : -1;
  return join(
    order.map((stage, i) => {
      const isCurrent = i === currentIdx;
      const same = trace.filter((e) => e.stage === stage);
      const occ = isCurrent ? same.findIndex((e) => e.i === event.i) + 1 : 0;
      const label = STAGE_LABELS[stage] + (isCurrent && same.length > 1 ? ` · ${occ}/${same.length}` : '');
      const cls = isCurrent ? 'is-current' : i < currentIdx ? 'is-done' : '';
      return html`<button
        type="button"
        class="rail-node ${cls}"
        data-testid="rail-node"
        data-stage="${stage}"
        data-action="stage"
      ><span class="rail-no">${i + 1}</span>${label}</button>`;
    }),
  );
}

export function renderPanel(ctx) {
  const { event, order, trace, result, open } = ctx;
  if (!event) {
    return html`<div class="callout callout--bad"><p>${result?.reason || '没有可显示的阶段。'}</p></div>`;
  }
  const meta = META[event.stage];
  const stageNo = order.indexOf(event.stage) + 1;
  const same = trace.filter((e) => e.stage === event.stage);
  const occ = same.findIndex((e) => e.i === event.i) + 1;
  const extra = event.title && event.title !== STAGE_LABELS[event.stage] ? event.title : '';
  const visual = VISUALS[event.stage] ? VISUALS[event.stage](event, ctx) : raw('<p class="note">这一阶段没有可视化。</p>');

  return html`
    <header class="panel-head">
      <span class="panel-num">
        ${String(stageNo).padStart(2, '0')} / ${String(order.length).padStart(2, '0')}${same.length > 1 ? ` · 第 ${occ} / ${same.length} 次` : ''}${extra ? ` · ${extra}` : ''}
      </span>
      <h2 data-testid="stage-title">${STAGE_LABELS[event.stage] || event.stage}</h2>
      <span class="badge badge--${meta.nature}" data-testid="stage-nature">${meta.natureText}</span>
      ${event.sim.length ? html`<span class="badge badge--sim" data-testid="stage-sim">模拟：${event.sim.join('；')}</span>` : ''}
    </header>
    <p class="one-liner">${meta.one}</p>
    <div class="visual" data-testid="stage-visual">${visual}</div>
    <details data-layer="mech" ${open.mech ? 'open' : ''}>
      <summary>机制：这一层具体做了什么</summary>
      <div class="details-body"><p>${meta.mech}</p></div>
    </details>
    <details data-layer="real" ${open.real ? 'open' : ''}>
      <summary>真实系统里呢</summary>
      <div class="details-body"><p>${meta.real}</p></div>
    </details>
    <details data-layer="raw" ${open.raw ? 'open' : ''}>
      <summary data-testid="raw-toggle">原始数据：这一步实际算出来的结构</summary>
      <div class="details-body">
        <pre class="json" data-testid="raw-json">${jsonHtml(event.data)}</pre>
        <p class="note">由 <code>interactive/lesson01/engine/${meta.src}</code> 计算。</p>
      </div>
    </details>
    ${event.stage === 'output' ? responseDetails(event, open) : ''}
  `;
}
