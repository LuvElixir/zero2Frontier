#!/usr/bin/env bash
# 跑全部检查：引擎测试、本地服务测试、浏览器端到端测试。
# 用法：bash scripts/check.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "== 引擎（node --test）"
node --test tests/engine.test.mjs

echo
echo "== 本地服务（python unittest）"
python3 -m unittest discover -s tests -p 'test_server.py'

echo
echo "== 界面（Playwright + 真实服务）"
python3 -m unittest discover -s tests -p 'test_ui.py'

echo
echo "== 静态站点（Playwright + 纯静态服务）"
python3 -m unittest discover -s tests -p 'test_site.py'

echo
echo "全部通过"
