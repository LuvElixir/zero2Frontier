"""学习中心与第一课界面的端到端测试（真实浏览器 + 真实服务）。

运行：python3 -m unittest discover -s tests -p 'test_ui.py'

- 服务以子进程启动，根目录是临时目录：interactive/ 软链到真实界面，
  curriculum/ 与 learner/ 是副本，所以测试不会改动真实的学习进度。
- 每个用例都检查浏览器控制台没有报错——包括 404 这类资源错误。
- 前两条用例是「反向测试」：故意制造控制台报错与横向溢出，确认检查本身会报警。
"""

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

REPO = Path(__file__).resolve().parents[1]
SERVE = REPO / "scripts" / "serve.py"

# 断言最多等 6 秒：页面没渲染出来时要快速失败，而不是让整套测试挂住。
expect.set_options(timeout=6000)

PROGRESS_FIXTURE = {
    "version": 1,
    "updated": "2026-12-29T00:30:00+08:00",
    "round": 1,
    "current": {
        "unitId": "lesson-01",
        "title": "当你向 AI 发送一句话，究竟发生了什么？",
        "mode": "lm",
        "stage": "output",
    },
    "units": [
        {
            "id": "lesson-01",
            "round": 1,
            "title": "当你向 AI 发送一句话，究竟发生了什么？",
            "status": "in-progress",
            "started": "2026-12-29",
            "completed": None,
            "evidence": [],
        }
    ],
    "sessions": [{"date": "2026-12-29", "what": "初始化", "artifacts": [], "next": "完成第一次观察"}],
    "predictions": [
        {
            "id": "p0",
            "unitId": "lesson-01",
            "question": "旧的预测（测试夹具）",
            "chosen": "a",
            "chosenLabel": "选项 A",
            "evidence": None,
            "matched": None,
        }
    ],
    # nextStep 用真实进度里的长文案：夹具文案太短，行宽判据就测不出「下一步」这段越界。
    "nextStep": "打开第一课 → 单步或播放走到「输出结果」→ 在预测卡上写下预测 1（把系统提示词切到「关」，输出会怎样？）",
}

TASK = "仓库里一共有多少件物品？"
WEATHER = "今天天气怎么样？"

# ---------- 设计约束（zero2Frontier 视觉） ----------

# 只认引号里的字面量：注释里提到这些名字不算，字体栈里出现才算。
BANNED_FONTS = re.compile(r"""['"](?:Inter|Roboto|Arial|Open Sans|Helvetica)['"]""")
# linear-gradient 里的 linear 后面紧跟连字符，不会被这条规则误伤。
BANNED_EASING = re.compile(r"(?<![\w-])(?:ease-in-out|linear)(?![\w-])")

FONT_FAMILIES = ["Fraunces", "Geist", "Geist Mono"]
GITHUB_URL = "https://github.com/LuvElixir"

# ---------- 可读性判据（章程 5.2：清晰层级、优秀中文排版、合理字号行距） ----------

MIN_FONT_PX = 13  # 字号下限：再小，中文笔画在 1440 屏上就开始糊。
MIN_CONTRAST = 4.5  # 对比度下限：WCAG AA 对普通文字的要求。
MAX_LINE_EM = 46  # 正文每行最多多少个汉字宽：中文排版舒适区间的上限。
MIN_LINE_HEIGHT = 1.5  # 正文行高下限（倍数）。

# 在页面里量每一处可见文字：字号、与实际背景的对比度、最长一行的宽度（em）、行高倍数。
# 背景按「从元素往上逐层叠到根」合成，所以半透明底（玻璃导航、播放岛）也按实际颜色算；
# 文字颜色乘上祖先链的 opacity，被禁用控件单独标出来（WCAG 不要求禁用控件达标）。
TEXT_METRICS_JS = r"""
() => {
  const parseColor = (c) => {
    const m = String(c).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const lin = (v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const chainOpacity = (el) => {
    let o = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
    return o;
  };
  const bgOf = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const c = parseColor(cs.backgroundColor);
      if (c && c.a > 0) layers.push({ r: c.r, g: c.g, b: c.b, a: c.a * parseFloat(cs.opacity) });
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
    return base;
  };
  const notRendered = (el) => {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
      if (parseFloat(cs.opacity) === 0) return true;
    }
    const r = el.getBoundingClientRect();
    return r.width <= 0 || r.height <= 0;
  };
  const inSvg = (el) => {
    for (let n = el; n; n = n.parentElement) {
      if (n.tagName && n.tagName.toLowerCase() === 'svg') return true;
    }
    return false;
  };
  const name = (el) => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const cls =
      typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\s+/).join('.')
        : '';
    return tag + id + cls;
  };
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'title', 'option']);
  const BLOCKISH = new Set(['block', 'flow-root', 'list-item']);
  const items = [];
  const describe = (el, cs, text, node, kind) => {
    const size = parseFloat(cs.fontSize);
    const bg = bgOf(el);
    const raw = parseColor(cs.color) || { r: 0, g: 0, b: 0, a: 1 };
    const fg = over({ r: raw.r, g: raw.g, b: raw.b, a: raw.a * chainOpacity(el) }, bg);
    let lineEm = 0;
    if (node && text.length >= 40) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) lineEm = Math.max(lineEm, r.width / size);
    }
    const lh = cs.lineHeight === 'normal' ? 1.2 : parseFloat(cs.lineHeight) / size;
    const tag = el.tagName.toLowerCase();
    items.push({
      sel: name(el) + kind,
      text: text.slice(0, 24),
      chars: text.length,
      size: Math.round(size * 100) / 100,
      contrast: Math.round(ratio(fg, bg) * 100) / 100,
      lineEm: Math.round(lineEm * 10) / 10,
      lineHeight: Math.round(lh * 100) / 100,
      prose: !kind && text.length >= 40 && BLOCKISH.has(cs.display) && !/^pre/.test(cs.whiteSpace) && !SKIP.has(tag),
      disabled: !!el.closest(':disabled, [aria-disabled="true"]'),
    });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
  }
  for (const node of nodes) {
    const el = node.parentElement;
    if (!el || SKIP.has(el.tagName.toLowerCase()) || inSvg(el) || notRendered(el)) continue;
    describe(el, getComputedStyle(el), node.nodeValue.trim(), node, '');
  }
  for (const el of document.body.querySelectorAll('*')) {
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag) || inSvg(el) || notRendered(el)) continue;
    for (const which of ['::before', '::after']) {
      const cs = getComputedStyle(el, which);
      const m = String(cs.content).match(/^"([\s\S]*)"$/);
      if (!m || !m[1].trim()) continue;
      describe(el, cs, m[1].trim(), null, which);
    }
    if (el.placeholder && el.placeholder.trim()) {
      describe(el, getComputedStyle(el, '::placeholder'), el.placeholder.trim(), null, '::placeholder');
    }
  }
  return items;
}
"""


def measure_views(page, base, full=True):
    """把学习中心与第一课的视图走一遍，返回 [(视图标签, 文字度量列表)]。

    full=False 时只走第一课语言模型模式的首尾两个阶段（窄屏抽查用）。
    预测卡的三种状态（待预测 / 已记录 / 已对照）都覆盖到：遇到待预测的卡就选第一个选项。
    """
    views = []

    def settle():
        # 入场动画会改 opacity，量到的是「半透明时的颜色」；等它播完再量。
        page.wait_for_function("() => document.getAnimations().length === 0", timeout=8000)

    def open_details():
        page.evaluate("() => { for (const d of document.querySelectorAll('details')) d.open = true; }")
        page.wait_for_timeout(60)

    def snap(label):
        settle()
        views.append((label, page.evaluate(TEXT_METRICS_JS)))

    page.goto(base + "/", wait_until="networkidle")
    for tab in ("overview", "map", "roadmap", "progress"):
        if tab != "overview":
            page.locator(f'[data-testid="tab-{tab}"]').click()
            page.wait_for_timeout(150)
        snap(f"首页/{tab}")

    for mode in (("lm", "tools", "agent") if full else ("lm",)):
        page.goto(f"{base}/lesson01/?mode={mode}", wait_until="networkidle")
        stages = page.evaluate(
            "() => [...document.querySelectorAll('[data-testid=\"rail-node\"]')].map((b) => b.dataset.stage)"
        )
        if not full:
            stages = stages[:1] + stages[-1:]
        for stage in stages:
            page.locator(f'[data-testid="rail-node"][data-stage="{stage}"]').click()
            open_details()
            option = page.locator('[data-testid="predict-option"]').first
            if option.count() and option.is_visible():
                option.click()
                page.wait_for_timeout(250)
                open_details()
            snap(f"第一课/{mode}/{stage}")

    page.goto(f"{base}/lesson01/?tab=compare", wait_until="networkidle")
    snap("第一课/对照")
    return views


def css_problems(css):
    """样式表里不允许出现的东西：被禁用的字体与线性 / 对称缓动。返回问题列表，空列表表示干净。"""
    problems = [f"被禁用的字体：{m.group(0)}" for m in BANNED_FONTS.finditer(css)]
    problems += [f"被禁用的缓动：{m.group(0)}" for m in BANNED_EASING.finditer(css)]
    return problems


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class UiTestBase(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="zero2frontier-ui-"))
        (cls.tmp / "curriculum").mkdir()
        (cls.tmp / "learner").mkdir()
        for name in ("knowledge-graph.json", "priorities.md", "roadmap.md"):
            shutil.copy2(REPO / "curriculum" / name, cls.tmp / "curriculum" / name)
        for name in ("mastery.json", "questions.json", "review-queue.json", "profile.md"):
            shutil.copy2(REPO / "learner" / name, cls.tmp / "learner" / name)
        os.symlink(REPO / "interactive", cls.tmp / "interactive")
        (cls.tmp / "learner" / "progress.json").write_text(
            json.dumps(PROGRESS_FIXTURE, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.server_log = open(cls.tmp / "server.log", "wb")
        cls.proc = subprocess.Popen(
            [sys.executable, str(SERVE), "--port", str(cls.port), "--root", str(cls.tmp)],
            stdout=cls.server_log,
            stderr=subprocess.STDOUT,
        )
        deadline = time.time() + 8
        while time.time() < deadline:
            if cls.proc.poll() is not None:
                cls.server_log.flush()
                raise RuntimeError("服务启动失败：\n" + (cls.tmp / "server.log").read_text("utf-8", "replace"))
            try:
                urllib.request.urlopen(cls.base + "/api/progress", timeout=2).read()
                break
            except Exception:  # noqa: BLE001
                time.sleep(0.1)
        else:
            raise RuntimeError("服务 8 秒内没有响应")

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        cls.server_log.close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        (self.tmp / "learner" / "progress.json").write_text(
            json.dumps(PROGRESS_FIXTURE, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        self.context = self.browser.new_context(viewport={"width": 1280, "height": 800})
        self.page = self.context.new_page()
        self.page.set_default_timeout(8000)
        self.console_errors = []
        self.page.on("console", self._on_console)
        self.page.on("pageerror", lambda err: self.console_errors.append(f"pageerror: {err}"))
        self.expect_console_errors = False

    def tearDown(self):
        self.context.close()
        if not self.expect_console_errors:
            self.assertEqual(self.console_errors, [], "浏览器控制台出现了报错")

    def _on_console(self, msg):
        if msg.type == "error":
            self.console_errors.append(f"console.error: {msg.text}")

    # ---------- 工具 ----------

    def open(self, path="/", color_scheme="light"):
        if color_scheme != "light":
            self.context.close()
            self.context = self.browser.new_context(
                viewport={"width": 1280, "height": 800}, color_scheme=color_scheme
            )
            self.page = self.context.new_page()
            self.console_errors = []
            self.page.on("console", self._on_console)
            self.page.on("pageerror", lambda err: self.console_errors.append(f"pageerror: {err}"))
        self.page.goto(self.base + path, wait_until="networkidle")
        return self.page

    def t(self, testid):
        return self.page.get_by_test_id(testid)

    def click(self, testid):
        self.t(testid).click()

    def set_range(self, testid, value):
        self.page.eval_on_selector(
            f'[data-testid="{testid}"]',
            "(el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }",
            value,
        )

    def fill(self, testid, value):
        self.t(testid).fill(str(value))

    def goto_stage(self, stage):
        self.page.locator(f'[data-testid="rail-node"][data-stage="{stage}"]').click()

    def step_until(self, title, limit=80):
        for _ in range(limit):
            if self.t("stage-title").inner_text().strip() == title:
                return
            self.click("btn-next-stage")
        self.fail(f"点了 {limit} 次「下一阶段」还没到「{title}」，当前停在「{self.t('stage-title').inner_text()}」")

    def progress(self):
        with urllib.request.urlopen(self.base + "/api/progress", timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def assert_no_horizontal_overflow(self):
        over = self.page.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        self.assertLessEqual(over, 0, f"页面出现了横向溢出：多出 {over}px")

    def settle(self):
        """等入场动画播完再量尺寸：动画只动 transform / opacity，播放中量到的位置不是最终位置。"""
        self.page.wait_for_function("() => document.getAnimations().length === 0", timeout=8000)


class HarnessSelfTest(UiTestBase):
    """先确认「检查工具本身」会报警，再拿它去验收界面。"""

    def test_检查能发现控制台报错(self):
        self.open("/")
        self.expect_console_errors = True
        self.page.evaluate("() => console.error('故意注入的报错')")
        self.assertTrue(
            any("故意注入的报错" in e for e in self.console_errors),
            f"注入的报错没有被捕获：{self.console_errors}",
        )

    def test_检查能发现横向溢出(self):
        self.open("/")
        self.page.evaluate(
            "() => { const d = document.createElement('div'); d.style.width = '3000px'; d.style.height = '4px'; document.body.appendChild(d); }"
        )
        with self.assertRaises(AssertionError):
            self.assert_no_horizontal_overflow()


class HomeTest(UiTestBase):
    def test_首页加载并显示继续学习入口(self):
        page = self.open("/")
        expect(page).to_have_title(re.compile("zero2Frontier"))
        expect(self.t("home-title")).to_be_visible()
        expect(self.t("continue-card")).to_be_visible()
        expect(self.t("continue-stage")).to_contain_text("输出结果")
        expect(self.t("continue-link")).to_have_attribute("href", "/lesson01/?mode=lm&stage=output")
        expect(self.t("lesson-entry")).to_have_attribute("href", "/lesson01/")
        expect(self.t("lab-entry")).to_have_attribute("href", "/lesson01/?tab=compare")

    def test_首页标题在页签之上(self):
        page = self.open("/")
        self.settle()

        def hero_above_tabs():
            hero = page.locator(".hero").bounding_box()
            tabs = page.locator(".tabs").bounding_box()
            return hero["y"] + hero["height"] <= tabs["y"] + 0.5

        self.assertTrue(hero_above_tabs(), "标题区应该整块在页签之上")

        # 反向检查：把页签挪到标题区之前（复现原来的层级问题），上面这条必须报警。
        page.add_style_tag(content=".wrap { display: flex; flex-direction: column; } .tabs { order: -1; }")
        self.assertFalse(hero_above_tabs(), "页签跑到标题区上面时，检查没有报警")

    def test_非概览页签使用紧凑标题(self):
        page = self.open("/")
        self.click("tab-map")
        expect(page.locator(".hero--compact")).to_have_count(1)
        self.assertEqual(page.locator(".hero .lede").count(), 0)
        self.assert_no_horizontal_overflow()

    def test_切换到知识地图并按类型筛选(self):
        self.open("/")
        self.click("tab-map")
        expect(self.t("map-node")).to_have_count(112)
        expect(self.t("map-count")).to_contain_text("112")
        self.click("map-kind-core")
        expect(self.t("map-node")).to_have_count(64)
        self.click("map-kind-frontier")
        expect(self.t("map-node")).to_have_count(14)
        self.click("map-kind-all")
        expect(self.t("map-node")).to_have_count(112)

    def test_知识地图可以沿依赖关系逐层点进去(self):
        self.open("/")
        self.click("tab-map")
        self.page.locator('[data-testid="map-node"][data-node-id="t0.lifecycle"]').click()
        expect(self.t("map-detail-title")).to_have_text("一句话的完整生命周期")
        expect(self.t("map-prereq")).to_have_count(1)
        expect(self.t("map-prereq").first).to_contain_text("现代 AI 系统全貌")
        expect(self.t("map-dependent")).to_have_count(2)
        self.t("map-prereq").first.click()
        expect(self.t("map-detail-title")).to_have_text("现代 AI 系统全貌")

    def test_知识地图搜索(self):
        self.open("/")
        self.click("tab-map")
        self.fill("map-search", "Transformer")
        count = self.t("map-node").count()
        self.assertGreater(count, 0)
        self.assertLess(count, 112)

    def test_路线图与进度页签(self):
        self.open("/")
        self.click("tab-roadmap")
        expect(self.t("roadmap")).to_contain_text("路线图 v1")
        expect(self.t("roadmap")).to_contain_text("第一轮：看见整个系统")
        self.click("tab-progress")
        expect(self.t("prediction-item")).to_have_count(1)
        expect(self.t("question-item")).to_have_count(5)
        expect(self.t("next-step")).to_contain_text("在预测卡上写下预测 1")


class LessonTest(UiTestBase):
    # ---------- 语言模型模式 ----------

    def test_第一课加载后停在用户输入(self):
        self.open("/lesson01/")
        expect(self.t("lesson-title")).to_have_text("当你向 AI 发送一句话，究竟发生了什么？")
        expect(self.t("stage-title")).to_have_text("用户输入")
        expect(self.t("rail-node")).to_have_count(13)
        expect(self.t("step-readout")).to_contain_text("1 / 13")
        self.assert_no_horizontal_overflow()

    def test_下一阶段一路走到输出结果(self):
        self.open("/lesson01/")
        for _ in range(10):
            self.click("btn-next-stage")
        expect(self.t("stage-title")).to_have_text("输出结果")
        expect(self.t("output-text")).to_have_text("资料里没有物品总数。")
        expect(self.t("output-meta")).to_contain_text("<eos>")
        expect(self.t("output-meta")).to_contain_text("35")
        expect(self.t("output-meta")).to_contain_text("10")

    def test_自回归可以逐个token单步(self):
        self.open("/lesson01/")
        self.goto_stage("autoregress")
        # 10 个文字 token + 最后选中结束符的那一步 = 11 次采样决定
        expect(self.t("autoregress-step")).to_contain_text("第 1 步")
        expect(self.t("autoregress-step")).to_contain_text("共 11 步")
        expect(self.t("output-so-far")).to_have_text("资")
        self.click("btn-step")
        expect(self.t("autoregress-step")).to_contain_text("第 2 步")
        expect(self.t("output-so-far")).to_have_text("资料")

    def test_可以展开查看实际请求结构(self):
        self.open("/lesson01/")
        self.goto_stage("request")
        self.click("raw-toggle")
        expect(self.t("raw-json")).to_be_visible()
        expect(self.t("raw-json")).to_contain_text('"messages"')
        expect(self.t("raw-json")).to_contain_text('"temperature"')

    def test_关掉系统提示词后输出改变(self):
        self.open("/lesson01/")
        self.goto_stage("output")
        expect(self.t("output-text")).to_have_text("资料里没有物品总数。")
        self.click("system-none")
        expect(self.t("output-text")).to_have_text("大概有十件吧，我记不清了。")

    def test_变压器一层明确标注为本课未打开(self):
        self.open("/lesson01/")
        self.goto_stage("transformer")
        expect(self.t("stage-nature")).to_contain_text("本课未打开")

    def test_预测卡先记录预测再对照观察(self):
        self.open("/lesson01/")
        self.goto_stage("output")
        expect(self.t("predict-card")).to_be_visible()
        expect(self.t("predict-question")).to_contain_text("系统提示词")
        expect(self.t("predict-option")).to_have_count(4)

        self.page.locator('[data-testid="predict-option"][data-option="b"]').click()
        expect(self.t("predict-recorded")).to_be_visible()
        saved = self.progress()["predictions"]
        mine = [p for p in saved if p["id"] == "p1"]
        self.assertEqual(len(mine), 1)
        self.assertEqual(mine[0]["chosen"], "b")

        self.click("system-none")
        expect(self.t("predict-evidence")).to_be_visible()
        expect(self.page.locator('[data-testid="predict-verdict"][data-option="b"]')).to_have_attribute(
            "data-match", "true"
        )
        for other in ("a", "c", "d"):
            expect(self.page.locator(f'[data-testid="predict-verdict"][data-option="{other}"]')).to_have_attribute(
                "data-match", "false"
            )
        self.page.wait_for_timeout(600)
        mine = [p for p in self.progress()["predictions"] if p["id"] == "p1"]
        self.assertIs(mine[0]["matched"], True)

    def test_对照结果留在预测卡上不会一闪而过(self):
        self.open("/lesson01/")
        self.goto_stage("output")
        self.page.locator('[data-testid="predict-option"][data-option="b"]').click()
        expect(self.t("predict-recorded")).to_be_visible()
        self.click("system-none")
        expect(self.t("predict-evidence")).to_be_visible()
        # 等保存完成、界面重画之后，对照结果仍然在，而不是被下一张预测卡顶掉。
        self.page.wait_for_timeout(1500)
        expect(self.page.locator('[data-testid="predict-card"][data-card="p1"]')).to_be_visible()
        expect(self.t("predict-evidence")).to_be_visible()
        expect(self.page.locator('[data-testid="predict-verdict"][data-option="b"]')).to_have_attribute(
            "data-match", "true"
        )
        # 下一张预测卡同时出现。
        expect(self.page.locator('[data-testid="predict-card"][data-card="p2"]')).to_be_visible()

    def test_缩小窗口会把系统提示词挤出视野(self):
        self.open("/lesson01/")
        self.set_range("window-slider", 12)
        self.goto_stage("model_input")
        expect(self.t("window-dropped")).to_contain_text("23")
        self.goto_stage("output")
        expect(self.t("output-text")).to_have_text("大概有十件吧，我记不清了。")

    def test_关闭采样与更换种子会走出不同分支(self):
        self.open("/lesson01/")
        self.page.locator(f'[data-testid="example"][data-text="{WEATHER}"]').click()
        self.goto_stage("output")
        expect(self.t("output-text")).to_have_text("今天天气有点冷。")
        self.click("sampling-off")
        expect(self.t("output-text")).to_have_text("今天天气很好。")
        self.click("sampling-on")
        self.fill("seed-input", 3)
        expect(self.t("output-text")).to_have_text("今天天气不错。")

    def test_注入网络错误后客户端重试(self):
        self.open("/lesson01/")
        self.t("fault-network").check()
        self.goto_stage("request")
        expect(self.t("request-attempt")).to_have_count(1)
        expect(self.t("request-attempt")).to_have_attribute("data-ok", "false")
        self.click("btn-step")
        expect(self.t("request-attempt")).to_have_attribute("data-ok", "true")
        expect(self.t("request-attempt")).to_contain_text("重试")
        self.goto_stage("output")
        expect(self.t("output-text")).to_have_text("资料里没有物品总数。")

    def test_上下文超过服务端上限时请求被拒绝(self):
        self.open("/lesson01/")
        self.fill("context-limit", 10)
        self.goto_stage("output")
        expect(self.t("output-rejected")).to_be_visible()
        expect(self.t("output-rejected")).to_contain_text("超过服务端上限")
        expect(self.t("output-text")).to_have_text("")

    # ---------- Agent 模式 ----------

    def test_完整_agent清点仓库并通过验证(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        expect(self.t("input-locked")).to_contain_text(TASK)
        self.step_until("任务结束")
        expect(self.t("done-status")).to_contain_text("完成")
        expect(self.t("done-answer")).to_have_text("仓库里一共有 15 件物品。")
        expect(self.t("done-steps")).to_have_text("6")
        expect(self.t("done-toolcalls")).to_have_text("5")
        expect(self.t("done-verified")).to_contain_text("通过")

    def test_禁用calc时如实报告无法完成(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.t("tool-calc").uncheck()
        self.step_until("任务结束")
        expect(self.t("done-status")).to_contain_text("失败")
        expect(self.t("done-reason")).to_contain_text("calc")

    def test_关掉终止条件后一直运行到硬上限(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.click("stop-off")
        self.step_until("任务结束")
        expect(self.t("done-status")).to_contain_text("失控")
        expect(self.t("done-steps")).to_have_text("12")

    def test_关闭验证器时错误答案无人发现(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.t("fault-corrupt").check()
        self.click("verifier-off")
        self.step_until("任务结束")
        expect(self.t("done-status")).to_contain_text("完成")
        expect(self.t("done-answer")).to_have_text("仓库里一共有 12 件物品。")
        self.goto_stage("verify")
        expect(self.t("verify-skipped")).to_be_visible()

    def test_开启验证器时损坏的数据被发现(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.t("fault-corrupt").check()
        self.step_until("任务结束")
        expect(self.t("done-status")).to_contain_text("失败")
        expect(self.t("done-reason")).to_contain_text("验证")

    def test_非法json参数导致解析失败后重试成功(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.t("fault-badjson").check()
        self.step_until("任务结束")
        expect(self.t("done-answer")).to_have_text("仓库里一共有 15 件物品。")
        self.goto_stage("tool_select")
        expect(self.t("parse-error")).to_be_visible()

    def test_模型决策被明确标注为模拟(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        self.goto_stage("tool_select")
        expect(self.t("stage-sim")).to_contain_text("模拟")

    # ---------- 对照、进度与导航 ----------

    def test_三种模式对照表(self):
        self.open("/lesson01/")
        self.click("tab-compare")
        expect(self.t("compare-table")).to_be_visible()
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="lm"][data-row="answer"]')).to_have_text(
            "资料里没有物品总数。"
        )
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="tools"][data-row="answer"]')).to_contain_text(
            "三个箱子"
        )
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="agent"][data-row="answer"]')).to_have_text(
            "仓库里一共有 15 件物品。"
        )
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="lm"][data-row="verified"]')).to_contain_text(
            "不通过"
        )
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="agent"][data-row="verified"]')).to_contain_text(
            "通过"
        )
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="lm"][data-row="toolCalls"]')).to_have_text("0")
        expect(self.page.locator('[data-testid="compare-cell"][data-mode="agent"][data-row="toolCalls"]')).to_have_text("5")

    def test_学习位置会写入进度(self):
        self.open("/lesson01/")
        self.goto_stage("output")
        self.page.wait_for_timeout(900)
        current = self.progress()["current"]
        self.assertEqual(current["unitId"], "lesson-01")
        self.assertEqual(current["mode"], "lm")
        self.assertEqual(current["stage"], "output")

    def test_链接可以直接回到指定模式与阶段(self):
        self.open("/lesson01/?mode=agent&stage=done")
        expect(self.t("stage-title")).to_have_text("任务结束")
        expect(self.t("done-answer")).to_have_text("仓库里一共有 15 件物品。")

    def test_键盘快捷键(self):
        self.open("/lesson01/")
        self.page.keyboard.press("ArrowRight")
        expect(self.t("stage-title")).to_have_text("客户端")
        self.page.keyboard.press("Space")
        expect(self.t("btn-play")).to_contain_text("暂停")
        self.page.keyboard.press("Space")
        expect(self.t("btn-play")).to_contain_text("播放")

    def test_播放会自动走到输出(self):
        self.open("/lesson01/")
        self.click("btn-play")
        expect(self.t("stage-title")).to_have_text("输出结果", timeout=20000)
        expect(self.t("btn-play")).to_contain_text("重播")

    def test_重置回到第一步(self):
        self.open("/lesson01/")
        self.goto_stage("output")
        self.click("btn-reset")
        expect(self.t("stage-title")).to_have_text("用户输入")
        expect(self.t("step-readout")).to_contain_text("1 / 13")

    def test_阶段轨道只用节点和序号(self):
        page = self.open("/lesson01/")
        expect(self.t("rail-node")).to_have_count(13)
        self.assertEqual(page.locator(".rail-no").all_inner_texts(), [str(i) for i in range(1, 14)])

        def stray_children():
            return page.evaluate(
                "() => [...document.getElementById('rail').children]"
                ".filter(el => el.tagName !== 'BUTTON').map(el => el.outerHTML)"
            )

        self.assertEqual(stray_children(), [], "轨道里出现了节点之外的元素（换行时会留下悬空符号）")

        # 反向检查：往轨道里插回一个箭头（复现原来的问题），上面这条必须报警。
        page.evaluate(
            "() => { const s = document.createElement('span');"
            " s.className = 'rail-arrow'; s.textContent = '→';"
            " document.getElementById('rail').insertBefore(s, document.getElementById('rail').children[3]); }"
        )
        self.assertNotEqual(stray_children(), [], "轨道里出现悬空箭头时，检查没有报警")

    def test_左侧参数面板始终完整落在视口内(self):
        page = self.open("/lesson01/")
        page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        page.wait_for_timeout(200)

        def panel():
            return page.evaluate(
                """() => {
                  const r = document.getElementById('controls').getBoundingClientRect();
                  return { top: r.top, bottom: r.bottom, vh: window.innerHeight };
                }"""
            )

        def assert_inside(where):
            p = panel()
            self.assertGreaterEqual(p["top"], -0.5, f"{where}：参数面板顶边被推出视口 {p}")
            self.assertLessEqual(p["bottom"], p["vh"] + 0.5, f"{where}：参数面板底边超出视口 {p}")

        assert_inside("滚到页面底部")

        # 反向检查：取消面板的高度上限，上面这条必须报警。
        page.add_style_tag(content=".controls { max-height: none; }")
        page.wait_for_timeout(200)
        with self.assertRaises(AssertionError):
            assert_inside("没有高度上限")

    def test_窄屏不出现横向溢出(self):
        self.open("/lesson01/")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(200)
        self.assert_no_horizontal_overflow()

    def test_窄屏页脚排在参数面板之后(self):
        page = self.open("/lesson01/")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(200)

        def foot_after_controls():
            foot = page.locator(".site-foot--lesson").bounding_box()
            ctl = page.locator("#controls").bounding_box()
            return foot["y"] >= ctl["y"] + ctl["height"]

        self.assertTrue(foot_after_controls(), "窄屏下页脚应该在参数面板之后")

        # 反向检查：把页脚排到最前面，上面这条必须报警。
        page.add_style_tag(content=".dissect > .site-foot { order: 0 !important; }")
        self.page.wait_for_timeout(100)
        self.assertFalse(foot_after_controls(), "页脚跑到参数面板之前时，检查没有报警")

    def test_深色模式可以正常渲染(self):
        self.open("/lesson01/", color_scheme="dark")
        bg = self.page.evaluate("() => getComputedStyle(document.body).backgroundColor")
        self.assertNotEqual(bg, "rgb(251, 251, 250)")
        expect(self.t("stage-title")).to_have_text("用户输入")
        self.assert_no_horizontal_overflow()


class DesignTest(UiTestBase):
    """品牌与视觉约束：改名、开发者链接、自托管字体、浮动导航与播放岛、不对称 bento、双层倒角。

    每条检查都配一条反向检查：把被测的东西弄坏，确认检查会报警。
    """

    def old_brand_hits(self):
        return self.page.evaluate("() => document.body.innerText.match(/AI\\s+MASTERY/gi) || []")

    def github_hrefs(self):
        return self.page.evaluate(
            "() => [...document.querySelectorAll('a[href*=\"github.com\"]')].map(a => a.getAttribute('href'))"
        )

    def loaded_fonts(self):
        self.page.evaluate(
            "async (families) => { await Promise.all(families.map(f => document.fonts.load(`16px \"${f}\"`)));"
            " await document.fonts.ready; }",
            FONT_FAMILIES,
        )
        return self.page.evaluate(
            "() => [...document.fonts].map(f => ({ family: f.family.replace(/[\"']/g, ''), status: f.status }))"
        )

    def zone_hit(self, selector):
        """元素与「右下角水印区」的相交情况。

        线上平台水印固定在视口右下角：约 226×40，距右 20、距底 20。这里按 250×64 取整并留余量。
        """
        return self.page.evaluate(
            """(sel) => {
              const r = document.querySelector(sel).getBoundingClientRect();
              const zone = { left: window.innerWidth - 250, top: window.innerHeight - 64,
                             right: window.innerWidth, bottom: window.innerHeight };
              const x = Math.min(r.right, zone.right) - Math.max(r.left, zone.left);
              const y = Math.min(r.bottom, zone.bottom) - Math.max(r.top, zone.top);
              return { hit: x > 0 && y > 0, x, y,
                       rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
            }""",
            selector,
        )

    def test_品牌字标是zero2Frontier且页面不再出现旧名(self):
        for path in ("/", "/lesson01/"):
            with self.subTest(path=path):
                page = self.open(path)
                expect(page).to_have_title(re.compile("zero2Frontier"))
                expect(page.locator(".brand")).to_have_text("zero2Frontier")
                self.assertEqual(self.old_brand_hits(), [], "页面上还留着旧名 AI MASTERY")

        # 反向检查：把旧名塞回页面，上面这条必须报警。
        self.page.evaluate(
            "() => { const p = document.createElement('p'); p.textContent = 'AI MASTERY'; document.body.appendChild(p); }"
        )
        self.assertNotEqual(self.old_brand_hits(), [], "旧名出现在页面上时，检查没有报警")

    def test_每一页都有开发者GitHub链接(self):
        for path in ("/", "/lesson01/"):
            with self.subTest(path=path):
                self.open(path)
                link = self.t("github-link")
                expect(link).to_be_visible()
                expect(link).to_contain_text("github.com/LuvElixir")
                self.assertEqual(self.github_hrefs(), [GITHUB_URL])
                self.assertIn("noopener", link.get_attribute("rel") or "")

        # 反向检查：再插一个指向别处的 GitHub 链接，上面这条必须报警。
        self.page.evaluate(
            "() => { const a = document.createElement('a'); a.href = 'https://github.com/someone-else';"
            " a.textContent = 'x'; document.body.appendChild(a); }"
        )
        self.assertNotEqual(self.github_hrefs(), [GITHUB_URL], "出现第二个 GitHub 链接时，检查没有报警")

    def test_自托管字体已加载并且只从本站取(self):
        self.open("/")
        font_requests = []
        self.page.on("request", lambda r: font_requests.append(r.url) if r.resource_type == "font" else None)
        self.page.reload(wait_until="networkidle")

        faces = self.loaded_fonts()
        self.assertEqual(sorted({f["family"] for f in faces}), sorted(FONT_FAMILIES))
        self.assertTrue(all(f["status"] == "loaded" for f in faces), faces)
        self.assertTrue(font_requests, "没有发出任何字体请求")
        for url in font_requests:
            self.assertTrue(url.startswith(self.base), f"字体不是从本站取的：{url}")

        body_font = self.page.evaluate("() => getComputedStyle(document.body).fontFamily")
        hero_font = self.page.evaluate("() => getComputedStyle(document.querySelector('.hero h1')).fontFamily")
        self.assertTrue(body_font.startswith("Geist"), body_font)
        self.assertTrue(hero_font.startswith("Fraunces"), hero_font)

        self.open("/lesson01/")
        mono_font = self.page.evaluate("() => getComputedStyle(document.querySelector('.panel-num')).fontFamily")
        self.assertTrue(mono_font.strip('"').startswith("Geist Mono"), mono_font)

    def test_样式表不含被禁用的字体与缓动(self):
        css = (REPO / "interactive" / "css" / "app.css").read_text(encoding="utf-8")
        self.assertEqual(css_problems(css), [])
        # 判据自检：它必须能报警，也必须不误报。
        self.assertTrue(css_problems("body{font-family:'Inter',sans-serif;transition:all .2s linear}"))
        self.assertTrue(css_problems("a{transition:transform .3s ease-in-out}"))
        self.assertEqual(
            css_problems(
                "body{font-family:'Geist','PingFang SC',sans-serif;"
                "background:linear-gradient(#fff,#000);"
                "transition:all .3s cubic-bezier(.32,.72,0,1)}"
            ),
            [],
        )

    def test_导航是浮动胶囊而不是贴顶通栏(self):
        self.open("/lesson01/")

        def nav():
            return self.page.evaluate(
                """() => {
                  const el = document.querySelector('.topbar');
                  const r = el.getBoundingClientRect();
                  const s = getComputedStyle(el);
                  return { width: r.width, top: r.top, vw: window.innerWidth,
                           radius: parseFloat(s.borderTopLeftRadius), position: s.position };
                }"""
            )

        def is_floating(s):
            return (
                s["position"] == "sticky"
                and s["width"] <= s["vw"] - 64
                and s["top"] >= 8
                and s["radius"] >= 100
            )

        self.assertTrue(is_floating(nav()), nav())
        # 反向检查：改回贴顶通栏，上面这条必须报警。
        self.page.add_style_tag(content=".topbar{width:100%;max-width:none;top:0;margin:0;border-radius:0}")
        self.assertFalse(is_floating(nav()), "导航变成贴顶通栏时，检查没有报警")

    def test_播放条是浮动岛(self):
        self.open("/lesson01/")

        def bar():
            return self.page.evaluate(
                """() => {
                  const el = document.getElementById('playbar');
                  const r = el.getBoundingClientRect();
                  const s = getComputedStyle(el);
                  return { width: r.width, gap: window.innerHeight - r.bottom, vw: window.innerWidth,
                           radius: parseFloat(s.borderTopLeftRadius) };
                }"""
            )

        def is_island(s):
            return s["width"] <= s["vw"] - 64 and s["gap"] >= 8 and s["radius"] >= 20

        self.assertTrue(is_island(bar()), bar())
        # 反向检查：改回贴底通栏，上面这条必须报警。
        self.page.add_style_tag(content=".playbar{width:100%;max-width:none;bottom:0;margin:0;border-radius:0}")
        self.assertFalse(is_island(bar()), "播放条变成贴底通栏时，检查没有报警")

    def test_首页是不对称bento且窄屏收成单列(self):
        page = self.open("/")

        def cards():
            return page.evaluate(
                """() => [...document.querySelectorAll('.bento > *')].map(el => {
                  const r = el.getBoundingClientRect();
                  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
                })"""
            )

        def asymmetric(items):
            if len(items) != 4:
                return False
            cont, lesson, compare, knowledge = items
            return (
                abs(cont["y"] - lesson["y"]) <= 1
                and cont["w"] > lesson["w"] * 1.5
                and abs(compare["y"] - knowledge["y"]) <= 1
                and knowledge["w"] > compare["w"]
                and compare["y"] > cont["y"]
            )

        def single_column(items):
            return len({i["x"] for i in items}) == 1 and len({i["w"] for i in items}) == 1

        def measured():
            self.settle()
            return cards()

        self.assertTrue(asymmetric(measured()), measured())
        # 反向检查：改成等宽三列，上面这条必须报警。
        page.add_style_tag(content=".bento{grid-template-columns:repeat(3,minmax(0,1fr))} .bento > *{grid-column:span 1 !important}")
        self.assertFalse(asymmetric(measured()), "bento 变成等宽网格时，检查没有报警")

        page.reload(wait_until="networkidle")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(200)
        items = measured()
        self.assertTrue(single_column(items), items)
        self.assert_no_horizontal_overflow()

    def test_卡片是双层倒角(self):
        self.open("/")

        def rings():
            return self.page.evaluate(
                """() => {
                  const s = getComputedStyle(document.querySelector('[data-testid="continue-card"]'));
                  const found = [...s.boxShadow.matchAll(/0px 0px 0px (\\d+(?:\\.\\d+)?)px/g)].map(m => parseFloat(m[1]));
                  return { radius: parseFloat(s.borderTopLeftRadius), rings: found.filter(n => n >= 4).length };
                }"""
            )

        def is_bezel(s):
            return s["radius"] >= 16 and s["rings"] >= 2

        self.assertTrue(is_bezel(rings()), rings())
        # 反向检查：把卡片改回单层平面，上面这条必须报警。
        self.page.add_style_tag(content=".card{box-shadow:none;border-radius:0}")
        self.assertFalse(is_bezel(rings()), "卡片变成单层平面时，检查没有报警")

    def test_播放岛不压住左侧参数面板(self):
        """两栏布局下，播放岛与参数面板的矩形不许相交：相交就意味着左下角的控件被盖住。"""
        for width, height in ((1280, 800), (1440, 900)):
            with self.subTest(width=width):
                page = self.open("/lesson01/")
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(200)

                def overlap():
                    return page.evaluate(
                        """() => {
                          const a = document.getElementById('controls').getBoundingClientRect();
                          const b = document.getElementById('playbar').getBoundingClientRect();
                          return {
                            x: Math.min(a.right, b.right) - Math.max(a.left, b.left),
                            y: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
                            ctl: [a.left, a.top, a.right, a.bottom],
                            bar: [b.left, b.top, b.right, b.bottom],
                          };
                        }"""
                    )

                def assert_clear(where):
                    o = overlap()
                    self.assertFalse(o["x"] > 0 and o["y"] > 0, f"{where}：播放岛压住了参数面板 {o}")

                assert_clear("页面顶部")
                page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
                page.wait_for_timeout(200)
                assert_clear("页面底部")
                page.evaluate("() => window.scrollTo(0, 0)")
                page.wait_for_timeout(200)

                # 反向检查：把播放岛挪回整页居中，上面这条必须报警。
                page.add_style_tag(content=".playbar{translate:none !important}")
                page.wait_for_timeout(200)
                with self.assertRaises(AssertionError):
                    assert_clear("整页居中")

    def test_浮动岛不进入右下角水印区(self):
        """线上平台水印固定在右下角；浮动岛必须抬到它上面，否则控件会被盖住。"""
        for width, height in ((1440, 900), (1280, 800), (1000, 800), (920, 800), (390, 844)):
            with self.subTest(width=width):
                page = self.open("/lesson01/")
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(200)
                hit = self.zone_hit("#playbar")
                self.assertFalse(hit["hit"], f"{width}×{height}：浮动岛进入了右下角水印区 {hit}")

        # 反向检查：把浮动岛放回贴底位置，上面这条必须报警（此时视口是 390×844）。
        self.page.add_style_tag(content=".playbar{bottom:8px !important}")
        self.page.wait_for_timeout(200)
        self.assertTrue(self.zone_hit("#playbar")["hit"], "浮动岛贴底时，检查没有报警")

    def test_页脚链接不进入右下角水印区(self):
        """开发者链接不能落在右下角水印区里：停在页面顶部和底部时都必须完整可见。"""
        for width, height in ((1280, 800), (900, 800), (768, 900), (390, 844)):
            for path in ("/", "/lesson01/"):
                with self.subTest(width=width, path=path):
                    self.open(path)
                    self.page.set_viewport_size({"width": width, "height": height})
                    self.page.wait_for_timeout(200)
                    for where, y in (("页面顶部", "0"), ("页面底部", "document.documentElement.scrollHeight")):
                        self.page.evaluate(f"() => window.scrollTo(0, {y})")
                        self.page.wait_for_timeout(250)
                        hit = self.zone_hit('[data-testid="github-link"]')
                        self.assertFalse(
                            hit["hit"], f"{width}×{height} {path} {where}：页脚链接落进了右下角水印区 {hit}"
                        )

        # 反向检查：把首页页脚的底部留白改回 24px（视口 390×844），上面这条必须报警。
        self.open("/")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.add_style_tag(content=".site-foot{padding-bottom:24px !important}")
        self.page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        self.page.wait_for_timeout(250)
        self.assertTrue(self.zone_hit('[data-testid="github-link"]')["hit"], "页脚贴底时，检查没有报警")


class ReadabilityTest(UiTestBase):
    """可读性判据：字号下限、对比度、每行宽度、行高。

    全部视图在 setUpClass 里量一遍（浅色 1440、深色 1440、浅色 390），用例只做断言。
    每条判据配一条反向检查：把对应的样式弄坏，确认判据会报警。
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.measured = {}
        for name, scheme, viewport, full in (
            ("浅色 1440", "light", {"width": 1440, "height": 900}, True),
            ("深色 1440", "dark", {"width": 1440, "height": 900}, True),
            ("浅色 390", "light", {"width": 390, "height": 844}, False),
        ):
            # 每轮从夹具进度开始：上一轮点过的预测卡不会影响下一轮看到的界面。
            (cls.tmp / "learner" / "progress.json").write_text(
                json.dumps(PROGRESS_FIXTURE, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            context = cls.browser.new_context(viewport=viewport, color_scheme=scheme)
            page = context.new_page()
            errors = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            cls.measured[name] = measure_views(page, cls.base, full=full)
            context.close()
            if errors:
                raise AssertionError(f"{name}：遍历视图时浏览器控制台出现报错：{errors[:3]}")

    def every_text(self):
        for name, views in self.measured.items():
            for label, items in views:
                for item in items:
                    yield name, label, item

    @staticmethod
    def brief(rows):
        return [
            f"{name}·{label}·{i['sel']}·{i['size']}px·{i['contrast']}:1·{i['lineEm']}em·行高{i['lineHeight']}·「{i['text']}」"
            for name, label, i in rows[:12]
        ]

    def test_可见文字不小于13px(self):
        small = [(n, l, i) for n, l, i in self.every_text() if i["size"] < MIN_FONT_PX - 0.01]
        self.assertEqual(self.brief(small), [], f"有 {len(small)} 处文字小于 {MIN_FONT_PX}px：")

        # 反向检查：把卡片正文缩到 11px，上面这条必须报警。
        self.open("/")
        self.page.add_style_tag(content=".bento p { font-size: 11px !important; }")
        items = self.page.evaluate(TEXT_METRICS_JS)
        self.assertTrue(
            any(i["size"] < MIN_FONT_PX - 0.01 for i in items),
            "把卡片正文缩到 11px 时，检查没有报警",
        )

    def test_文字对比度不低于4_5比1(self):
        low = [
            (n, l, i)
            for n, l, i in self.every_text()
            if not i["disabled"] and i["contrast"] < MIN_CONTRAST - 0.005
        ]
        self.assertEqual(self.brief(low), [], f"有 {len(low)} 处文字对比度低于 {MIN_CONTRAST}:1：")

        # 反向检查：把卡片正文改成浅灰，上面这条必须报警。
        self.open("/")
        self.page.add_style_tag(content=".bento p { color: #cfc8be !important; }")
        items = self.page.evaluate(TEXT_METRICS_JS)
        self.assertTrue(
            any(i["contrast"] < MIN_CONTRAST - 0.005 for i in items),
            "把卡片正文改成浅灰时，检查没有报警",
        )

    def test_正文每行不超过46个汉字宽(self):
        long_rows = [
            (n, l, i) for n, l, i in self.every_text() if i["prose"] and i["lineEm"] > MAX_LINE_EM + 0.5
        ]
        self.assertEqual(self.brief(long_rows), [], f"有 {len(long_rows)} 处正文每行超过 {MAX_LINE_EM} 个汉字宽：")

        # 反向检查：把文档栏拉满整页宽，上面这条必须报警。
        self.open("/")
        self.click("tab-roadmap")
        self.page.add_style_tag(content=".doc { max-width: none !important; }")
        items = self.page.evaluate(TEXT_METRICS_JS)
        self.assertTrue(
            any(i["prose"] and i["lineEm"] > MAX_LINE_EM + 0.5 for i in items),
            "把文档栏拉满整页宽时，检查没有报警",
        )

    def test_正文行高不低于1_5倍(self):
        tight = [
            (n, l, i) for n, l, i in self.every_text() if i["prose"] and i["lineHeight"] < MIN_LINE_HEIGHT - 0.01
        ]
        self.assertEqual(self.brief(tight), [], f"有 {len(tight)} 处正文行高低于 {MIN_LINE_HEIGHT} 倍：")

        # 反向检查：把文档栏的行高压到 1.2 倍，上面这条必须报警。
        self.open("/")
        self.click("tab-roadmap")
        self.page.add_style_tag(content=".doc { line-height: 1.2 !important; }")
        items = self.page.evaluate(TEXT_METRICS_JS)
        self.assertTrue(
            any(i["prose"] and i["lineHeight"] < MIN_LINE_HEIGHT - 0.01 for i in items),
            "把文档栏行高压到 1.2 倍时，检查没有报警",
        )


if __name__ == "__main__":
    unittest.main()
