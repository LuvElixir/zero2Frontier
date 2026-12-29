// 从语料构建「词表 + 上下文计数模型」，并按语料对象缓存。
// 语料一变，模型就变——这是第一课里「模型的知识 = 语料」可以被亲眼验证的原因。

import { buildVocab, encode, EOS_ID } from './tokenizer.js';
import { renderFull } from './render.js';
import { buildModel } from './contextmodel.js';

const cache = new WeakMap();

export function getModel(corpus, maxOrder = 40) {
  const hit = cache.get(corpus);
  if (hit) return hit;

  const texts = corpus.entries.map((e) =>
    renderFull({
      system: e.system ? corpus.systems[e.system] : null,
      history: e.history ? corpus.history : [],
      user: e.user,
      assistant: e.assistant,
    }),
  );
  const vocab = buildVocab(texts);
  const sequences = texts.map((t) => [...encode(t, vocab), EOS_ID]);
  const model = buildModel(sequences, vocab, { maxOrder });
  const built = { vocab, model, texts, entries: corpus.entries };
  cache.set(corpus, built);
  return built;
}
