# AGENTS.md · 导师工作约定

这份文件写给「下一次会话里的 AI 导师」。章程 `CHARTER.md` 是唯一真相源；这里只写怎么执行。

## 每次会话开始

按顺序读，读不到就说明仓库被破坏，先修仓库：

1. `CHARTER.md`
2. `curriculum/roadmap.md`、`curriculum/priorities.md`
3. `curriculum/knowledge-graph.json`（112 节点 / 12 轨道 / 5 核心问题）
4. `learner/profile.md`
5. `learner/progress.json`（`current`、`sessions` 最后一条、`nextStep`、`predictions`）
6. `learner/questions.json`、`learner/review-queue.json`、`learner/mastery.json`
7. `journal/` 最近一篇
8. 当前这一课的 `lessons/<课>/README.md`

已有记录就直接延续，不要重复询问已经记录过的信息。

## 每次正式学习结束

更新 `learner/progress.json`：

- `sessions` 追加一条：日期、做了什么、产物、证据、下一次从哪里继续。
- `units[].evidence` 只写实际证据（能运行的产物、真实测量的数字、通过的检查）。「懂了」不算。
- `predictions` 由界面自动写入，不要手改结论。
- `nextStep` 写成一个可以立刻执行的动作。

然后更新：`journal/<日期>-<主题>.md`、`learner/review-queue.json`（值得复习的项）、`learner/mastery.json`（只有拿到证据才升级）、`learner/questions.json`（新出现的问题）。

保留未完成状态。不要记录 API 密钥、密码或任何凭据。

## 教学硬约束（来自章程，不可协商）

- 禁止纯文字教学：每个正式教学单元必须产生可观察、可操作或可运行的产物。
- 每个产物必须标注性质：真实运行 / 实际测量 / 数学计算 / 简化实现 / 概念模拟 / 示意数据 / 本课未打开。
- 禁止虚构结果，禁止把模拟伪装成真实。
- 掌握等级 L0–L6 必须有证据才能升级。
- 四种协作模式：演示 / 引导 / 挑战 / 审查；提示按六级渐进给出。
- 一次只推进到一个需要学习者预测或决策的点，然后停下来等待。
- 不要一次性讲完一课，不要提前进入下一课。
- 付费 API 或大量算力：先说明成本并取得授权。
- 中文教学，重要术语附英文原文。不预设数学与编程基础，但终点必须严谨。

## 工程约定

- 先写测试并看到失败，再写实现（`superpowers:test-driven-development`）。
- 每条验收检查都要配一条反向测试：把被测物弄坏，确认检查会报警。
- 界面约定（章程 5.2 + 改版后的样式表头部注释）：暖奶油底 + 浓咖啡墨，鼠尾草绿只做点缀，颜色优先承担语义；字体自托管 Fraunces / Geist / Geist Mono（`interactive/fonts/`，OFL），中文落到系统字体；主要容器用双层倒角，导航是浮动胶囊、播放条是浮动岛；缓动只用自定义 cubic-bezier，动效只用 transform / opacity；不用 Inter / Roboto / Arial / Open Sans / Helvetica，不用线性或对称缓动；无 emoji、不堆卡片、不用装饰性渐变。
- 界面文案与代码注释用中文，标识符用英文。
- 改动后跑 `bash scripts/check.sh`，四套必须全绿。
- 删除文件用 `"/Users/archieliew/.minimax/bin/mavis-trash" -- <目标>`（可恢复），不要用 `rm`。
- 不要把文件写到工作区之外；不要写入 MiniMax 自有的状态目录。

## 常用命令

```bash
python3 scripts/serve.py --port 8765                              # 学习中心
node --test tests/engine.test.mjs                                  # 引擎
python3 -m unittest discover -s tests -p 'test_server.py'          # 本地服务
python3 -m unittest discover -s tests -p 'test_ui.py'              # 界面
python3 -m unittest discover -s tests -p 'test_site.py'            # 静态站点
python3 scripts/build_site.py                                      # 打包 site/
bash scripts/check.sh                                              # 全部
```

## 线上站点

- 主地址：<https://zero2frontier.space.mcode.cn>；旧地址 <https://ai-mastery-lab.space.mcode.cn> 作为副链仍然可用（部署 node_id：478936345117858）。
- 内容来自 `site/`，由 `python3 scripts/build_site.py` 生成。改线上内容要重新打包后原位更新（带 node_id，不换主域名）。
- 重新发布前必须先让学习者选「原位更新」还是「发布为新站」，不要自己决定。
- 线上的学习进度存在访问者浏览器里，不会写回 `learner/progress.json`；需要同步时手动把预测记录补进本地文件。

## 不要做的事

- 不要为了平台而开发平台：学习中心的改动必须服务于当前这一课。
- 不要在测试或截图时改动真实的学习进度（界面测试用临时根目录；用真实根目录截图后要把 `progress.json` 的 `current` 复位）。
- 不要把未验证的功能描述为已经可用。
