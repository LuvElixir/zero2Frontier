// 上下文计数模型：给定一段上下文，返回「语料里这段上下文后面通常跟什么」。
//
// 做法：在语料里找与当前上下文尾部相同的最长片段，统计它后面跟的下一个 token。
// 找不到更长的就退一步（更短的上下文），退到 0 就是一元分布。
//
// 这是真实计算，不是模拟：分布完全由语料决定，可以逐条核对。
// 它不是 Transformer——它只能看最近 window 个 token，这正是第一课要你亲眼看到的东西。

export function buildModel(sequences, vocab, { maxOrder = 40 } = {}) {
  const table = new Map();
  const unigram = new Map();

  for (let e = 0; e < sequences.length; e += 1) {
    const seq = sequences[e];
    for (let p = 0; p < seq.length; p += 1) {
      const next = seq[p];
      unigram.set(next, (unigram.get(next) || 0) + 1);
      const maxL = Math.min(maxOrder, p);
      for (let L = 1; L <= maxL; L += 1) {
        const key = seq.slice(p - L, p).join(',');
        let row = table.get(key);
        if (!row) {
          row = { counts: new Map(), hits: [] };
          table.set(key, row);
        }
        row.counts.set(next, (row.counts.get(next) || 0) + 1);
        row.hits.push(e * 100000 + p);
      }
    }
  }

  const { tokens } = vocab;

  function result(matched, row, contextIds) {
    const counts = {};
    const probs = [];
    let total = 0;
    for (const [id, count] of row.counts) {
      counts[tokens[id]] = count;
      probs.push({ id, token: tokens[id], count, p: 0 });
      total += count;
    }
    for (const c of probs) c.p = c.count / total;
    probs.sort((a, b) => b.count - a.count || a.id - b.id);
    const hits = row.hits.map((h) => ({ entry: Math.floor(h / 100000), pos: h % 100000 }));
    return {
      matched,
      contextIds,
      counts,
      total,
      probs,
      hits,
      level: matched > 0 ? 'longest' : 'unigram',
    };
  }

  return {
    maxOrder,
    size: table.size,
    unigramTotal: [...unigram.values()].reduce((a, b) => a + b, 0),
    /** contextIds: 当前全部 token；windowSize: 模型最多能回看多少个 token。 */
    next(contextIds, windowSize = maxOrder) {
      const limit = Math.max(0, Math.min(maxOrder, windowSize, contextIds.length));
      for (let L = limit; L >= 1; L -= 1) {
        const tail = contextIds.slice(contextIds.length - L);
        const row = table.get(tail.join(','));
        if (row) return result(L, row, tail);
      }
      return result(0, { counts: unigram, hits: [] }, []);
    },
  };
}
