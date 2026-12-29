#!/usr/bin/env python3
"""把学习中心打包成一个不依赖本地服务的静态站点，用于公开发布。

    python3 scripts/build_site.py                 # 输出到 site/
    python3 scripts/build_site.py --out some/dir

规则：

- 只复制界面真正用到的文件：interactive/ 下的全部静态文件，加 6 个数据文件（放到 data/）。
- 不复制章程、学习者画像、日志、复习队列、脚本与测试——它们不是站点的一部分。
- 把根绝对路径（/、/lesson01/）改写成相对路径，站点放在子路径下也能工作。
- 把 js/lib/api.js 换成 scripts/site_api.js：数据从 data/ 读，进度存在浏览器 localStorage。
- 任何一处改写找不到原文就报错退出；改写后再扫一遍，站点里不允许留下根绝对路径或 /api/。

与本地版的差别只有一处：进度不再写进 learner/progress.json，而是存在浏览器里。
"""

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "site"

DATA_FILES = [
    "curriculum/knowledge-graph.json",
    "curriculum/priorities.md",
    "curriculum/roadmap.md",
    "learner/mastery.json",
    "learner/progress.json",
    "learner/questions.json",
]

# (相对路径, 原文, 改写)。原文必须在文件里恰好出现一次，否则报错——宁可失败，也不生成悄悄坏掉的站点。
REWRITES = [
    ("index.html", 'href="/"', 'href="./"'),
    ("lesson01/index.html", 'href="/"', 'href="../"'),
    ("js/app.js", "const href = `/lesson01/?mode=", "const href = `lesson01/?mode="),
    ("js/app.js", 'href="/lesson01/"', 'href="lesson01/"'),
    ("js/app.js", 'href="/lesson01/?tab=compare"', 'href="lesson01/?tab=compare"'),
]

# 改写后不允许再出现的写法。
FORBIDDEN = [
    (re.compile(r'(?:href|src)\s*=\s*"/'), "根绝对路径"),
    (re.compile(r'fetch\(\s*[\'"]/'), "根绝对 fetch"),
    (re.compile(r'[\'"]/api/'), "本地服务接口"),
    (re.compile(r'url\(\s*/'), "根绝对 CSS 资源"),
]

SCAN_SUFFIXES = {".html", ".js", ".css"}


def prepare_out(out, allow_replace):
    if not out.exists():
        out.mkdir(parents=True)
        return
    if not out.is_dir():
        raise ValueError(f"{out} 不是目录")
    if not any(out.iterdir()):
        return
    looks_built = (out / "index.html").is_file() and (out / "js" / "lib" / "api.js").is_file()
    if not (allow_replace and looks_built):
        raise ValueError(f"{out} 已存在且不是空目录；换一个 --out，或先删掉它")
    shutil.rmtree(out)
    out.mkdir(parents=True)


def copy_site(out):
    shutil.copytree(
        ROOT / "interactive",
        out,
        dirs_exist_ok=True,
        ignore=shutil.ignore_patterns(".DS_Store", "__pycache__", "*.pyc"),
    )
    for rel in DATA_FILES:
        src = ROOT / rel
        if not src.is_file():
            raise FileNotFoundError(f"缺少数据文件：{rel}")
        if src.suffix == ".json":
            json.loads(src.read_text(encoding="utf-8"))
        dst = out / "data" / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    shutil.copy2(ROOT / "scripts" / "site_api.js", out / "js" / "lib" / "api.js")


def rewrite(out):
    for rel, old, new in REWRITES:
        path = out / rel
        if not path.is_file():
            raise FileNotFoundError(f"缺少界面文件：{rel}")
        text = path.read_text(encoding="utf-8")
        count = text.count(old)
        if count != 1:
            raise ValueError(f"{rel} 里「{old}」出现了 {count} 次（应当恰好 1 次），改写规则需要更新")
        path.write_text(text.replace(old, new), encoding="utf-8")


def scan(out):
    problems = []
    for path in sorted(out.rglob("*")):
        if not path.is_file() or path.suffix not in SCAN_SUFFIXES:
            continue
        text = path.read_text(encoding="utf-8")
        for pattern, label in FORBIDDEN:
            for match in pattern.finditer(text):
                line = text.count("\n", 0, match.start()) + 1
                problems.append(f"{path.relative_to(out)}:{line} 仍有{label}：{match.group(0)}")
    if problems:
        raise ValueError("改写后仍有问题：\n  " + "\n  ".join(problems))


def build(out):
    prepare_out(out, allow_replace=(out == DEFAULT_OUT.resolve()))
    copy_site(out)
    rewrite(out)
    scan(out)
    files = [p for p in out.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files)
    print(f"静态站点已生成：{out}")
    print(f"  文件 {len(files)} 个，共 {size / 1024:.1f} KB")
    print(f"  改写 {len({rel for rel, _, _ in REWRITES})} 个文件里的 {len(REWRITES)} 处根绝对路径")
    print(f"  数据文件 {len(DATA_FILES)} 个；js/lib/api.js 已换成静态版（进度存在浏览器 localStorage）")


def main(argv=None):
    parser = argparse.ArgumentParser(description="把学习中心打包成纯静态站点")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    args = parser.parse_args(argv)

    out = Path(args.out).resolve()
    try:
        build(out)
    except (FileNotFoundError, ValueError, json.JSONDecodeError) as exc:
        print(f"打包失败：{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
