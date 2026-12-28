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
    "nextStep": "打开第一课，走到输出",
}

TASK = "仓库里一共有多少件物品？"
WEATHER = "今天天气怎么样？"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class UiTestBase(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="ai-mastery-ui-"))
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
        expect(page).to_have_title(re.compile("AI MASTERY"))
        expect(self.t("home-title")).to_be_visible()
        expect(self.t("continue-card")).to_be_visible()
        expect(self.t("continue-stage")).to_contain_text("输出结果")
        expect(self.t("continue-link")).to_have_attribute("href", "/lesson01/?mode=lm&stage=output")
        expect(self.t("lesson-entry")).to_have_attribute("href", "/lesson01/")
        expect(self.t("lab-entry")).to_have_attribute("href", "/lesson01/?tab=compare")

    def test_首页标题在页签之上(self):
        page = self.open("/")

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
        expect(self.t("next-step")).to_contain_text("打开第一课，走到输出")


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

    def test_左侧参数面板不被底部播放条遮住(self):
        page = self.open("/lesson01/")
        # 面板只有在被粘住（页面滚起来）时才会贴到视口顶部；滚到底时它一定处于粘住状态。
        page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        page.wait_for_timeout(200)

        def assert_clear(where):
            ctl = page.locator("#controls").bounding_box()
            bar = page.locator("#playbar").bounding_box()
            self.assertGreaterEqual(ctl["y"], -0.5, f"{where}：参数面板顶边被推出视口")
            self.assertLessEqual(
                ctl["y"] + ctl["height"], bar["y"] + 0.5, f"{where}：参数面板底边被播放条遮住"
            )

        assert_clear("滚到页面底部")

        # 反向检查：把面板改回不避让播放条的旧高度，上面这条必须报警。
        page.add_style_tag(content=".controls { max-height: calc(100vh - 32px); }")
        page.wait_for_timeout(200)
        with self.assertRaises(AssertionError):
            assert_clear("旧样式")

    def test_窄屏不出现横向溢出(self):
        self.open("/lesson01/")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(200)
        self.assert_no_horizontal_overflow()

    def test_深色模式可以正常渲染(self):
        self.open("/lesson01/", color_scheme="dark")
        bg = self.page.evaluate("() => getComputedStyle(document.body).backgroundColor")
        self.assertNotEqual(bg, "rgb(251, 251, 250)")
        expect(self.t("stage-title")).to_have_text("用户输入")
        self.assert_no_horizontal_overflow()


if __name__ == "__main__":
    unittest.main()
