// 三种模式对照：同一个模型、同一个任务、同一套参数，只换 Harness。

import { html } from '../../js/lib/dom.js';
import { MODES } from './config.js';
import { run } from './lab.js';
import { statusLabel, verifiedLabel } from './panels.js';

const ROWS = [
  ['answer', '答复'],
  ['status', '结束状态'],
  ['verified', '验证'],
  ['steps', '发给模型的次数'],
  ['toolCalls', '工具调用'],
  ['tokens', '累计 token'],
];

export function compareRuns(state) {
  const task = state.data.env.task.goal;
  const base = { ...state.cfg, input: task, history: false };
  return Object.fromEntries(MODES.map((m) => [m.id, run({ ...base, mode: m.id }, state.data)]));
}

const cellValue = (result, row) => {
  if (row === 'answer') return result.answer || '（没有交付答复）';
  if (row === 'status') return statusLabel(result.status);
  if (row === 'verified') return verifiedLabel(result.verified);
  if (row === 'steps') return String(result.steps);
  if (row === 'toolCalls') return String(result.toolCalls);
  return String(result.tokensTotal);
};

export function renderCompare(state) {
  const runs = compareRuns(state);
  return html`
    <div class="compare-wrap">
      <table class="compare" data-testid="compare-table">
        <thead>
          <tr>
            <th></th>
            ${MODES.map((m) => html`<th>${m.label}<small>${m.note}</small></th>`)}
          </tr>
        </thead>
        <tbody>
          ${ROWS.map(
            ([row, label]) => html`
              <tr>
                <th>${label}</th>
                ${MODES.map(
                  (m) => html`<td data-testid="compare-cell" data-mode="${m.id}" data-row="${row}">${cellValue(runs[m.id].result, row)}</td>`,
                )}
              </tr>
            `,
          )}
        </tbody>
      </table>
    </div>
    <p class="note">
      三列用的是同一个模型、同一份语料、同一个任务和同一套参数，差别全部来自 Harness：工具、循环、验证、终止条件。
    </p>
    <p class="note">
      性质：工具执行、上下文增长、token 计数、验证、终止条件都是真实执行；Agent 模式里「模型决定调用哪个工具、何时回答」由透明规则代替（概念模拟）。
    </p>
  `;
}
