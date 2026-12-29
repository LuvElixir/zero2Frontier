#!/usr/bin/env python3
"""本地学习服务：静态文件 + 进度记录。

只用 Python 标准库，没有第三方依赖。

    python3 scripts/serve.py            # http://127.0.0.1:8765/
    python3 scripts/serve.py --port 9000

设计约束：
- 只监听 127.0.0.1，不对外网开放。
- 静态文件根目录是 <root>/interactive/。
- /api/file 只返回白名单里的课程与学习者文件，其余一律 403。
- /api/progress 是唯一会写磁盘的接口，只写 learner/progress.json，且只接受约定好的字段。
"""

import argparse
import json
import os
import posixpath
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

FILE_WHITELIST = frozenset(
    {
        "curriculum/knowledge-graph.json",
        "curriculum/priorities.md",
        "curriculum/roadmap.md",
        "learner/progress.json",
        "learner/mastery.json",
        "learner/questions.json",
        "learner/review-queue.json",
        "learner/profile.md",
    }
)

PROGRESS_FIELDS = frozenset({"current", "prediction", "unit", "session", "nextStep"})
MAX_BODY = 64 * 1024

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def json_bytes(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def progress_path(root):
    return Path(root) / "learner" / "progress.json"


def read_progress(root):
    text = progress_path(root).read_text(encoding="utf-8")
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("progress.json 顶层必须是对象")
    return data


def write_progress(root, progress):
    path = progress_path(root)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(progress, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def _upsert(items, item):
    for i, existing in enumerate(items):
        if existing.get("id") == item["id"]:
            items[i] = {**existing, **item}
            return
    items.append(item)


def validate_patch(patch):
    """先整体校验，再整体应用：任何一处不合法，这次写入就完全不发生。"""
    if not isinstance(patch, dict):
        raise ValueError("请求体必须是对象")
    unknown = sorted(set(patch) - PROGRESS_FIELDS)
    if unknown:
        raise ValueError(f"不支持的字段：{unknown}")

    if "current" in patch:
        cur = patch["current"]
        if not isinstance(cur, dict):
            raise ValueError("current 必须是对象")
        if not isinstance(cur.get("unitId"), str) or not isinstance(cur.get("stage"), str):
            raise ValueError("current 需要字符串 unitId 与 stage")

    if "prediction" in patch:
        pred = patch["prediction"]
        if not isinstance(pred, dict) or not isinstance(pred.get("id"), str) or not pred["id"]:
            raise ValueError("prediction 需要非空字符串 id")

    if "unit" in patch:
        unit = patch["unit"]
        if not isinstance(unit, dict) or not isinstance(unit.get("id"), str) or not unit["id"]:
            raise ValueError("unit 需要非空字符串 id")

    if "session" in patch:
        sess = patch["session"]
        if not isinstance(sess, dict):
            raise ValueError("session 必须是对象")
        if not isinstance(sess.get("date"), str) or not isinstance(sess.get("what"), str):
            raise ValueError("session 需要字符串 date 与 what")

    if "nextStep" in patch and not isinstance(patch["nextStep"], str):
        raise ValueError("nextStep 需要字符串")


def apply_patch(progress, patch):
    validate_patch(patch)

    if "current" in patch:
        progress["current"] = patch["current"]
    if "prediction" in patch:
        _upsert(progress.setdefault("predictions", []), patch["prediction"])
    if "unit" in patch:
        _upsert(progress.setdefault("units", []), patch["unit"])
    if "session" in patch:
        sessions = progress.setdefault("sessions", [])
        new = patch["session"]
        if not any(s.get("date") == new["date"] and s.get("what") == new["what"] for s in sessions):
            sessions.append(new)
    if "nextStep" in patch:
        progress["nextStep"] = patch["nextStep"]


class LearningServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, handler, root):
        self.root = Path(root).resolve()
        self.static_root = self.root / "interactive"
        self.progress_lock = threading.Lock()
        super().__init__(address, handler)


class Handler(BaseHTTPRequestHandler):
    server_version = "zero2frontier/1.0"
    protocol_version = "HTTP/1.1"

    # ---------- 响应 ----------

    def respond(self, status, body=b"", content_type="text/plain; charset=utf-8", extra=None, head=False):
        if status >= 400:
            self.close_connection = True
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status >= 400:
            self.send_header("Connection", "close")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if not head and body:
            self.wfile.write(body)

    def fail(self, status, message, head=False):
        self.respond(status, f"{status} {message}\n".encode("utf-8"), head=head)

    def log_message(self, fmt, *args):
        sys.stderr.write(f"{self.log_date_time_string()} {fmt % args}\n")
        sys.stderr.flush()

    # ---------- 路由 ----------

    def do_GET(self):
        self.route_get(head=False)

    def do_HEAD(self):
        self.route_get(head=True)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/progress":
            self.handle_progress_post()
            return
        if parsed.path.startswith("/api/"):
            self.fail(404, "未知接口")
            return
        self.respond(405, "405 静态文件只接受 GET\n".encode("utf-8"), extra={"Allow": "GET, HEAD"})

    def route_get(self, head):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        if path.startswith("/api/"):
            self.handle_api_get(parsed, path, head)
            return
        self.serve_static(path, head)

    # ---------- 静态文件 ----------

    def serve_static(self, url_path, head):
        if "\x00" in url_path or ".." in url_path.split("/"):
            self.fail(403, "禁止访问", head)
            return

        root = self.server.static_root
        rel = url_path.lstrip("/")
        if url_path.endswith("/") or rel == "":
            rel = posixpath.join(rel, "index.html")

        try:
            target = (root / rel).resolve()
            inside = target.is_relative_to(root.resolve())
        except OSError:
            self.fail(404, "找不到文件", head)
            return
        if not inside:
            self.fail(403, "禁止访问", head)
            return
        if target.is_dir():
            self.respond(301, b"", extra={"Location": url_path + "/"}, head=head)
            return
        if not target.is_file():
            self.fail(404, "找不到文件", head)
            return

        try:
            data = target.read_bytes()
        except OSError:
            self.fail(500, "读取失败", head)
            return
        content_type = MIME.get(target.suffix.lower(), "application/octet-stream")
        self.respond(200, data, content_type, head=head)

    # ---------- API ----------

    def handle_api_get(self, parsed, path, head):
        if path == "/api/file":
            values = parse_qs(parsed.query).get("path")
            if not values or not values[0]:
                self.fail(400, "缺少 path 参数", head)
                return
            rel = values[0]
            if rel not in FILE_WHITELIST:
                self.fail(403, "不在白名单内", head)
                return
            target = self.server.root / rel
            if not target.is_file():
                self.fail(404, "文件不存在", head)
                return
            try:
                data = target.read_bytes()
            except OSError:
                self.fail(500, "读取失败", head)
                return
            self.respond(200, data, MIME.get(target.suffix.lower(), "application/octet-stream"), head=head)
            return

        if path == "/api/progress":
            try:
                data = json_bytes(read_progress(self.server.root))
            except (OSError, ValueError):
                self.fail(500, "progress.json 无法读取", head)
                return
            self.respond(200, data, "application/json; charset=utf-8", head=head)
            return

        self.fail(404, "未知接口", head)

    def handle_progress_post(self):
        raw_length = self.headers.get("Content-Length")
        try:
            length = int(raw_length or 0)
        except ValueError:
            self.fail(400, "Content-Length 不合法")
            return
        if length < 0:
            self.fail(400, "Content-Length 不合法")
            return
        if length > MAX_BODY:
            self.fail(413, "请求体过大")
            return

        raw = self.rfile.read(length) if length else b""
        try:
            patch = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.fail(400, "不是合法 JSON")
            return

        with self.server.progress_lock:
            try:
                progress = read_progress(self.server.root)
                apply_patch(progress, patch)
            except ValueError as exc:
                self.fail(400, str(exc))
                return
            except OSError:
                self.fail(500, "progress.json 无法读取")
                return
            progress["updated"] = now_iso()
            try:
                write_progress(self.server.root, progress)
            except OSError:
                self.fail(500, "progress.json 写入失败")
                return

        self.respond(200, json_bytes({"ok": True, "progress": progress}), "application/json; charset=utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description="zero2Frontier 本地学习服务")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--root", default=str(Path(__file__).resolve().parents[1]))
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    if not (root / "interactive").is_dir():
        print(f"找不到 {root / 'interactive'}，请检查 --root", file=sys.stderr)
        return 2

    server = LearningServer((args.host, args.port), Handler, root)
    print(f"学习中心已启动：http://{args.host}:{args.port}/", flush=True)
    print("按 Ctrl+C 停止", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
