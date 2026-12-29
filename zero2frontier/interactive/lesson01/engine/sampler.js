// 采样：把「下一 token 的概率分布」变成「一个被选中的 token」。
//
// 顺序与真实推理引擎一致：概率 → 温度 → top-k → top-p → 重新归一化 → 按随机数抽取。
// 温度作用在 logits 上。这里没有 logits，所以用 log(p) 当作 logits——
// 这样 temperature=1 时分布不变，公式与真实系统完全一致。

export function normalize(items) {
  const s = items.reduce((a, c) => a + c.p, 0);
  return items.map((c) => ({ ...c, p: s > 0 ? c.p / s : 0 }));
}

/** 温度：p' ∝ p^(1/T)。T>1 更平，T<1 更尖。 */
export function applyTemperature(items, T) {
  const logits = items.map((c) => Math.log(c.p) / T);
  const m = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - m));
  const s = exps.reduce((a, b) => a + b, 0);
  return items.map((c, i) => ({ ...c, p: exps[i] / s }));
}

/** top-k：只保留概率最高的 k 个。k<=0 表示不限制。 */
export function topK(items, k) {
  const sorted = [...items].sort((a, b) => b.p - a.p);
  const kept = !k || k >= sorted.length ? sorted : sorted.slice(0, k);
  return normalize(kept);
}

/** top-p（nucleus）：保留累积概率首次达到 p 的最小集合。p>=1 表示不限制。 */
export function topP(items, p) {
  const sorted = [...items].sort((a, b) => b.p - a.p);
  if (p >= 1) return normalize(sorted);
  const kept = [];
  let cum = 0;
  for (const c of sorted) {
    kept.push(c);
    cum += c.p;
    if (cum >= p - 1e-9) break;
  }
  return normalize(kept);
}

/** 按随机数 u 在归一化分布里抽取一项，并返回 u 落入的区间（供界面展示）。 */
export function sampleFrom(items, u) {
  let cum = 0;
  for (let i = 0; i < items.length; i += 1) {
    const lo = cum;
    cum += items[i].p;
    if (u < cum || i === items.length - 1) {
      return { item: items[i], id: items[i].id, index: i, interval: [lo, cum] };
    }
  }
  const last = items[items.length - 1];
  return { item: last, id: last.id, index: items.length - 1, interval: [0, 1] };
}

/** 可复现的伪随机数发生器（mulberry32）。同一个种子永远给出同一串数。 */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 完整的一次采样决策。
 * candidates: [{id, token, count, p}]（已归一化）
 * opts: {temperature, topK, topP, sampling, u}
 */
export function sampleToken(candidates, opts) {
  const raw = normalize(candidates.map((c) => ({ ...c })));
  const greedy = !opts.sampling || !(opts.temperature > 0);
  if (greedy) {
    const best = raw.reduce((a, b) => (b.p > a.p ? b : a));
    return {
      greedy: true,
      raw,
      tempered: raw,
      afterTopK: raw,
      afterTopP: [best],
      chosen: best,
      u: null,
      interval: [0, 1],
    };
  }
  const tempered = applyTemperature(raw, opts.temperature);
  const afterTopK = topK(tempered, opts.topK);
  const afterTopP = topP(afterTopK, opts.topP);
  const pick = sampleFrom(afterTopP, opts.u);
  return {
    greedy: false,
    raw,
    tempered,
    afterTopK,
    afterTopP,
    chosen: pick.item,
    u: opts.u,
    interval: pick.interval,
  };
}
