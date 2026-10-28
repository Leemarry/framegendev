# NOTICE · 判据来源与许可

本包的文本、技能结构与代码均为本项目原创撰写。
下列公开仓库提供了**方法论与判据的启发**，本包只借鉴思路与判据，**不复制其文案**。

| 来源 | 借鉴内容 | 本包落点 |
| --- | --- | --- |
| `lixiaoxiao9888-create/manju-laoli-skill` | 相邻镜头衔接 5 维度自检（轴线／视线／动作 60–80% 重合／道具状态／景别不连续）、30° 规则、禁止段界七条、段尾优先级、参考接力（尾帧精确延续 vs 状态参考） | `drama-storyboard-director` 第一、二、三节；`storyboard.gates.json` 的 `cut-length`/`coverage` |
| `0xsline/short-drama` | 四层反派（小／中／大／隐藏）与层级引出台词、隐藏反派 ≥3 处伏笔、钩子五类与叠加规则、连续 3 集不同型 | `drama-season-architect` 第一节；`drama-hook-doctor` 第一、三、四节 |
| `zenstory-ai/drama-skills` | 因果升级链、方向性转折六种、出去压力五问、系列弧线四阶段、分集地图九列、集间交接六类、「写成事实不写气氛词」、信息权限三态、证据结论边界 | `drama-season-architect` 第三、四、五、六节 |
| `eternityspring/shuohao-skills` | 结构化中间产物、节拍认领（恰好一次／按顺序／连续）、单句 ≤35 字、4.5 字/秒、±15% 时长、≤3 集/批、拍板卡点、门失败累积 | `drama-novel-adapter` 第五、七节；`storyboard.gates.json` 的 `coverage`；`script.gates.json` 的 `duration`/`line-length` |

## 许可说明

- 上述仓库各自的许可证以其仓库声明为准，本包**未复制**其任何源文件、脚本或大段文案。
- 本包中的门禁实现（`bin/drama-gate.mjs`）为独立编写，未包含第三方代码。
- 若某个来源的许可证不允许衍生，请仅保留「方法」层面的重写实现；本包已是重写实现，不含原文。

## 引用规范

如对外分发本包，请保留本文件。如修改判据，建议在 `VERSION` 中递增 minor 版本，便于追踪行为差异。
