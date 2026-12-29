// 与本地服务（scripts/serve.py）通信。服务只监听 127.0.0.1。

async function request(url, options) {
  const res = await fetch(url, { cache: 'no-store', ...options });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${options?.method || 'GET'} ${url} → ${res.status} ${text.trim()}`);
  }
  return res;
}

/** 读取白名单里的课程 / 学习者文件。 */
export async function getJSON(path) {
  const res = await request(`/api/file?path=${encodeURIComponent(path)}`);
  return res.json();
}

export async function getText(path) {
  const res = await request(`/api/file?path=${encodeURIComponent(path)}`);
  return res.text();
}

export async function getProgress() {
  const res = await request('/api/progress');
  return res.json();
}

/** 只提交约定好的字段：current / prediction / unit / session / nextStep。 */
export async function patchProgress(patch) {
  const res = await request('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  return data.progress;
}
