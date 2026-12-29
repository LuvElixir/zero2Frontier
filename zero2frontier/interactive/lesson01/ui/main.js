// 第一课实验台入口：状态 → 引擎 → 界面。
//
// 流程：任何控件改动 → 用新配置真实重跑引擎 → 保留当前阶段 → 重画。
// 「单步 / 播放」只是逐个揭开已经算好的 trace；所有阶段在你改动参数时就一次算完了。

import { getProgress, patchProgress } from '../../js/lib/api.js';
import { debounce, html, join, setHtml } from '../../js/lib/dom.js';
import { renderCompare } from './compare.js';
import { DEFAULTS, LESSON_TITLE, MODES, UNIT_ID } from './config.js';
import { bindControls, renderControls, syncControls } from './controls.js';
import { RULES, loadData, run } from './lab.js';
import { renderPanel, renderRail } from './panels.js';
import {
  PREDICTIONS,
  activePrediction,
  cardFacts,
  cardOptions,
  matchingOptions,
  renderPrediction,
  resolvedPredictions,
} from './predict.js';

const $ = (id) => document.getElementById(id);

const state = {
  data: null,
  cfg: { ...DEFAULTS, tools: { ...DEFAULTS.tools }, faults: { ...DEFAULTS.faults } },
  lmInput: '',
  trace: [],
  result: null,
  step: 0,
  playing: false,
  timer: null,
  speed: 700,
  tab: 'dissect',
  progress: { predictions: [] },
  open: { mech: false, real: false, raw: false, resp: false },
  saveError: null,
  savedKey: null,
  /** 当前停在哪一个阶段（预测卡按它判断是否该出现）。 */
  get stage() {
    return this.trace[this.step] ? this.trace[this.step].stage : null;
  },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clampInt = (value, min, max) => Math.round(clamp(value, min, max));

function compute({ reset = false } = {}) {
  const prevStage = state.trace[state.step] ? state.trace[state.step].stage : null;
  const out = run(state.cfg, state.data);
  state.trace = out.trace;
  state.result = out.result;
  if (state.trace.length === 0) {
    state.step = 0;
    return;
  }
  if (reset) {
    state.step = 0;
    return;
  }
  const idx = state.trace.findIndex((e) => e.stage === prevStage);
  state.step = idx >= 0 ? idx : 0;
}

function context() {
  const event = state.trace[state.step] || null;
  const order = [];
  const seen = new Set();
  for (const e of state.trace) {
    if (!seen.has(e.stage)) {
      seen.add(e.stage);
      order.push(e.stage);
    }
  }
  return { event, order, trace: state.trace, result: state.result, cfg: state.cfg, data: state.data, rules: RULES, open: state.open };
}

// ---------- 播放控制 ----------

function stopPlay() {
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
  state.playing = false;
}

function togglePlay() {
  if (state.playing) {
    stopPlay();
    render();
    return;
  }
  if (state.trace.length === 0) return;
  if (state.step >= state.trace.length - 1) state.step = 0;
  state.playing = true;
  state.timer = setInterval(() => {
    if (state.step >= state.trace.length - 1) {
      stopPlay();
      render();
      return;
    }
    state.step += 1;
    render();
  }, state.speed);
  render();
}

function stepForward() {
  stopPlay();
  if (state.step < state.trace.length - 1) state.step += 1;
  render();
}

function stepBack() {
  stopPlay();
  if (state.step > 0) state.step -= 1;
  render();
}

function nextStage() {
  stopPlay();
  const cur = state.trace[state.step];
  if (!cur) return;
  let i = state.step + 1;
  while (i < state.trace.length && state.trace[i].stage === cur.stage) i += 1;
  if (i < state.trace.length) state.step = i;
  render();
}

function resetSteps() {
  stopPlay();
  state.step = 0;
  render();
}

function gotoStage(stage) {
  const idx = state.trace.findIndex((e) => e.stage === stage);
  if (idx < 0) return false;
  stopPlay();
  state.step = idx;
  render();
  return true;
}

// ---------- 改动配置 ----------

const actions = {
  set(key, value) {
    const c = state.cfg;
    if (key === 'input') {
      c.input = value;
      state.lmInput = value;
    } else if (key === 'seed') c.seed = clampInt(value, 1, 999999);
    else if (key === 'maxTokens') c.maxTokens = clampInt(value, 1, 64);
    else if (key === 'contextLimit') c.contextLimit = clampInt(value, 1, 1000000);
    else if (key === 'maxSteps') c.maxSteps = clampInt(value, 1, c.hardCap);
    else if (key === 'window') c.window = clampInt(value, 1, 40);
    else if (key === 'temperature') c.temperature = clamp(value, 0, 2);
    else if (key === 'topK') c.topK = clampInt(value, 0, 10);
    else if (key === 'topP') c.topP = clamp(value, 0.1, 1);
    else c[key] = value;
    stopPlay();
    compute();
    render();
  },
  setTool(name, on) {
    state.cfg.tools[name] = on;
    stopPlay();
    compute();
    render();
  },
  setFault(name, on) {
    state.cfg.faults[name] = on;
    stopPlay();
    compute();
    render();
  },
  setMode(mode) {
    if (mode === state.cfg.mode) return;
    if (mode === 'lm') state.cfg.input = state.lmInput;
    else {
      state.lmInput = state.cfg.input;
      state.cfg.input = state.data.env.task.goal;
    }
    state.cfg.mode = mode;
    stopPlay();
    compute({ reset: true });
    buildControls();
    render();
  },
};

// ---------- 预测卡 ----------

async function savePrediction(patch) {
  const list = state.progress.predictions || (state.progress.predictions = []);
  const i = list.findIndex((p) => p.id === patch.id);
  if (i >= 0) list[i] = { ...list[i], ...patch };
  else list.push(patch);
  try {
    state.progress = await patchProgress({ prediction: patch });
    state.saveError = null;
  } catch (err) {
    state.saveError = err.message;
  }
  renderPredict();
}

function choosePrediction(cardId, optionId) {
  const card = PREDICTIONS.find((c) => c.id === cardId);
  const option = card && card.options.find((o) => o.id === optionId);
  if (!option) return;
  savePrediction({
    id: card.id,
    unitId: UNIT_ID,
    question: card.question,
    options: cardOptions(card),
    chosen: option.id,
    chosenLabel: option.label,
    chosenAt: new Date().toISOString(),
    source: 'ui',
  });
}

function skipPrediction(cardId) {
  const card = PREDICTIONS.find((c) => c.id === cardId);
  if (!card) return;
  savePrediction({
    id: card.id,
    unitId: UNIT_ID,
    question: card.question,
    options: cardOptions(card),
    chosen: null,
    skipped: true,
    chosenAt: new Date().toISOString(),
    source: 'ui',
  });
}

function maybeResolve(card) {
  const saved = (state.progress.predictions || []).find((p) => p.id === card.id);
  if (!saved || saved.evidence) return;
  const facts = cardFacts(card, state);
  if (!facts) return;
  const matchedOptions = matchingOptions(card, facts);
  const matched = saved.chosen == null ? null : matchedOptions.includes(saved.chosen);
  savePrediction({
    id: card.id,
    evidence: {
      summary: facts.summary,
      rows: facts.rows.map((r) => ({ label: r.label, text: r.text, value: r.value })),
      matchedOptions,
    },
    matched,
    resolvedAt: new Date().toISOString(),
  });
}

// ---------- 渲染 ----------

function renderModebar() {
  setHtml(
    $('mode-switch'),
    html`${MODES.map(
      (m) => html`
        <button type="button" data-testid="mode-${m.id}" data-mode="${m.id}" aria-pressed="${state.cfg.mode === m.id ? 'true' : 'false'}">
          ${m.label}
        </button>
      `,
    )}`,
  );
  const mode = MODES.find((m) => m.id === state.cfg.mode);
  $('mode-note').textContent = mode ? mode.note : '';
}

function renderPlaybar() {
  const c = context();
  const n = c.event ? c.order.indexOf(c.event.stage) + 1 : 0;
  const atEnd = state.trace.length > 0 && state.step >= state.trace.length - 1;
  const playLabel = state.playing ? '暂停' : atEnd ? '重播' : '播放';
  setHtml(
    $('playbar'),
    html`
      <button type="button" class="btn" data-testid="btn-reset" data-action="reset">重置</button>
      <button type="button" class="btn" data-testid="btn-prev" data-action="prev" ${state.step === 0 ? 'disabled' : ''}>上一步</button>
      <button type="button" class="btn" data-testid="btn-step" data-action="step" ${atEnd ? 'disabled' : ''}>单步</button>
      <button type="button" class="btn" data-testid="btn-next-stage" data-action="next-stage" ${atEnd ? 'disabled' : ''}>下一阶段</button>
      <button type="button" class="btn btn--primary" data-testid="btn-play" data-action="play">${playLabel}</button>
      <span class="readout">阶段 <span data-testid="step-readout">${n} / ${c.order.length}</span></span>
      <span class="spacer"></span>
      <span class="keys"><kbd>←</kbd> <kbd>→</kbd> 单步　<kbd>Shift</kbd>+<kbd>→</kbd> 下一阶段　<kbd>空格</kbd> 播放</span>
    `,
  );
}

function renderPredict() {
  const slot = $('predict-slot');
  const card = activePrediction(state);
  // 已经对照过的卡留在上面，下一张预测卡接在后面。
  const parts = resolvedPredictions(state).map((c) => renderPrediction(c, state, null));
  if (card) parts.push(renderPrediction(card, state, state.saveError));
  if (!parts.length) {
    slot.innerHTML = '';
    return;
  }
  setHtml(slot, join(parts));
  if (card) maybeResolve(card);
}

const savePosition = debounce(() => {
  const stage = state.trace[state.step] ? state.trace[state.step].stage : null;
  if (!stage) return;
  const key = `${state.cfg.mode}:${stage}`;
  if (key === state.savedKey) return;
  state.savedKey = key;
  patchProgress({ current: { unitId: UNIT_ID, title: LESSON_TITLE, mode: state.cfg.mode, stage } }).catch(() => {});
}, 500);

function render() {
  if (!state.data) return;
  const c = context();
  renderModebar();
  setHtml($('rail'), renderRail(c));
  setHtml($('panel'), renderPanel(c));
  renderPredict();
  renderPlaybar();
  syncControls($('controls'), state.cfg, state.data);
  if (state.tab === 'compare') setHtml($('view-compare'), renderCompare(state));
  savePosition();
}

function buildControls() {
  const root = $('controls');
  setHtml(root, renderControls(state.cfg, state.data));
  syncControls(root, state.cfg, state.data);
}

function setTab(tab) {
  state.tab = tab;
  const dissect = tab === 'dissect';
  // 对照视图与页脚留在右栏里，切页签时只收起拆解用的几块。
  for (const id of ['controls', 'rail', 'panel', 'predict-slot']) $(id).hidden = !dissect;
  $('view-compare').hidden = dissect;
  $('view-dissect').classList.toggle('is-compare', !dissect);
  $('playbar').hidden = !dissect;
  $('tab-dissect').setAttribute('aria-pressed', dissect ? 'true' : 'false');
  $('tab-compare').setAttribute('aria-pressed', dissect ? 'false' : 'true');
  if (!dissect) {
    stopPlay();
    setHtml($('view-compare'), renderCompare(state));
  }
}

// ---------- 事件绑定 ----------

function bind() {
  bindControls($('controls'), actions);

  $('mode-switch').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-mode]');
    if (btn) actions.setMode(btn.dataset.mode);
  });

  $('rail').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-stage]');
    if (btn) gotoStage(btn.dataset.stage);
  });

  $('playbar').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'reset') resetSteps();
    else if (action === 'prev') stepBack();
    else if (action === 'step') stepForward();
    else if (action === 'next-stage') nextStage();
    else if (action === 'play') togglePlay();
  });

  $('panel').addEventListener(
    'toggle',
    (event) => {
      const layer = event.target.dataset ? event.target.dataset.layer : null;
      if (layer) state.open[layer] = event.target.open;
    },
    true,
  );

  $('predict-slot').addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el) return;
    const cardEl = el.closest('[data-card]');
    if (!cardEl) return;
    const cardId = cardEl.dataset.card;
    if (el.dataset.action === 'predict-choose') choosePrediction(cardId, el.dataset.option);
    else if (el.dataset.action === 'predict-skip') skipPrediction(cardId);
    else if (el.dataset.action === 'predict-apply') {
      const card = PREDICTIONS.find((c) => c.id === cardId);
      if (card && card.apply) actions.set(card.apply.key, card.apply.value);
    }
  });

  $('tab-dissect').addEventListener('click', () => setTab('dissect'));
  $('tab-compare').addEventListener('click', () => setTab('compare'));

  document.addEventListener('keydown', (event) => {
    const tag = event.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target.isContentEditable;
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) nextStage();
      else stepForward();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepBack();
    } else if (event.key === ' ') {
      if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') return;
      event.preventDefault();
      togglePlay();
    } else if (event.key === 'Home') {
      event.preventDefault();
      resetSteps();
    }
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      state.progress = await getProgress();
      renderPredict();
    } catch {
      /* 刷新失败时保留现有状态 */
    }
  });
}

// ---------- 启动 ----------

async function init() {
  const params = new URLSearchParams(location.search);
  const wantMode = params.get('mode');
  const wantStage = params.get('stage');
  const wantTab = params.get('tab');

  try {
    state.data = await loadData();
  } catch (err) {
    setHtml(
      $('panel'),
      html`<div class="callout callout--bad"><p>读取第一课数据失败：${err.message}</p><p>确认本地服务正在运行：<code>python3 scripts/serve.py</code>，然后刷新页面。</p></div>`,
    );
    return;
  }

  state.cfg.input = state.data.env.task.goal;
  state.lmInput = state.cfg.input;
  if (MODES.some((m) => m.id === wantMode)) state.cfg.mode = wantMode;

  try {
    state.progress = await getProgress();
  } catch {
    state.progress = { predictions: [] };
  }

  compute({ reset: true });
  bind();
  buildControls();
  setTab(wantTab === 'compare' ? 'compare' : 'dissect');
  if (wantStage) {
    const idx = state.trace.findIndex((e) => e.stage === wantStage);
    if (idx >= 0) state.step = idx;
  }
  render();
}

init();
