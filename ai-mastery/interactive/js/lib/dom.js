// 极小的 DOM 工具：带自动转义的 HTML 模板 + 常用格式化。
// 没有依赖，没有构建步骤；所有插值默认转义，只有 raw() 包过的内容才当作 HTML。

const RAW = Symbol('raw');

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export const raw = (value) => ({ [RAW]: true, value: String(value ?? '') });

const piece = (value) => {
  if (Array.isArray(value)) return value.map(piece).join('');
  if (value && value[RAW]) return value.value;
  return esc(value ?? '');
};

/** html`<p>${userText}</p>` → raw 对象；插值自动转义，嵌套的 html`` / raw() 原样嵌入。 */
export const html = (strings, ...values) => {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) {
    out += piece(values[i]) + strings[i + 1];
  }
  return raw(out);
};

export const toHtml = (value) => (value && value[RAW] ? value.value : esc(value ?? ''));

/** 把一组 html`` 片段拼成一个片段。 */
export const join = (pieces) => raw(pieces.map((p) => toHtml(p)).join(''));

export const setHtml = (el, tpl) => {
  el.innerHTML = toHtml(tpl);
};

export const pct = (p, digits = 1) => `${(p * 100).toFixed(digits)}%`;

export const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));

export const debounce = (fn, ms) => {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
};

/** 把 JSON 渲染成带轻微高亮的 HTML（键名弱化、数字与布尔加粗）。 */
export const jsonHtml = (value) => {
  const text = JSON.stringify(value, null, 2) ?? 'null';
  const escaped = esc(text);
  return raw(
    escaped.replace(
      /(&quot;(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\&])*&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (match, str, colon, lit, number) => {
        if (str) return colon ? `<span class="k">${str}</span>${colon}` : `<span class="s">${str}</span>`;
        if (lit) return `<span class="n">${lit}</span>`;
        if (number) return `<span class="n">${number}</span>`;
        return match;
      },
    ),
  );
};
