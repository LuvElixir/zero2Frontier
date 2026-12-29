"""本地学习服务的契约测试。

运行：python3 -m unittest discover -s tests -p 'test_server.py'
服务以子进程启动，根目录指向临时夹具，不会碰真实的学习进度。
"""

import json
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SERVE = REPO / "scripts" / "serve.py"

PROGRESS_FIXTURE = {
    "version": 1,
    "updated": "2000-01-01T00:00:00+08:00",
    "round": 1,
    "current": {"unitId": "lesson-01", "title": "第一课", "mode": "lm", "stage": "input"},
    "units": [{"id": "lesson-01", "status": "in-progress", "evidence": []}],
    "sessions": [{"date": "2026-12-29", "what": "初始化"}],
    "predictions": [],
    "nextStep": "打开第一课",
}


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="zero2frontier-srv-"))
        (cls.tmp / "interactive" / "lesson01" / "data").mkdir(parents=True)
        (cls.tmp / "interactive" / "css").mkdir()
        (cls.tmp / "interactive" / "fonts").mkdir()
        (cls.tmp / "interactive" / "js").mkdir()
        (cls.tmp / "curriculum").mkdir()
        (cls.tmp / "learner").mkdir()

        (cls.tmp / "interactive" / "index.html").write_text(
            "<!doctype html><title>学习中心</title>", encoding="utf-8"
        )
        (cls.tmp / "interactive" / "lesson01" / "index.html").write_text(
            "<!doctype html><title>第一课</title>", encoding="utf-8"
        )
        (cls.tmp / "interactive" / "lesson01" / "data" / "env.json").write_text(
            json.dumps({"root": "仓库"}), encoding="utf-8"
        )
        (cls.tmp / "interactive" / "css" / "app.css").write_text("body{color:#111}", encoding="utf-8")
        (cls.tmp / "interactive" / "fonts" / "geist.woff2").write_bytes(b"wOF2 fixture")
        (cls.tmp / "interactive" / "js" / "app.js").write_text("export const x = 1;\n", encoding="utf-8")
        (cls.tmp / "curriculum" / "knowledge-graph.json").write_text(
            json.dumps({"nodes": [1, 2, 3]}), encoding="utf-8"
        )
        (cls.tmp / "curriculum" / "roadmap.md").write_text("# 路线图\n\n- 第一课\n", encoding="utf-8")
        (cls.tmp / "learner" / "progress.json").write_text(
            json.dumps(PROGRESS_FIXTURE, ensure_ascii=False), encoding="utf-8"
        )
        (cls.tmp / "learner" / "questions.json").write_text(json.dumps({"items": []}), encoding="utf-8")
        (cls.tmp / "secret.txt").write_text("top secret", encoding="utf-8")
        (cls.tmp / "CHARTER.md").write_text("# charter", encoding="utf-8")

        cls.port = free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.proc = subprocess.Popen(
            [sys.executable, str(SERVE), "--port", str(cls.port), "--root", str(cls.tmp)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        deadline = time.time() + 8
        last = None
        while time.time() < deadline:
            if cls.proc.poll() is not None:
                out, err = cls.proc.communicate()
                raise RuntimeError(
                    "服务启动失败：\n"
                    + out.decode("utf-8", "replace")
                    + err.decode("utf-8", "replace")
                )
            try:
                cls.get("/")
                break
            except Exception as exc:  # noqa: BLE001 - 启动期间的任何异常都重试
                last = exc
                time.sleep(0.1)
        else:
            raise RuntimeError(f"服务 8 秒内没有响应：{last}")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        # 每个用例都从同一份进度开始，避免执行顺序影响结果。
        (self.tmp / "learner" / "progress.json").write_text(
            json.dumps(PROGRESS_FIXTURE, ensure_ascii=False), encoding="utf-8"
        )

    # ---------- 工具 ----------

    @classmethod
    def request(cls, method, path, body=None, headers=None):
        data = None
        hdrs = dict(headers or {})
        if body is not None:
            data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(cls.base + path, data=data, method=method, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, dict(resp.headers), resp.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers), err.read()

    @classmethod
    def get(cls, path):
        return cls.request("GET", path)

    def progress_on_disk(self):
        return json.loads((self.tmp / "learner" / "progress.json").read_text(encoding="utf-8"))

    # ---------- 静态文件 ----------

    def test_root_serves_home_html(self):
        status, headers, body = self.get("/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["Content-Type"])
        self.assertIn("学习中心", body.decode("utf-8"))

    def test_directory_url_serves_index(self):
        status, _, body = self.get("/lesson01/")
        self.assertEqual(status, 200)
        self.assertIn("第一课", body.decode("utf-8"))

    def test_json_css_js_have_correct_mime(self):
        for path, needle in (
            ("/lesson01/data/env.json", "application/json"),
            ("/css/app.css", "text/css"),
            ("/js/app.js", "javascript"),
        ):
            with self.subTest(path=path):
                status, headers, _ = self.get(path)
                self.assertEqual(status, 200)
                self.assertIn(needle, headers["Content-Type"])

    def test_woff2_font_has_correct_mime(self):
        status, headers, _ = self.get("/fonts/geist.woff2")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "font/woff2")

    def test_unknown_static_path_is_404(self):
        status, _, _ = self.get("/nope.html")
        self.assertEqual(status, 404)

    def test_url_traversal_is_blocked(self):
        for path in (
            "/../secret.txt",
            "/%2e%2e/secret.txt",
            "/..%2fsecret.txt",
            "/lesson01/../../secret.txt",
            "/lesson01/%2e%2e/%2e%2e/secret.txt",
            "/%2e%2e%2f%2e%2e%2fsecret.txt",
        ):
            with self.subTest(path=path):
                status, _, body = self.get(path)
                self.assertEqual(status, 403, path)
                self.assertNotIn(b"top secret", body)

    def test_static_responses_are_not_cached(self):
        _, headers, _ = self.get("/")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_post_to_static_path_is_405(self):
        status, _, _ = self.request("POST", "/index.html", body={"x": 1})
        self.assertEqual(status, 405)

    # ---------- /api/file ----------

    def test_file_api_returns_whitelisted_json(self):
        status, headers, body = self.get("/api/file?path=curriculum/knowledge-graph.json")
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers["Content-Type"])
        self.assertEqual(json.loads(body)["nodes"], [1, 2, 3])

    def test_file_api_returns_markdown_as_text(self):
        status, headers, body = self.get("/api/file?path=curriculum/roadmap.md")
        self.assertEqual(status, 200)
        self.assertIn("text/markdown", headers["Content-Type"])
        self.assertIn("路线图", body.decode("utf-8"))

    def test_file_api_rejects_everything_outside_whitelist(self):
        for path in (
            "CHARTER.md",
            "secret.txt",
            "../secret.txt",
            "/etc/passwd",
            "learner/../secret.txt",
            "interactive/index.html",
            "curriculum/knowledge-graph.json/../roadmap.md",
        ):
            with self.subTest(path=path):
                status, _, body = self.get("/api/file?path=" + urllib.parse.quote(path, safe=""))
                self.assertEqual(status, 403, path)
                self.assertNotIn(b"top secret", body)

    def test_file_api_without_path_is_400(self):
        status, _, _ = self.get("/api/file")
        self.assertEqual(status, 400)

    def test_unknown_api_route_is_404(self):
        status, _, _ = self.get("/api/nope")
        self.assertEqual(status, 404)

    # ---------- /api/progress ----------

    def test_progress_get_returns_file_contents(self):
        status, headers, body = self.get("/api/progress")
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers["Content-Type"])
        self.assertEqual(json.loads(body)["current"]["stage"], "input")

    def test_progress_post_merges_current_and_prediction(self):
        status, _, body = self.request(
            "POST",
            "/api/progress",
            body={
                "current": {"unitId": "lesson-01", "title": "第一课", "mode": "lm", "stage": "output"},
                "prediction": {"id": "p1", "question": "关掉系统提示词会怎样？", "chosen": "b"},
            },
        )
        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["progress"]["current"]["stage"], "output")
        self.assertEqual(len(payload["progress"]["predictions"]), 1)
        self.assertEqual(payload["progress"]["predictions"][0]["chosen"], "b")

        on_disk = self.progress_on_disk()
        self.assertEqual(on_disk["current"]["stage"], "output")
        self.assertEqual(len(on_disk["predictions"]), 1)
        # 没有被提交的字段保持原样
        self.assertEqual(on_disk["nextStep"], "打开第一课")
        self.assertEqual(len(on_disk["sessions"]), 1)

    def test_progress_post_upserts_prediction_by_id(self):
        self.request("POST", "/api/progress", body={"prediction": {"id": "p2", "chosen": "a"}})
        self.request("POST", "/api/progress", body={"prediction": {"id": "p2", "chosen": "c", "matched": True}})
        preds = self.progress_on_disk()["predictions"]
        p2 = [p for p in preds if p["id"] == "p2"]
        self.assertEqual(len(p2), 1)
        self.assertEqual(p2[0]["chosen"], "c")
        self.assertTrue(p2[0]["matched"])

    def test_progress_post_appends_session_and_updates_unit(self):
        self.request("POST", "/api/progress", body={"session": {"date": "2026-12-30", "what": "第一次观察"}})
        self.request("POST", "/api/progress", body={"unit": {"id": "lesson-01", "status": "in-progress", "evidence": ["e1"]}})
        on_disk = self.progress_on_disk()
        self.assertEqual(len(on_disk["sessions"]), 2)
        self.assertEqual(on_disk["units"][0]["evidence"], ["e1"])

    def test_progress_post_refreshes_updated_timestamp(self):
        before = self.progress_on_disk()["updated"]
        self.request("POST", "/api/progress", body={"nextStep": "下一步"})
        after = self.progress_on_disk()["updated"]
        self.assertNotEqual(before, after)
        self.assertRegex(after, r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}")

    def test_progress_post_rejects_bad_requests(self):
        cases = {
            "unknown key": {"foo": 1},
            "not an object": [1, 2, 3],
            "current without unitId": {"current": {"stage": "x"}},
            "prediction without id": {"prediction": {"chosen": "a"}},
            "nextStep not a string": {"nextStep": 5},
        }
        for name, body in cases.items():
            with self.subTest(case=name):
                status, _, _ = self.request("POST", "/api/progress", body=body)
                self.assertEqual(status, 400, name)

    def test_progress_post_rejects_invalid_json(self):
        status, _, _ = self.request(
            "POST", "/api/progress", body=b"{not json", headers={"Content-Type": "application/json"}
        )
        self.assertEqual(status, 400)

    def test_progress_post_rejects_oversized_body(self):
        big = json.dumps({"nextStep": "x" * 100_000}).encode("utf-8")
        status, _, _ = self.request("POST", "/api/progress", body=big)
        self.assertEqual(status, 413)

    def test_progress_file_stays_valid_json_after_writes(self):
        self.request("POST", "/api/progress", body={"nextStep": "a"})
        self.request("POST", "/api/progress", body={"nextStep": "b"})
        text = (self.tmp / "learner" / "progress.json").read_text(encoding="utf-8")
        self.assertEqual(json.loads(text)["nextStep"], "b")
        leftovers = list((self.tmp / "learner").glob("*.tmp"))
        self.assertEqual(leftovers, [], "原子写入不应留下临时文件")


if __name__ == "__main__":
    unittest.main()
