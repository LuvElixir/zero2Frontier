// 静态站点版的接口层：没有本地服务，课程数据直接从 data/ 读，进度存在浏览器 localStorage 里。
// 由 scripts/build_site.py 复制到 site/js/lib/api.js，替换 interactive/js/lib/api.js。
// 语义与 scripts/serve.py 保持一致：同样的文件白名单、同样的字段白名单、同样的合并规则。

const DATA_BASE = new URL('../../data/', import.meta.url);
const STORE_KEY = 'zero2frontier:progress:v1';

const FILE_WHITELIST = new Set([
  'curriculum/knowledge-graph.json',
  'curriculum/priorities.md',
  'curriculum/roadmap.md',
  'learner/progress.json',
  'learner/mastery.json',
  'learner/questions.json',
]);

const PROGRESS_FIELDS = new Set(['current', 'prediction', 'unit', 'session', 'nextStep']);

async function request(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res;
}

function dataUrl(path) {
  if (!FILE_WHITELIST.has(path)) throw new Error(`不在白名单内：${path}`);
  return new URL(path, DATA_BASE);
}

/** 读取白名单里的课程 / 学习者文件。 */
export async function getJSON(path) {
  const res = await request(dataUrl(path));
  return res.json();
}

export async function getText(path) {
  const res = await request(dataUrl(path));
  return res.text();
}

let snapshot = null;

async function baseProgress() {
  if (!snapshot) snapshot = await getJSON('learner/progress.json');
  return JSON.parse(JSON.stringify(snapshot));
}

function readStore() {
  try {
    const text = window.localStorage.getItem(STORE_KEY);
    const saved = text ? JSON.parse(text) : null;
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

function writeStore(progress) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    // 隐私模式或存储已满：本次会话内仍然可用，只是不落盘。
    return false;
  }
}

export async function getProgress() {
  const base = await baseProgress();
  const saved = readStore();
  return saved ? { ...base, ...saved } : base;
}

function upsert(items, item) {
  const i = items.findIndex((x) => x && x.id === item.id);
  if (i >= 0) items[i] = { ...items[i], ...item };
  else items.push(item);
}

/** 先整体校验，再整体应用：任何一处不合法，这次写入就完全不发生。 */
function applyPatch(progress, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('请求体必须是对象');
  }
  const unknown = Object.keys(patch).filter((k) => !PROGRESS_FIELDS.has(k));
  if (unknown.length) throw new Error(`不支持的字段：${unknown.join('、')}`);

  if ('current' in patch) {
    const cur = patch.current;
    if (!cur || typeof cur.unitId !== 'string' || typeof cur.stage !== 'string') {
      throw new Error('current 需要字符串 unitId 与 stage');
    }
    progress.current = cur;
  }
  if ('prediction' in patch) {
    const pred = patch.prediction;
    if (!pred || typeof pred.id !== 'string' || !pred.id) throw new Error('prediction 需要非空字符串 id');
    upsert((progress.predictions ??= []), pred);
  }
  if ('unit' in patch) {
    const unit = patch.unit;
    if (!unit || typeof unit.id !== 'string' || !unit.id) throw new Error('unit 需要非空字符串 id');
    upsert((progress.units ??= []), unit);
  }
  if ('session' in patch) {
    const sess = patch.session;
    if (!sess || typeof sess.date !== 'string' || typeof sess.what !== 'string') {
      throw new Error('session 需要字符串 date 与 what');
    }
    const sessions = (progress.sessions ??= []);
    if (!sessions.some((s) => s && s.date === sess.date && s.what === sess.what)) sessions.push(sess);
  }
  if ('nextStep' in patch) {
    if (typeof patch.nextStep !== 'string') throw new Error('nextStep 需要字符串');
    progress.nextStep = patch.nextStep;
  }
}

/** 只提交约定好的字段：current / prediction / unit / session / nextStep。写进 localStorage，不写任何服务器。 */
export async function patchProgress(patch) {
  const progress = await getProgress();
  applyPatch(progress, patch);
  progress.updated = new Date().toISOString();
  writeStore(progress);
  return progress;
}
