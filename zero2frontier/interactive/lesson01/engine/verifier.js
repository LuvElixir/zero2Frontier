// 验证器：独立复算「正确答案应该是什么」，再和答复里的数字比对。
//
// 关键点：它不经过工具，直接读源数据（env.files），并且用和策略不同的实现来数数。
// 验证器发现问题 ≠ 系统能修复问题——第一课的故障注入实验会让你亲眼看到这条界线。

export function expectedTotal(envSpec) {
  let total = 0;
  for (const content of Object.values(envSpec.files)) {
    for (const line of String(content).split('\n')) {
      const m = /(\d+)/.exec(line);
      if (m) total += Number(m[1]);
    }
  }
  return total;
}

export function verifyAnswer(answer, envSpec) {
  const expected = expectedTotal(envSpec);
  const m = /(\d+)\s*件/.exec(answer) || /(\d+)/.exec(answer);
  const found = m ? Number(m[1]) : null;
  const pass = found !== null && found === expected;
  let reason;
  if (pass) reason = `答复里的数量 ${found} 与独立复算一致。`;
  else if (found === null) reason = '答复里没有数量，无法确认。';
  else reason = `答复里的数量 ${found} 与独立复算 ${expected} 不一致。`;
  return { applicable: true, pass, expected, found, reason };
}

export function isTask(input, envSpec) {
  return input === envSpec.task.goal;
}
