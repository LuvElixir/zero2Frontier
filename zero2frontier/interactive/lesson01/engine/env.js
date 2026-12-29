// Agent 面对的环境：一个只存在于内存里的小仓库。
// 工具是真实执行的：list_files 真的遍历文件表，read_file 真的返回字符串，calc 真的做算术。
// 「故障注入」是为了让你看到系统如何失败与恢复——它们是刻意制造的真实失败，不是假动画。

const UNIT_RE = /(\d+)\s*(?:个|把|本)/g;

/** 从文本里提取「N 个 / N 把 / N 本」这样的数量。 */
export function extractCounts(text) {
  return [...String(text).matchAll(UNIT_RE)].map((m) => Number(m[1]));
}

function evalExpr(src) {
  let pos = 0;
  const s = src;
  const skip = () => {
    while (pos < s.length && /\s/.test(s[pos])) pos += 1;
  };
  function parseExpr() {
    let v = parseTerm();
    for (;;) {
      skip();
      const c = s[pos];
      if (c === '+' || c === '-') {
        pos += 1;
        const r = parseTerm();
        v = c === '+' ? v + r : v - r;
      } else return v;
    }
  }
  function parseTerm() {
    let v = parseFactor();
    for (;;) {
      skip();
      const c = s[pos];
      if (c === '*' || c === '/') {
        pos += 1;
        const r = parseFactor();
        if (c === '/' && r === 0) throw new Error('除以零');
        v = c === '*' ? v * r : v / r;
      } else return v;
    }
  }
  function parseFactor() {
    skip();
    if (s[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (s[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (s[pos] === '(') {
      pos += 1;
      const v = parseExpr();
      skip();
      if (s[pos] !== ')') throw new Error('括号不匹配');
      pos += 1;
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(s.slice(pos));
    if (!m) throw new Error('语法错误');
    pos += m[0].length;
    return Number(m[0]);
  }
  const value = parseExpr();
  skip();
  if (pos !== s.length) throw new Error('多余的字符');
  return value;
}

export function createEnv(spec, faults = {}) {
  const files = { ...spec.files };
  let readCalls = 0;

  function listFiles({ dir } = {}) {
    if (typeof dir !== 'string' || dir === '') return { ok: false, error: '参数 dir 不能为空' };
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    const names = Object.keys(files).filter(
      (p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'),
    );
    if (names.length === 0) return { ok: false, error: `目录不存在或为空：${dir}` };
    return { ok: true, result: names };
  }

  function readFile({ path } = {}) {
    readCalls += 1;
    if (faults.readFailOnce && readCalls === 1) {
      return { ok: false, error: 'EIO：读取失败（注入的故障，只发生一次）' };
    }
    if (typeof path !== 'string' || !(path in files)) return { ok: false, error: `文件不存在：${path}` };
    let content = files[path];
    if (faults.corruptData && path.endsWith('零件箱.txt')) {
      content = content.replace(/\d+/, '???');
    }
    return { ok: true, result: content };
  }

  function calc({ expr } = {}) {
    if (typeof expr !== 'string' || expr.trim() === '' || !/^[0-9+\-*/().\s]+$/.test(expr)) {
      return { ok: false, error: '表达式只允许数字、四则运算与括号' };
    }
    try {
      return { ok: true, result: evalExpr(expr) };
    } catch (err) {
      return { ok: false, error: `无法计算：${err.message}` };
    }
  }

  const impl = { list_files: listFiles, read_file: readFile, calc };

  return {
    spec,
    call(name, args) {
      const fn = impl[name];
      if (!fn) return { ok: false, error: `没有这个工具：${name}` };
      return fn(args ?? {});
    },
    snapshot() {
      return { files: Object.keys(files) };
    },
  };
}
