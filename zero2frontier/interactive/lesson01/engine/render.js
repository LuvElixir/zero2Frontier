// 把结构化消息渲染成一段文本。
// 语料和实时提示共用这同一个函数——这是「唯一真相源」：模型学到的格式与它实际看到的格式不可能不一致。

/** messages: [{role: 'system'|'user'|'assistant'|'tool', content, name?}] */
export function renderMessages(messages) {
  let s = '';
  for (const m of messages) {
    if (m.role === 'system') s += `系统：${m.content}\n`;
    else if (m.role === 'user') s += `用户：${m.content}\n`;
    else if (m.role === 'assistant') s += `助手：${m.content}\n`;
    else if (m.role === 'tool') s += `工具：${m.name} → ${m.content}\n`;
  }
  return s;
}

/** 提示 = 系统块（可选）+ 历史块（可选）+ 当前用户块 + 助手标记。模型从这里开始生成。 */
export function renderDialogue({ system, history, user }) {
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  const hist = Array.isArray(history) ? history : [];
  for (const turn of hist) {
    msgs.push({ role: 'user', content: turn.user });
    msgs.push({ role: 'assistant', content: turn.assistant });
  }
  msgs.push({ role: 'user', content: user });
  return renderMessages(msgs) + '助手：';
}

/** 完整语料条目 = 提示 + 答复。 */
export function renderFull({ system, history, user, assistant }) {
  return renderDialogue({ system, history, user }) + assistant;
}

/** 提示的分段信息，供界面按来源上色。 */
export function segmentsOf({ system, history, user }) {
  const segs = [];
  if (system) segs.push({ role: 'system', text: `系统：${system}\n` });
  const hist = Array.isArray(history) ? history : [];
  for (const turn of hist) {
    segs.push({ role: 'history-user', text: `用户：${turn.user}\n` });
    segs.push({ role: 'history-assistant', text: `助手：${turn.assistant}\n` });
  }
  segs.push({ role: 'user', text: `用户：${user}\n` });
  segs.push({ role: 'marker', text: '助手：' });
  return segs;
}
