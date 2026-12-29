// 字符级分词器。
// 真实系统用 BPE 之类的子词分词；这里每个字符一个 token，是为了让每个 token 都能被肉眼核对。
// Track 4 会从零实现真正的 BPE。

export const EOS = '<eos>';
export const UNK = '<unk>';
export const EOS_ID = 0;
export const UNK_ID = 1;

/** 从一组文本构建词表：特殊 token 在前，其余字符按码点排序（保证可复现）。 */
export function buildVocab(texts) {
  const set = new Set();
  for (const text of texts) {
    for (const ch of text) set.add(ch);
  }
  const chars = [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tokens = [EOS, UNK, ...chars];
  const idOf = new Map(tokens.map((t, i) => [t, i]));
  return { tokens, idOf };
}

/** 文本 → token id 序列。词表外的字符变成 <unk>。 */
export function encode(text, vocab) {
  const out = [];
  for (const ch of text) out.push(vocab.idOf.has(ch) ? vocab.idOf.get(ch) : UNK_ID);
  return out;
}

/** token id 序列 → 文本。特殊 token 不出现在文本里。 */
export function decode(ids, vocab) {
  let s = '';
  for (const id of ids) {
    if (id === EOS_ID || id === UNK_ID) continue;
    s += vocab.tokens[id] ?? '';
  }
  return s;
}
