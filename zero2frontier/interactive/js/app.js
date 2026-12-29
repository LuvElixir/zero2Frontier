// 学习中心：概览 / 知识地图 / 路线图 / 进度与问题。
// 原生 ES modules，没有构建步骤。数据来自本地服务（scripts/serve.py）。

import { getJSON, getProgress, getText } from './lib/api.js';
import { html, join, raw, setHtml } from './lib/dom.js';
import { renderMarkdown } from './lib/markdown.js';
import { modeLabel, stageLabel } from './lib/stages.js';

const TABS = [
  ['overview', '概览'],
  ['map', '知识地图'],
  ['roadmap', '路线图'],
  ['progress', '进度与问题'],
];

const state = {
  tab: 'overview',
  graph: null,
  roadmap: '',
  priorities: '',
  progress: null,
  mastery: null,
  questions: null,
  kind: 'all',
  query: '',
  selected: null,
  error: null,
};

const root = document.getElementById('app');

const tabFromHash = () => {
  const id = location.hash.replace(/^#/, '');
  return TABS.some(([t]) => t === id) ? id : 'overview';
};

const levelIndex = (id) => {
  const m = /^L(\d)$/.exec(String(id || 'L0'));
  return m ? Number(m[1]) : 0;
};

const levelBars = (current, target) =>
  raw(
    Array.from({ length: 7 }, (_, i) => {
      const cls = [i <= current && current > 0 ? 'is-on' : '', i === target ? 'is-target' : ''].join(' ').trim();
      return `<i class="${cls}"></i>`;
    }).join(''),
  );

function filteredNodes() {
  const q = state.query.trim().toLowerCase();
  return state.graph.nodes.filter((n) => {
    if (state.kind !== 'all' && n.kind !== state.kind) return false;
    if (!q) return true;
    return [n.title, n.en, n.why, n.inSystem].some((s) => String(s || '').toLowerCase().includes(q));
  });
}

function renderHero() {
  const p = state.progress;
  const compact = state.tab !== 'overview';
  return html`
    <section class="hero ${compact ? 'hero--compact' : ''}">
      <p class="eyebrow">个人 AI 实验室 · 第 ${p.round || 1} 轮</p>
      <h1 data-testid="home-title">zero2Frontier</h1>
      ${compact ? '' : html`<p class="lede">当前要探索的问题：当你向 AI 发送一句话，究竟发生了什么？</p>`}
    </section>
  `;
}

function renderOverview() {
  const p = state.progress;
  const cur = p.current || {};
  const href = `/lesson01/?mode=${encodeURIComponent(cur.mode || 'lm')}&stage=${encodeURIComponent(cur.stage || 'input')}`;
  const mastered = Object.values(state.mastery.levels || {}).filter((l) => levelIndex(l) > 0).length;

  // 不对称 bento：继续卡 8 列，第一课 4 列；对照 5 列，知识地图 7 列。
  return html`
    <div class="bento">
      <section class="card continue-card" data-testid="continue-card">
        <div>
          <p class="eyebrow">继续学习</p>
          <h2>${cur.title || '第一课'}</h2>
          <div class="continue-meta">
            <span class="badge">${modeLabel(cur.mode)}</span>
            <span data-testid="continue-stage">停在：${stageLabel(cur.stage)}</span>
          </div>
          <p class="note">下一步：${p.nextStep || '打开第一课'}</p>
        </div>
        <a class="btn btn--primary btn--icon" data-testid="continue-link" href="${href}">
          继续
          <span class="btn-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </span>
        </a>
      </section>

      <article class="card bento-lesson">
        <h3>第一课</h3>
        <p>一句输入怎样变成一段输出？逐层单步，亲眼看到每一层拿到了什么、做了什么。</p>
        <a class="btn" data-testid="lesson-entry" href="/lesson01/">进入第一课</a>
      </article>
      <article class="card bento-compare">
        <h3>对照实验</h3>
        <p>同一个模型、同一个任务：单独的语言模型、能用工具的模型、完整 Agent 并排比较。</p>
        <a class="btn" data-testid="lab-entry" href="/lesson01/?tab=compare">打开对照</a>
      </article>
      <article class="card bento-map">
        <h3>知识地图</h3>
        <p>${state.graph.nodes.length} 个节点 · ${state.graph.tracks.length} 条轨道 · 已掌握 ${mastered} 个。可以沿依赖关系逐层点进去。</p>
        <button class="btn" data-action="tab" data-tab="map">打开地图</button>
      </article>
    </div>
  `;
}

function renderMapList() {
  const g = state.graph;
  const nodes = filteredNodes();
  const byTrack = new Map();
  for (const n of nodes) {
    if (!byTrack.has(n.track)) byTrack.set(n.track, []);
    byTrack.get(n.track).push(n);
  }

  const groups = g.tracks
    .filter((t) => byTrack.has(t.id))
    .map((t) => {
      const items = join(
        byTrack.get(t.id).map((n) => {
          const cur = levelIndex((state.mastery.levels || {})[n.id]);
          return html`
            <button
              class="map-node"
              data-testid="map-node"
              data-action="node"
              data-node-id="${n.id}"
              aria-current="${n.id === state.selected ? 'true' : 'false'}"
            >
              <span>${n.title}</span>
              <span class="node-meta">
                <span>${g.kinds[n.kind]?.label || n.kind}</span>
                <span>L${cur}→${n.target}</span>
              </span>
            </button>
          `;
        }),
      );
      return html`<div class="map-track">${t.id} · ${t.title}</div>
        ${items}`;
    });

  return {
    count: nodes.length,
    list: nodes.length ? join(groups) : raw('<p class="empty" style="padding: 0 16px">没有匹配的节点。</p>'),
  };
}

function renderMapDetail() {
  const g = state.graph;
  const n = g.nodes.find((x) => x.id === state.selected);
  if (!n) return raw('<p class="empty">在左边选一个节点。</p>');

  const byId = new Map(g.nodes.map((x) => [x.id, x]));
  const prereqs = n.prereqs.map((id) => byId.get(id)).filter(Boolean);
  const dependents = g.nodes.filter((x) => x.prereqs.includes(n.id));
  const track = g.tracks.find((t) => t.id === n.track);
  const question = g.coreQuestions.find((q) => q.id === n.q);
  const current = levelIndex((state.mastery.levels || {})[n.id]);
  const target = levelIndex(n.target);

  const chip = (node, testid) => html`
    <button class="chip" data-testid="${testid}" data-action="node" data-node-id="${node.id}">${node.title}</button>
  `;

  return html`
    <h3 data-testid="map-detail-title">${n.title}</h3>
    <p class="en">${n.en}</p>
    <div class="map-badges">
      <span class="badge">${g.kinds[n.kind]?.label || n.kind}</span>
      <span class="badge">${track ? `${track.id} · ${track.title}` : n.track}</span>
      <span class="badge">当前 L${current} · 目标 L${target}</span>
    </div>

    <div class="dep">
      <div class="dep-col">
        <h4>先修（${prereqs.length}）</h4>
        ${prereqs.length ? prereqs.map((x) => chip(x, 'map-prereq')) : raw('<p class="empty">没有前置，可以直接学。</p>')}
      </div>
      <div class="dep-arrow">→</div>
      <div class="dep-col">
        <h4>它支撑（${dependents.length}）</h4>
        ${dependents.length ? dependents.map((x) => chip(x, 'map-dependent')) : raw('<p class="empty">暂时没有后继。</p>')}
      </div>
    </div>

    <table class="kv">
      <tbody>
        <tr>
          <th>为什么重要</th>
          <td>${n.why}</td>
        </tr>
        <tr>
          <th>在系统里的位置</th>
          <td>${n.inSystem}</td>
        </tr>
        <tr>
          <th>回答的核心问题</th>
          <td>${question ? question.title : '—'}</td>
        </tr>
        <tr>
          <th>掌握等级</th>
          <td>
            <span class="levels">${levelBars(current, target)}</span>
            <span class="muted">　当前 L${current}，目标 L${target}。升级需要实际证据，「懂了」不算。</span>
          </td>
        </tr>
      </tbody>
    </table>
  `;
}

function renderMap() {
  const g = state.graph;
  const kinds = [['all', '全部'], ...Object.entries(g.kinds).map(([id, k]) => [id, k.label])];
  const { count, list } = renderMapList();

  return html`
    <div class="map-tools">
      <div class="seg" role="group" aria-label="按类型筛选">
        ${kinds.map(
          ([id, label]) => html`
            <button
              data-testid="map-kind-${id}"
              data-action="kind"
              data-kind="${id}"
              aria-pressed="${state.kind === id ? 'true' : 'false'}"
            >
              ${label}
            </button>
          `,
        )}
      </div>
      <input
        class="map-search"
        type="search"
        data-testid="map-search"
        placeholder="搜索节点"
        value="${state.query}"
        aria-label="搜索节点"
      />
      <span class="map-count" id="map-count" data-testid="map-count">
        显示 ${count} / ${g.nodes.length} 个节点 · ${g.tracks.length} 条轨道
      </span>
    </div>
    <div class="map">
      <div class="map-list" id="map-list">${list}</div>
      <div class="card map-detail" id="map-detail">${renderMapDetail()}</div>
    </div>
  `;
}

function refreshMap() {
  const listEl = document.getElementById('map-list');
  const countEl = document.getElementById('map-count');
  if (!listEl || !countEl) return;
  const { count, list } = renderMapList();
  setHtml(listEl, list);
  countEl.textContent = `显示 ${count} / ${state.graph.nodes.length} 个节点 · ${state.graph.tracks.length} 条轨道`;
}

function renderRoadmap() {
  return html`
    <article class="doc" data-testid="roadmap">${renderMarkdown(state.roadmap)}</article>
    <h2 class="section-title">优先级与取舍</h2>
    <article class="doc" data-testid="priorities">${renderMarkdown(state.priorities)}</article>
  `;
}

function renderPrediction(p) {
  const verdict =
    p.matched === true
      ? html`<span class="badge badge--real">与观察一致</span>`
      : p.matched === false
        ? html`<span class="badge badge--simp">与观察不一致</span>`
        : html`<span class="badge">尚未对照</span>`;
  const chosen = p.skipped ? '没有预测，直接看了结果' : p.chosenLabel || p.chosen || '—';
  const evidence = p.evidence?.summary ? `观察：${p.evidence.summary}` : '';
  return html`
    <div class="record" data-testid="prediction-item">
      <h3>${p.question}</h3>
      <p class="meta">${p.unitId || ''} · 预测：${chosen}</p>
      ${evidence ? html`<p>${evidence}</p>` : ''}
      <p>${verdict}</p>
    </div>
  `;
}

function renderProgress() {
  const p = state.progress;
  const units = (p.units || []).map(
    (u) => html`
      <div class="record">
        <h3>${u.title}</h3>
        <p class="meta">${u.status === 'completed' ? '已完成' : '进行中'} · 开始于 ${u.started || '—'} · 证据 ${(u.evidence || []).length} 条</p>
      </div>
    `,
  );

  const sessions = (p.sessions || []).map(
    (s) => html`
      <div class="record">
        <h3>${s.date}</h3>
        <p>${s.what}</p>
        ${s.next ? html`<p class="meta">下一步：${s.next}</p>` : ''}
      </div>
    `,
  );

  const questions = (state.questions.items || []).map(
    (q) => html`
      <div class="record" data-testid="question-item">
        <h3>${q.question}</h3>
        <p class="meta">${q.from || ''} · ${q.track || ''} · ${q.status === 'open' ? '开放' : q.status}</p>
        ${q.note ? html`<p>${q.note}</p>` : ''}
      </div>
    `,
  );

  return html`
    <h2 class="section-title">下一步</h2>
    <p data-testid="next-step">${p.nextStep || '—'}</p>

    <h2 class="section-title">学习单元</h2>
    <div class="stack">${units}</div>

    <h2 class="section-title">预测记录</h2>
    <div class="stack">
      ${(p.predictions || []).length ? (p.predictions || []).map(renderPrediction) : raw('<p class="empty">还没有预测。预测是这门课的主要学习方式之一。</p>')}
    </div>

    <h2 class="section-title">学习记录</h2>
    <div class="stack">${sessions}</div>

    <h2 class="section-title">开放问题</h2>
    <div class="stack">${questions}</div>
  `;
}

function render() {
  if (state.error) {
    setHtml(
      root,
      html`
        <div class="callout callout--bad">
          <p>读取学习数据失败：${state.error}</p>
          <p>确认本地服务正在运行：<code>python3 scripts/serve.py</code>，然后刷新页面。</p>
        </div>
      `,
    );
    return;
  }

  let view;
  if (state.tab === 'map') view = renderMap();
  else if (state.tab === 'roadmap') view = renderRoadmap();
  else if (state.tab === 'progress') view = renderProgress();
  else view = renderOverview();

  setHtml(
    root,
    html`
      ${renderHero()}
      <nav class="tabs" role="tablist">
        ${TABS.map(
          ([id, label]) => html`
            <button class="tab" role="tab" data-testid="tab-${id}" data-action="tab" data-tab="${id}" aria-selected="${state.tab === id ? 'true' : 'false'}">
              ${label}
            </button>
          `,
        )}
      </nav>
      ${view}
    `,
  );
  playEntrance();
}

// 入场动画只在第一次渲染时播放一次：之后切页签不再重播，页面保持稳定。
let entered = false;

function playEntrance() {
  if (entered) return;
  entered = true;
  root.classList.add('enter');
  window.setTimeout(() => root.classList.remove('enter'), 1400);
}

function ensureSelection() {
  const nodes = filteredNodes();
  if (!state.selected || !state.graph.nodes.some((n) => n.id === state.selected)) {
    state.selected = nodes.length ? nodes[0].id : state.graph.nodes[0].id;
  }
}

root.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || !state.graph) return;
  const action = el.dataset.action;

  if (action === 'tab') {
    location.hash = el.dataset.tab;
  } else if (action === 'kind') {
    state.kind = el.dataset.kind;
    ensureSelection();
    render();
  } else if (action === 'node') {
    state.selected = el.dataset.nodeId;
    if (state.tab === 'map') {
      refreshMap();
      const detail = document.getElementById('map-detail');
      if (detail) setHtml(detail, renderMapDetail());
    } else {
      location.hash = 'map';
    }
  }
});

root.addEventListener('input', (event) => {
  if (event.target.dataset?.testid !== 'map-search') return;
  state.query = event.target.value;
  refreshMap();
});

window.addEventListener('hashchange', () => {
  state.tab = tabFromHash();
  render();
});

async function init() {
  state.tab = tabFromHash();
  setHtml(root, raw('<p class="empty">正在读取学习数据…</p>'));
  try {
    const [graph, roadmap, priorities, progress, mastery, questions] = await Promise.all([
      getJSON('curriculum/knowledge-graph.json'),
      getText('curriculum/roadmap.md'),
      getText('curriculum/priorities.md'),
      getProgress(),
      getJSON('learner/mastery.json'),
      getJSON('learner/questions.json'),
    ]);
    state.graph = graph;
    state.roadmap = roadmap;
    state.priorities = priorities;
    state.progress = progress;
    state.mastery = mastery;
    state.questions = questions;
    ensureSelection();
  } catch (err) {
    state.error = err.message;
  }
  render();
}

init();
