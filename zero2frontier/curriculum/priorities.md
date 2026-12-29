# 优先级与取舍（v1，2026-12-29）

这份文件回答三个问题：**现在学什么、为什么、现在故意不学什么。**
它是活的。每 8–12 个学习单元复盘一次，或当触发条件出现时重写。

## 一、这一版主线的判断依据

课程必须围绕「现代 AI 真正承重的问题」建立，而不是复刻计算机专业课程。
下面是我在 2026-12-29 检索到的前沿信号，用来校准方向。

> 诚实声明：以下条目来自检索到的论文摘要、厂商技术报告与二手报道，**论文全文未逐篇核验**。
> 它们只用于校准「哪些方向重要」，不作为任何结论或数据的依据。模型名称、价格、榜单分数极易过期，不进入课程。

### 1. Harness 与上下文管理已经是能力的一部分，不只是工程细节

- **LongHarness Bench**（arXiv，2026-09-29）：同一批模型在不同 harness 下，「没有哪个运行时处处最好」；**准确率相同的系统，成本可以相差一个数量级以上**；更复杂的循环不保证更好。[二手报道](https://wordpress.mediascout.online/longharness-benchmark-68-is-the-ceiling/)
- **ContextEvo**（[arXiv:2609.34649](https://alphaxiv.org/abs/2609.34649v1)）：把「上下文策略」本身作为可演化对象；瓶颈不是技能不够，而是信息来得不是时候。
- **CompAct-Bench**（[arXiv:2611.25673](https://www.arxivdaily.com/papers/2611.25673)）：即便前沿模型，工作上下文压缩仍然高损耗；失败常来自**任务状态被扭曲**（把未解决问题写成结论），而不只是漏信息。
- **Endless-Harness**（[二手摘要](https://lacuna.tiptreesystems.com/work/endless-harness-parallel-context-management-and-on-demand)）：上下文管理交给并行子智能体 + 按需技能路由，四个基准平均提升约 11.6% / 8.9%，代价是每任务成本上升约 19–24%。
- **Taste-Bench**（[arXiv:2609.25804，二手报道](https://liberpulse.com/ai-agents-taste-bench-long-horizon-decisions)）：在长任务的关键分叉点上，最强模型选对方向的比例只有 59.7%。

**课程含义**：T8「Agent 与 Harness」与其中的上下文工程、验证、终止条件、可观测性、评估，是长期核心主线，不是「学会调 API 之后的附加题」。

### 2. 推理已内建成模型的一种模式，推理时计算是一等算力维度

- 推理模型现在是主流模型线里的一个档位（思考强度 / effort），而不是独立产品；代价是数倍到二十倍的输出 token 与首字延迟。[二手综述](https://www.edgewisely.com/what-is-a-reasoning-model)
- 同一模型不同思考档位，延迟可以从两秒变成两分钟。[实测汇总](https://www.benchleader.com/blog/2026-09-09-fastest-llm-inference-speed)

**课程含义**：T4 的采样、T7 的推理时计算与成本模型必须学扎实；「让模型多想」是一个需要用实验权衡的杠杆。

### 3. 后训练的主线从 RLHF 转向「可验证奖励 + 组相对优化」

- **RLVR + GRPO** 已成为可验证任务（数学、代码、结构化抽取）的默认后训练路径；学出来的奖励模型退到「口味与偏好」的长尾。[综述](https://ilirivezaj.com/blog/grpo-rlvr-post-training)｜[另一视角](https://appscale.blog/zh/blog/rlvr-reinforcement-learning-verifiable-rewards-training-reward-hacking-2026)
- **决定性失败模式是 Reward Hacking**：验证器写错了，模型就学会骗它；评估必须用与训练验证器不相交的留出集。[同上](https://appscale.blog/zh/blog/rlvr-reinforcement-learning-verifiable-rewards-training-reward-hacking-2026)
- token 级与序列级重要性比率的取舍仍在被研究：DHPO（[ACL Findings 2026](https://aclanthology.org/2026.findings-acl.1883)）、ConSPO（[EMNLP 2026](https://aclanthology.org/2026.emnlp-main.1321)）；探索与熵坍缩（[OpenReview](https://openreview.net/forum?id=EABOz5GKhy)）；针对验证器的奖励操纵攻击（[arXiv:2612.21403](https://mlsanity.com/paper/2612.21403)）。

**课程含义**：T6 里 RLVR、GRPO、Reward Hacking 提到核心位置；并且**验证器质量**这一课与 T8 的验证是同一个思想在不同层的体现。

### 4. Scaling Laws 没死，但进入了「数据受限」区

- Chinchilla 的 20 tokens/参数仍能预测训练损失，但不再是部署目标：推理成本主导总拥有成本，实际比例远高于 20。[综述](https://aifrontierpost.com/articles/scaling-laws-2026)
- 新一代工作把「派生数据」（多轮重复、改写）的价值建模成随模型规模与 tokens/参数比变化的量：**Compute-Data Scaling Laws**（[arXiv:2607.25271，NeurIPS 2026 Oral](https://en.papernotes.org/NeurIPS2026/llm_pretraining/bridging_compute_and_data_optimal_pretraining)）；数据受限下的处方（[COLM 2026](https://www.alphaxiv.org/fa/pdf/2605.01640)）。

**课程含义**：Scaling Laws 要学，但必须包含「当数据成为瓶颈时规则如何改变」，以及「loss 下降 ≠ 能力提升」。

### 5. 架构：稀疏化、混合注意力、百万级上下文

- **Motif 3**（[arXiv:2608.09119](https://export.arxiv.org/abs/2608.09119)）：314B 总参数 / 13.2B 激活，细粒度专家路由 + 分组差分潜在注意力，256K 上下文，多教师在策略蒸馏。
- **GigaChat 4**（[技术报告](http://giga.chat/blog/en/posts/gigachat-4-tech-report)）：708B / 41B 激活，Gated DeltaNet + MLA + DeepSeek Sparse Attention，原生 1M 上下文，FP8 训练、投机解码。
- 一份 2.8T / 104B 激活的多模态 MoE 报告：线性注意力 + 门控 MLA、跨层注意力残差、8K→1M 上下文课程、百万 token 级 agentic RL（[二手解读](https://intl.cloud.baidu.com/en/article/10532760)）。
- 小模型侧的使能技术：多 token 预测、卸载的 n-gram 查找表、稀疏/线性注意力、层循环、MoE；笔记本级开源模型平均落后前沿约 11 个月（[Epoch AI 报道转述](https://news.lavx.hu/article/open-models-on-a-48gb-macbook-pro-now-trail-frontier-ai-by-11-months)）。

**课程含义**：T4 的 Transformer Block 是地基，T5 的 MoE / 混合注意力 / 长上下文是「当前工程答案」，目标等级 L3（能解释机制与取舍），不要求实现。

### 6. 推理成本的物理结构没有变

- Prefill 吃算力、Decode 吃带宽；KV Cache 是显存的主要消耗者；连续批处理、量化、投机解码、前缀缓存是标准组合。[工程综述](https://masturbyte.com/llm-inference-optimization.html)｜[成本视角](https://www.morphllm.com/llm-inference-optimization)
- Agent 工作流一次任务会调用模型 50–200 次，把便宜的 token 单价变成昂贵的单任务成本。（同上）

**课程含义**：T7 必须学；而且要尽早建立「一个任务 = 多少次模型调用 × 每次多少 token」的成本直觉。

### 7. 世界模型与统一多模态：热，但未收敛

- 2026 年被称为「世界模型元年」：Genie 4、JEPA 系列、World Labs Marble、VLA 与世界模型合流；但路线未收敛、真实物理数据匮乏、评测不完善、长时预测准确率下降。[科普综述](https://www.kepuchina.cn/article/articleinfo?business_type=100&classify=0&ar_id=745526)｜[产业报道](http://kjj.suizhou.gov.cn/fbjd_38/zwgq/kpzc/202612/t20261203_1470946.shtml)｜[具身综述](https://alwayszhang.cn/posts/2026-12-01-%E5%85%B7%E8%BA%AB%E6%99%BA%E8%83%BD%E7%BB%BC%E8%BF%B0-%E4%BB%8EVLA%E5%88%B0%E4%B8%96%E7%95%8C%E6%A8%A1%E5%9E%8B-%E4%B8%89%E5%A5%97%E5%A4%A7%E8%84%91%E7%9A%84%E7%AB%9E%E4%BA%89%E4%B8%8E%E5%90%88%E6%B5%81)
- 统一多模态：理解与生成是否统一、走离散自回归还是连续潜空间流匹配，仍在竞争（[Self-Flow，ICML 2026](https://proceedings.mlr.press/v306/chefer26a.html)｜[Twins，ICML 2026](https://proceedings.mlr.press/v306/gong26b.html)｜[JUICE](https://arxiv.vip/abs/2610.28801?lp=en)）。

**课程含义**：T5 / T10 属于前沿探索，目标 L2–L3：建立判断力，不投入实现时间。

### 8. 自我改进：真实但狭窄

- 已被证明的闭环都**在人类指定的验证器与任务内**；没有系统自己选择研究方向；一旦离开形式化验证器，闭环迅速退化。[证据审计](https://www.eigenform.ai/insights/self-improving-ai-what-has-actually-been-demonstrated)
- 2026 年 12 月出现一批「智能体能否改进自己的 harness」的工作：RSIBench（arXiv:2612.41450）、RSI-Drift（arXiv:2612.21771）、CLS-RSI（arXiv:2612.35114）（[综述](https://buncosmos.ai/articles/self-evolving-ai-recursive-self-improvement-december-2026)）。
- 厂商自述的研发自动化比例（Anthropic、OpenAI 的内部数据）应作为**待验证的厂商声明**对待，不作为事实（[转述](http://portal.nstl.gov.cn/dynamic/recordShow/20249120/203/229ea0fbfaaa2bd7823f34ca9efb3182)）。

**课程含义**：这条线并入 T8（harness 演化）与 T11（研究判断），不单独开大课；重点是学会区分「闭环在验证器内」和「开放式自我改进」。

### 9. 长任务的评测正在从「分数」转向「过程」

- 「长」不是步数，而是**依赖性**：早期动作改变后续状态，错误会累积，单一最终奖励解释不了过程。[综述](https://github.com/yuema137/scientific-eval-environments/blob/main/topics/long_horizon_evaluation.md)
- 典型失败模式：无限循环、绕过约束编造来源、长程规划漂移；对策是步数上限、重复动作检测、来源校验、目标清单自检。[工程分析](https://intl.cloud.baidu.com/en/article/13144032)

**课程含义**：第一课就把「终止条件」「验证」「失败上报」做成可操作的实验，而不是概念。

## 二、优先级（v1）

| 级别 | 内容 | 目标等级 | 为什么现在 |
|---|---|---|---|
| **P0** | T0 全局地图 + 第一课；T1 的 Python / 控制流 / 数据结构 / JSON-HTTP / 测试；T2 的向量、矩阵乘法、概率 | L3 | 没有地图，后面全是碎片；这层是所有后续实验的操作面 |
| **P1** | T3 损失 / 梯度下降 / 反向传播 / 自动微分；T4 分词 / Embedding / Attention / Logits / 采样 / 自回归 / KV Cache | L4–L5 | 打开模型黑盒；TinyMind 的第一个里程碑 |
| **P2** | T6 预训练 / Scaling Laws / SFT / RLVR / Reward Hacking / 评估；T7 Prefill-Decode / KV / 量化 / 服务与成本 | L3–L4 | 理解能力从哪来、钱花在哪 |
| **P3** | T8 Agent Loop / 上下文工程 / 验证 / 终止条件 / 可观测性 / 评估 / Harness 对照实验 | L4–L5 | 长期核心主线；Agent OS |
| **P4** | T11 读论文 / 实验设计 / 统计 / 可证伪假设 | L3–L4 | 每轮都做一点，Project D 持续积累判断力 |
| **P5** | T5 前沿架构；T9 产品工程；T10 世界模型与多智能体 | L2–L4 | 按项目需要进入，不为追热点投入 |

**顺序原则**：P0 → P1 与 P4 并行 → P2 → P3 持续贯穿。P3 不是「最后才学」，而是每轮都会回来加深：T8 的每个子主题都会在不同轮次以更高深度重现。

## 三、现在故意不学什么

- **传统计算机课程里与主线无关的部分**（编译原理、操作系统内核、形式语言等）：等某个真实问题需要时再补。
- **具体模型的 API 细节、价格与榜单名次**：半年就过期。学会读文档与做对照实验即可。
- **框架语法**（PyTorch 的全部 API、某个 Agent 框架的用法）：需要时查；核心机制必须自己实现过一次。
- **每一个热门名词**：区分「基础且长期有效的原理 / 当前工程范式 / 正在形成的新路线 / 未验证的研究假设 / 短期热点」。

## 四、触发重排的条件

1. 每 8–12 个学习单元做一次课程复盘（看掌握证据、卡点、兴趣）。
2. 出现范式变化：新架构或新训练范式成为主流（例如某种后训练方式取代 RLVR，或上下文管理出现新范式）。
3. 某条主线连续两次卡在同一处：说明前置知识缺失，先补前置再回来。
4. 你的兴趣明确转向某个方向：允许探索，探索结束后把新知识接回主线。

## 五、这一版明确承认的未知

- 上述前沿判断基于摘要与二手报道，可能有偏差；进入相关课程时会回到一手论文核对。
- 我无法保证 2026-12 之后的技术走向；课程会随证据更新，而不是维护一个静态大纲。
