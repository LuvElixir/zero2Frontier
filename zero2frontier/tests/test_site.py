"""公开发布用的静态站点（不依赖本地服务）的端到端测试。

运行：python3 -m unittest discover -s tests -p 'test_site.py'

- 先用 scripts/build_site.py 把学习中心打包成一个纯静态目录，
  再用 Python 自带的静态文件服务提供它（不是 scripts/serve.py），
  模拟「部署到纯静态托管」的真实情况：没有 /api/ 接口，没有写盘。
- 每个用例都检查三件事：浏览器控制台无报错、没有任何失败的请求、没有任何 /api/ 请求。
- SiteReverseTest 是反向测试：把打包结果弄坏，确认上面的检查会报警。
"""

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
BUILD = REPO / "scripts" / "build_site.py"

# 断言最多等 6 秒：页面没渲染出来时要快速失败，而不是让整套测试挂住。
expect.set_options(timeout=6000)

DATA_FILES = [
    "data/curriculum/knowledge-graph.json",
    "data/curriculum/priorities.md",
    "data/curriculum/roadmap.md",
    "data/learner/mastery.json",
    "data/learner/progress.json",
    "data/learner/questions.json",
]

FONT_FILES = [
    "fonts/fraunces.woff2",
    "fonts/geist.woff2",
    "fonts/geist-mono.woff2",
]

FONT_FAMILIES = ["Fraunces", "Geist", "Geist Mono"]
GITHUB_URL = "https://github.com/LuvElixir"

FORBIDDEN = [
    "CHARTER.md",
    "AGENTS.md",
    "README.md",
    "journal/2026-12-29-init.md",
    "data/learner/profile.md",
    "data/learner/review-queue.json",
    "scripts/serve.py",
    "tests/test_site.py",
]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def build(out):
    proc = subprocess.run(
        [sys.executable, str(BUILD), "--out", str(out)], capture_output=True, text=True
    )
    if proc.returncode != 0:
        raise RuntimeError("打包失败：\n" + proc.stdout + proc.stderr)
    return proc.stdout


def serve(directory):
    """用标准库的静态文件服务提供目录，返回 (进程, 基地址)。"""
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(directory)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.time() + 8
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("静态服务启动失败")
        try:
            urllib.request.urlopen(base + "/index.html", timeout=2).read()
            return proc, base
        except Exception:  # noqa: BLE001
            time.sleep(0.1)
    proc.terminate()
    raise RuntimeError("静态服务 8 秒内没有响应")


class SiteTestBase(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="zero2frontier-site-"))
        cls.site = cls.tmp / "site"
        build(cls.site)
        cls.proc, cls.base = serve(cls.site)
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
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 1280, "height": 800})
        self.page = self.context.new_page()
        self.page.set_default_timeout(8000)
        self.console_errors = []
        self.failed_requests = []
        self.api_requests = []
        self.page.on("console", self._on_console)
        self.page.on("pageerror", lambda err: self.console_errors.append(f"pageerror: {err}"))
        self.page.on("response", self._on_response)
        self.page.on("requestfailed", lambda req: self.failed_requests.append(f"失败 {req.url}"))
        self.expect_failures = False

    def tearDown(self):
        self.context.close()
        if self.expect_failures:
            return
        self.assertEqual(self.console_errors, [], "浏览器控制台出现了报错")
        self.assertEqual(self.failed_requests, [], "有请求失败（静态站点不该出现 4xx / 5xx）")
        self.assertEqual(self.api_requests, [], "静态站点不该请求 /api/ 接口")

    def _on_console(self, msg):
        if msg.type == "error":
            self.console_errors.append(f"console.error: {msg.text}")

    def _on_response(self, resp):
        if resp.status >= 400:
            self.failed_requests.append(f"{resp.status} {resp.url}")
        if "/api/" in resp.url:
            self.api_requests.append(resp.url)

    # ---------- 工具 ----------

    def open(self, path="/"):
        self.page.goto(self.base + path, wait_until="networkidle")
        return self.page

    def t(self, testid):
        return self.page.get_by_test_id(testid)

    def click(self, testid):
        self.t(testid).click()

    def goto_stage(self, stage):
        self.page.locator(f'[data-testid="rail-node"][data-stage="{stage}"]').click()

    def assert_no_horizontal_overflow(self):
        over = self.page.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        self.assertLessEqual(over, 0, f"页面出现了横向溢出：多出 {over}px")


class SiteTest(SiteTestBase):
    def test_首页可用(self):
        page = self.open("/")
        expect(page).to_have_title(re.compile("zero2Frontier"))
        expect(self.t("home-title")).to_be_visible()
        expect(self.t("continue-stage")).to_contain_text("用户输入")
        expect(self.t("continue-link")).to_have_attribute("href", "lesson01/?mode=lm&stage=input")
        self.click("tab-map")
        expect(self.t("map-node")).to_have_count(112)
        self.click("tab-roadmap")
        expect(self.t("roadmap")).to_contain_text("路线图 v1")
        self.click("tab-progress")
        expect(self.t("question-item")).to_have_count(5)
        self.assert_no_horizontal_overflow()

    def test_第一课可用并能对照预测(self):
        page = self.open("/lesson01/")
        expect(page).to_have_title(re.compile("第一课"))
        expect(self.t("rail-node")).to_have_count(13)
        self.goto_stage("output")
        expect(self.t("output-text")).to_have_text("资料里没有物品总数。")
        expect(self.t("predict-card")).to_be_visible()
        self.page.locator('[data-testid="predict-option"][data-option="b"]').click()
        expect(self.t("predict-recorded")).to_be_visible()
        self.click("system-none")
        expect(self.t("output-text")).to_have_text("大概有十件吧，我记不清了。")
        expect(self.t("predict-evidence")).to_be_visible()
        expect(self.page.locator('[data-testid="predict-verdict"][data-option="b"]')).to_have_attribute(
            "data-match", "true"
        )

    def test_完整_agent照常运行(self):
        self.open("/lesson01/")
        self.click("mode-agent")
        for _ in range(80):
            if self.t("stage-title").inner_text().strip() == "任务结束":
                break
            self.click("btn-next-stage")
        else:
            self.fail("点了 80 次「下一阶段」还没到「任务结束」")
        expect(self.t("done-answer")).to_have_text("仓库里一共有 15 件物品。")
        expect(self.t("done-verified")).to_contain_text("通过")

    def test_预测记录保存在浏览器里(self):
        page = self.open("/lesson01/")
        self.goto_stage("output")
        self.page.locator('[data-testid="predict-option"][data-option="b"]').click()
        expect(self.t("predict-recorded")).to_be_visible()

        page.reload(wait_until="networkidle")
        self.goto_stage("output")
        expect(self.t("predict-recorded")).to_be_visible()

        # 换一个全新的浏览器（空的 localStorage）：记录不在，说明进度是按浏览器存的。
        other = self.browser.new_context(viewport={"width": 1280, "height": 800})
        try:
            p2 = other.new_page()
            p2.goto(self.base + "/lesson01/", wait_until="networkidle")
            p2.locator('[data-testid="rail-node"][data-stage="output"]').click()
            expect(p2.get_by_test_id("predict-card")).to_be_visible()
            expect(p2.get_by_test_id("predict-recorded")).to_have_count(0)
        finally:
            other.close()

    def test_打包结果只含界面与白名单数据(self):
        names = sorted(p.relative_to(self.site).as_posix() for p in self.site.rglob("*") if p.is_file())
        self.assertIn("index.html", names)
        self.assertIn("lesson01/index.html", names)
        self.assertIn("js/lib/api.js", names)
        for font in FONT_FILES:
            self.assertIn(font, names)
        for forbidden in FORBIDDEN:
            self.assertNotIn(forbidden, names)
        self.assertEqual([n for n in names if n.startswith("data/")], DATA_FILES)

    def test_开发者链接与自托管字体随站点一起发布(self):
        page = self.open("/")
        expect(self.t("github-link")).to_have_attribute("href", GITHUB_URL)
        families = page.evaluate(
            "async (names) => { await Promise.all(names.map(f => document.fonts.load(`16px \"${f}\"`)));"
            " await document.fonts.ready;"
            " return [...document.fonts].map(f => f.family.replace(/[\"']/g, '')); }",
            FONT_FAMILIES,
        )
        self.assertEqual(sorted(families), sorted(FONT_FAMILIES))

        self.open("/lesson01/")
        expect(self.t("github-link")).to_have_attribute("href", GITHUB_URL)

    def test_静态版接口实现与本地服务语义一致(self):
        api = (self.site / "js" / "lib" / "api.js").read_text("utf-8")
        for name in ("getJSON", "getText", "getProgress", "patchProgress"):
            self.assertIn(f"export async function {name}(", api)
        self.assertNotIn("/api/", api)


class SiteReverseTest(SiteTestBase):
    """先把打包结果弄坏，确认检查会报警。"""

    def test_检查能发现对接口的请求(self):
        self.open("/")
        self.expect_failures = True
        self.page.evaluate("() => fetch('/api/progress').catch(() => {})")
        self.page.wait_for_timeout(400)
        self.assertTrue(
            any("/api/progress" in u for u in self.api_requests),
            f"对 /api/ 的请求没有被捕获：{self.api_requests}",
        )
        self.assertTrue(self.failed_requests, "404 没有被记成失败请求")

    def test_检查能发现缺失的数据文件(self):
        broken = self.tmp / "broken"
        build(broken)
        (broken / "data" / "curriculum" / "knowledge-graph.json").unlink()
        proc, base = serve(broken)
        try:
            page = self.context.new_page()
            failed = []
            page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)
            page.goto(base + "/", wait_until="networkidle")
            expect(page.locator(".callout--bad")).to_be_visible()
            self.assertTrue(
                any("knowledge-graph.json" in u for u in failed),
                f"缺失的数据文件没有被记成失败请求：{failed}",
            )
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    unittest.main()
