# zero2Frontier · 个人 AI 实验室

按 `CHARTER.md`（章程，唯一真相源）建立的长期学习仓库。

当前：第 1 轮 · 第一课《当你向 AI 发送一句话，究竟发生了什么？》进行中，停在**预测 1**，等待学习者参与。

## 打开学习中心

```bash
cd zero2frontier
python3 scripts/serve.py            # http://127.0.0.1:8765/
```

| 入口 | 地址 |
|---|---|
| 学习中心（概览 / 知识地图 / 路线图 / 进度与问题） | <http://127.0.0.1:8765/> |
| 第一课实验台 | <http://127.0.0.1:8765/lesson01/> |
| 三模式对照 | <http://127.0.0.1:8765/lesson01/?tab=compare> |

- 服务只监听 `127.0.0.1`，静态文件只从 `interactive/` 读。
- 唯一会写盘的是 `POST /api/progress`，只写 `learner/progress.json`（字段白名单 + 校验 + 原子写入）。
- 深色模式跟随系统设置，没有手动开关。

## 视觉与字体

- 纸与墨：暖奶油底 + 浓咖啡墨，鼠尾草绿只做点缀；颜色优先承担语义（绿 = 真实、黄 = 简化、蓝 = 模拟、红 = 失败、灰 = 未打开）。
- 自托管字体在 `interactive/fonts/`：Fraunces（标题）、Geist（正文）、Geist Mono（代码），都是 SIL OFL 1.1 许可的 latin 子集（许可全文在 `interactive/fonts/LICENSE-OFL.txt`，线上站点一并发布）；中文落到系统字体（PingFang SC / Songti SC / Noto CJK）。网站不向任何第三方请求字体。
- 主要容器用双层倒角（内芯 + 外环 + 发丝线）；导航是浮动胶囊，播放条是浮动岛，都不贴边。
- 播放岛按第一课右栏居中（不压左侧参数面板），离底 72px：线上平台水印固定在右下角，控件不会被它盖住。页脚的开发者链接跟在说明文字后面，不推到最右，同一个原因。
- 动效只用 `transform` / `opacity`，缓动是自定义 cubic-bezier；入场动画只在首次渲染时播放一次。
- 两个页面的页脚都有开发者的 GitHub 链接：<https://github.com/LuvElixir>。

## 验证

```bash
bash scripts/check.sh
```

| 套件 | 命令 | 用例数 |
|---|---|---|
| 引擎 | `node --test tests/engine.test.mjs` | 55 |
| 本地服务 | `python3 -m unittest discover -s tests -p 'test_server.py'` | 22 |
| 界面（真实浏览器 + 真实服务） | `python3 -m unittest discover -s tests -p 'test_ui.py'` | 50 |
| 静态站点（真实浏览器 + 纯静态服务） | `python3 -m unittest discover -s tests -p 'test_site.py'` | 9 |

界面测试跑在临时根目录上（`interactive/` 软链到真实界面，`curriculum/`、`learner/` 是副本），不会改动真实的学习进度。静态站点测试先打包到临时目录，再用标准库的静态文件服务提供它，模拟纯静态托管。

## 发布成公开网站

```bash
python3 scripts/build_site.py        # 生成 site/（38 个文件，约 338 KB）
```

`site/` 是不依赖本地服务的纯静态站点：数据从 `data/` 读，进度存在访问者浏览器里。已发布在 <https://zero2frontier.space.mcode.cn>；旧网址 <https://ai-mastery-lab.space.mcode.cn> 仍然可用。

- 线上与本地的差别只有一处：线上进度存在浏览器 localStorage，不会写回 `learner/progress.json`，两边进度是分开的。
- 线上只有界面、3 个字体文件与 6 个数据文件，不含章程、学习者画像、日志、脚本与测试。
- 改线上内容：重新打包，然后原位更新（带上次部署的 node_id，不换主域名）。

## GitHub

<https://github.com/LuvElixir/zero2Frontier>（公开，MIT）。`site/` 是生成物，不入库。

## 目录

```text
zero2frontier/
├── CHARTER.md            章程（唯一真相源；标题与目录示例随改名更新，规则未改）
├── AGENTS.md             导师工作约定（每次会话必读）
├── README.md
├── curriculum/           课程主线：知识地图、优先级、路线图
├── learner/              学习者状态：画像、进度、掌握等级、问题、复习队列
├── lessons/              每一课：说明、性质标注、预测清单、证据
├── interactive/          学习中心与各课实验台（原生 ES modules，没有构建步骤）
│   ├── fonts/            自托管字体（Fraunces / Geist / Geist Mono，OFL）
│   ├── css/app.css       视觉系统（设计约定写在文件头部）
│   ├── js/               学习中心
│   └── lesson01/         第一课：engine/（引擎）、ui/（界面）、data/（语料与环境）
├── site/                 静态站点打包产物（由 scripts/build_site.py 生成，不入库）
├── journal/              每次会话的记录
├── scripts/              serve.py（本地服务）、build_site.py（打包）、check.sh（全部检查）
└── tests/                四套测试
```

## 与章程目录结构的偏差

章程第 14 节给的是「尽量采用」的结构。实际偏差只有四处，理由都是「单一真相源」或「不预先创建空文件」：

| 章程 | 实际 | 理由 |
|---|---|---|
| `curriculum/prerequisites.json` | 合并进 `knowledge-graph.json` 的 `prereqs` | 先修关系和节点放在一起，图谱才能自洽 |
| `learner/questions.md` | `learner/questions.json` | 学习中心直接读它 |
| `dashboard/` | 由 `interactive/` 承担 | 学习中心本身就是入口 |
| `experiments/`、`challenges/`、`projects/`、`research/`、`assessments/`、`shared/`、`learner/misconceptions.md`、`learner/knowledge-gaps.md` | 暂不创建 | 还没有真实内容，用到时再建 |

## 环境

macOS 27.0.1（arm64，Apple M5，16 GB）· Python 3.12.13 · Node v24.16.0 · git 2.54.0 · Playwright + Chromium。

没有模型 API 密钥，也没有本地模型。第一课使用透明、可复现的教学实现，并在界面上逐层标注性质（真实计算 / 简化实现 / 概念模拟 / 示意数据 / 本课未打开）。
