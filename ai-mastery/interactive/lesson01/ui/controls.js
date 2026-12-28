// 左侧控制面板：所有控件都直接改写引擎的配置，没有「假开关」。
// 每个控件都有 data-key / data-tool / data-fault，值就是 runExperiment 的 cfg 字段。

import { html } from '../../js/lib/dom.js';
import { EXAMPLES } from './config.js';

const seg = (key, options, testidPrefix) => html`
  <div class="seg" role="group">
    ${options.map(
      ([value, label]) => html`
        <button type="button" data-key="${key}" data-value="${value}" data-testid="${testidPrefix}-${value}" aria-pressed="false">
          ${label}
        </button>
      `,
    )}
  </div>
`;

const onOff = (key, prefix) => seg(key, [['on', '开'], ['off', '关']], prefix);

const range = (key, testid, { min, max, step }) => html`
  <input id="${testid}" type="range" min="${min}" max="${max}" step="${step}" data-testid="${testid}" data-key="${key}" />
`;

const number = (key, testid, { min, max }) => html`
  <input id="${testid}" type="number" min="${min}" max="${max}" step="1" data-testid="${testid}" data-key="${key}" />
`;

const systemField = () => html`
  <div class="field">
    <span class="field-label">系统提示词</span>
    ${seg('system', [['A', 'A'], ['B', 'B'], ['none', '关']], 'system')}
    <p class="note" data-readout="system"></p>
  </div>
`;

function lmControls() {
  return html`
    <section>
      <h3>输入</h3>
      <div class="field">
        <label class="field-label" for="input-text">你发给 AI 的一句话</label>
        <textarea id="input-text" data-testid="input-text" data-key="input" rows="2" spellcheck="false"></textarea>
        <div class="examples">
          ${EXAMPLES.map(
            (e) => html`
              <button type="button" class="example" data-testid="example" data-action="example" data-text="${e.text}">
                ${e.text}${e.hint ? html`<span class="muted"> · ${e.hint}</span>` : ''}
              </button>
            `,
          )}
        </div>
      </div>
    </section>

    <section>
      <h3>上下文</h3>
      ${systemField()}
      <div class="field">
        <span class="field-label">历史对话</span>
        ${onOff('history', 'history')}
      </div>
      <div class="field">
        <label class="field-label" for="window-slider">上下文窗口 <span class="field-value" data-readout="window"></span></label>
        ${range('window', 'window-slider', { min: 1, max: 40, step: 1 })}
      </div>
    </section>

    <section>
      <h3>采样</h3>
      <div class="field">
        <span class="field-label">随机采样</span>
        ${onOff('sampling', 'sampling')}
      </div>
      <div class="field">
        <label class="field-label" for="temperature-slider">温度 <span class="field-value" data-readout="temperature"></span></label>
        ${range('temperature', 'temperature-slider', { min: 0, max: 2, step: 0.1 })}
      </div>
      <div class="field">
        <label class="field-label" for="seed-input">随机种子</label>
        <div class="seed-row">
          ${number('seed', 'seed-input', { min: 1, max: 999999 })}
          <button type="button" class="btn" data-action="seed-next" data-testid="seed-next">换一个</button>
        </div>
      </div>
      <details>
        <summary>更多参数</summary>
        <div class="details-body">
          <div class="field">
            <label class="field-label" for="topk-slider">top-k <span class="field-value" data-readout="topK"></span></label>
            ${range('topK', 'topk-slider', { min: 0, max: 10, step: 1 })}
          </div>
          <div class="field">
            <label class="field-label" for="topp-slider">top-p <span class="field-value" data-readout="topP"></span></label>
            ${range('topP', 'topp-slider', { min: 0.1, max: 1, step: 0.05 })}
          </div>
          <div class="field">
            <label class="field-label" for="stop-input">停止序列</label>
            <input id="stop-input" type="text" data-testid="stop-input" data-key="stop" spellcheck="false" />
            <p class="note">看到这几个字就停。留空则不设。</p>
          </div>
          <div class="field">
            <label class="field-label" for="maxtokens-input">最多生成 token</label>
            ${number('maxTokens', 'maxtokens-input', { min: 1, max: 64 })}
          </div>
        </div>
      </details>
    </section>

    <section>
      <h3>故障注入</h3>
      <label class="check"><input type="checkbox" data-testid="fault-network" data-key="faultNetworkOnce" /> 第一次请求遇到网络错误</label>
      <div class="field" style="margin-top: 10px">
        <label class="field-label" for="context-limit">服务端上下文上限</label>
        ${number('contextLimit', 'context-limit', { min: 1, max: 1000000 })}
        <p class="note">调得比提示的 token 数还小，看请求会怎样。</p>
      </div>
    </section>
  `;
}

function agentControls(cfg, data) {
  const env = data.env;
  const isAgent = cfg.mode === 'agent';
  const files = Object.entries(env.files).map(
    ([path, content]) => html`<p class="mono" style="font-size: 0.75rem">${path}<br />${content}</p>`,
  );
  const tools = Object.entries(env.tools).map(
    ([name, t]) => html`
      <label class="check">
        <input type="checkbox" data-testid="tool-${name}" data-tool="${name}" />
        <span><span class="mono">${name}</span> <span class="muted">${t.desc}</span></span>
      </label>
    `,
  );

  return html`
    <section>
      <h3>任务</h3>
      <div class="task-card" data-testid="input-locked">
        <p class="task-goal">${env.task.goal}</p>
        <p class="note">成功标准：${env.task.success}</p>
      </div>
      <details>
        <summary>看看环境里有什么</summary>
        <div class="details-body">${files}</div>
      </details>
    </section>

    <section>
      <h3>上下文</h3>
      ${systemField()}
    </section>

    <section>
      <h3>Harness</h3>
      <div class="field">
        <span class="field-label">工具</span>
        ${tools}
      </div>
      <div class="field">
        <span class="field-label">验证器</span>
        ${onOff('verifier', 'verifier')}
      </div>
      ${isAgent
        ? html`
            <div class="field">
              <span class="field-label">终止条件</span>
              ${onOff('stopCondition', 'stop')}
            </div>
            <div class="field">
              <label class="field-label" for="maxsteps-input">步数预算</label>
              ${number('maxSteps', 'maxsteps-input', { min: 1, max: cfg.hardCap })}
            </div>
          `
        : html`<p class="note">「模型 + 工具」只允许一次工具调用，没有循环：终止条件与步数预算在这里不起作用。</p>`}
    </section>

    <section>
      <h3>故障注入</h3>
      <label class="check"><input type="checkbox" data-testid="fault-readfail" data-fault="readFailOnce" /> read_file 第一次读取失败</label>
      <label class="check"><input type="checkbox" data-testid="fault-corrupt" data-fault="corruptData" /> 零件箱.txt 的内容被持续损坏</label>
      <label class="check"><input type="checkbox" data-testid="fault-badjson" data-fault="badJsonOnce" /> 第一次工具调用的参数不是合法 JSON</label>
    </section>
  `;
}

export function renderControls(cfg, data) {
  return cfg.mode === 'lm' ? lmControls() : agentControls(cfg, data);
}

const parseSegValue = (value) => (value === 'on' ? true : value === 'off' ? false : value);

const sameSeg = (segValue, cfgValue) => parseSegValue(segValue) === cfgValue;

const readout = (key, cfg, data) => {
  if (key === 'system') {
    if (cfg.system === 'none') return '不发送系统提示词。';
    return `「${data.corpus.systems[cfg.system]}」`;
  }
  if (key === 'window') return `${cfg.window} token`;
  if (key === 'temperature') return cfg.temperature.toFixed(1);
  if (key === 'topK') return cfg.topK === 0 ? '不限' : String(cfg.topK);
  if (key === 'topP') return cfg.topP.toFixed(2);
  return '';
};

/** 把配置同步到控件上（不抢正在输入的焦点）。 */
export function syncControls(root, cfg, data) {
  root.querySelectorAll('[data-key]').forEach((el) => {
    const value = cfg[el.dataset.key];
    if (el.tagName === 'BUTTON') {
      el.setAttribute('aria-pressed', sameSeg(el.dataset.value, value) ? 'true' : 'false');
    } else if (el.type === 'checkbox') {
      el.checked = Boolean(value);
    } else if (document.activeElement !== el) {
      el.value = String(value);
    }
  });
  root.querySelectorAll('[data-tool]').forEach((el) => {
    el.checked = Boolean(cfg.tools[el.dataset.tool]);
  });
  root.querySelectorAll('[data-fault]').forEach((el) => {
    el.checked = Boolean(cfg.faults[el.dataset.fault]);
  });
  root.querySelectorAll('[data-readout]').forEach((el) => {
    el.textContent = readout(el.dataset.readout, cfg, data);
  });
}

/** 事件委托：input 处理滑块、输入框、复选框；click 处理分段按钮与示例。 */
export function bindControls(root, actions) {
  root.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset.key) {
      let value;
      if (el.type === 'checkbox') value = el.checked;
      else if (el.type === 'range' || el.type === 'number') {
        value = Number(el.value);
        if (!Number.isFinite(value)) return;
      } else value = el.value;
      actions.set(el.dataset.key, value);
      return;
    }
    if (el.dataset.tool) actions.setTool(el.dataset.tool, el.checked);
    else if (el.dataset.fault) actions.setFault(el.dataset.fault, el.checked);
  });

  root.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.dataset.key) {
      actions.set(btn.dataset.key, parseSegValue(btn.dataset.value));
    } else if (btn.dataset.action === 'example') {
      actions.set('input', btn.dataset.text);
    } else if (btn.dataset.action === 'seed-next') {
      actions.set('seed', Math.floor(Math.random() * 9999) + 1);
    }
  });
}

