// 教学策略：Agent 模式下「模型决定做什么」由这里的透明规则代替。
//
// 这是本课明确标注的模拟部分。真实系统里这一步由模型生成；
// 这里用规则，是为了让每一个决策都能被追溯到一条你能读懂的规则，而不是黑盒。
// 规则本身是真实执行的：改工具开关、改步数、注入故障，行为都会跟着变。

import { extractCounts } from './env.js';

export const RULES = [
  { id: 'R1', when: '还不知道仓库里有哪些文件', then: '调用 list_files 列出目录' },
  { id: 'R2', when: '有文件还没读过', then: '调用 read_file 读取下一个文件' },
  { id: 'R2b', when: '上一次读取失败', then: '重试同一个文件（最多两次）' },
  { id: 'R3', when: '所有文件都读完了，还没有总数', then: '调用 calc 求和' },
  { id: 'R4', when: '拿到了总数', then: '给出答复' },
  { id: 'R5', when: '答复已给出，且有终止条件', then: '结束任务（由 Harness 执行）' },
  { id: 'R6', when: '答复已给出，但没有终止条件', then: '继续循环（重复调用 calc）' },
  { id: 'R7', when: '验证不通过', then: '重新读取所有文件再算一次' },
  { id: 'R8', when: '需要的工具被禁用，或文件两次读取失败', then: '如实报告无法完成' },
  { id: 'R9', when: '只有一次工具调用的机会（模型+工具模式）', then: '拿到文件名单后直接答复' },
];

const CN = ['零', '一', '两', '三', '四', '五', '六', '七', '八', '九'];
const cn = (n) => (n >= 0 && n < CN.length ? CN[n] : String(n));

export function initialState() {
  return {
    listed: false,
    files: [],
    contents: {},
    readFails: {},
    sum: null,
    sumExpr: null,
    answered: false,
    verifyFails: 0,
    recheck: false,
    toolCallsMade: 0,
    badJsonUsed: false,
  };
}

/** 验证失败后调用：清空已读内容与总数，重新清点。 */
export function resetForRecheck(state) {
  state.contents = {};
  state.readFails = {};
  state.sum = null;
  state.sumExpr = null;
  state.answered = false;
  state.recheck = true;
}

export function decide(state, cfg, envSpec) {
  const tools = cfg.tools || {};
  const tool = (rule, name, args) => ({ kind: 'tool', rule, name, args });
  const fail = (rule, reason) => ({ kind: 'fail', rule, reason });

  if (cfg.mode === 'tools' && state.toolCallsMade >= 1) {
    return {
      kind: 'answer',
      rule: 'R9',
      text: `仓库里有${cn(state.files.length)}个箱子，但数量需要读取文件后才能确定。`,
    };
  }

  if (!state.listed) {
    if (!tools.list_files) return fail('R8', '没有 list_files 工具，无法知道仓库里有哪些文件。');
    return tool('R1', 'list_files', { dir: envSpec.root });
  }

  const pending = state.files.filter((p) => !(p in state.contents) && (state.readFails[p] || 0) < 2);
  if (pending.length > 0) {
    if (!tools.read_file) return fail('R8', '没有 read_file 工具，无法读取箱子里的数量。');
    const path = pending[0];
    const retried = (state.readFails[path] || 0) > 0;
    const rule = state.recheck ? 'R7' : retried ? 'R2b' : 'R2';
    return tool(rule, 'read_file', { path });
  }

  const unreadable = state.files.filter((p) => !(p in state.contents));
  if (unreadable.length > 0) {
    return fail('R8', `文件两次读取失败：${unreadable.join('、')}。`);
  }

  if (state.sum === null) {
    if (!tools.calc) return fail('R8', '没有 calc 工具，无法可靠求和。');
    const nums = state.files.flatMap((p) => extractCounts(state.contents[p]));
    return tool('R3', 'calc', { expr: nums.join('+') });
  }

  if (!state.answered) {
    return {
      kind: 'answer',
      rule: 'R4',
      text: envSpec.task.answerTemplate.replace('{n}', String(state.sum)),
    };
  }

  // 答复已给出：Harness 若有终止条件就在这里结束（R5）；没有的话继续循环（R6）。
  return tool('R6', 'calc', { expr: state.sumExpr });
}
