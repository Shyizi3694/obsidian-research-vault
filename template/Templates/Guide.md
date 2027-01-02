# 在 Obsidian 里添加研究资料

1. 在目标目录新建笔记，按 Ctrl + P，执行「模板：插入模板」。如果笔记处于阅读视图，先按 Ctrl + E 切到编辑视图。
2. 打开笔记右上角菜单，切到源码模式，按下面的示例编辑顶部属性。插入模板前请先给笔记命名。
3. 回到 [[Home/Index|研究总览]] 检查列表和链接。只需在清单中勾选一次，同一论文在不同项目里共用已读状态。图谱按论文卡的 `read` 显示 ✓ 和暖黄光。打开论文或预览不会改变进度。

| 模板 | 保存位置 | 使用方式 |
| --- | --- | --- |
| Paper | Papers | 先搜索论文标识。已有论文直接编辑 projects 和 routes，不新建副本 |
| Project | Projects 下的项目目录 | 建议文件名为 Index。按项目名称修改标题，保留唯一的 project_id |
| Route | Routes | 登记路线标识、核心问题、路线交叉及原因 |
| Reading | Notes | 从笔记的 paper 和论文的 materials 两端各连一次 |

## 清单与预览从哪里取内容

先在 `name` 写简称，`title` 写原题，`zh` 保存中文题名。同名论文可在简称后加第一作者姓氏，分别保留唯一的 `paper_id` 和文件名。填写 arXiv 号时加引号，保留末尾的零。

Atlas 2.3 用英文展示信息。示例库的 34 篇论文按 `paper_id` 读取随插件附带的英文资料，现有卡片不必补齐下面所有属性。要保留中文内容并单独维护英文，请只添加需要的字段。

| 英文属性 | 用途 |
| --- | --- |
| `name_en`、`title_en` | 用于清单和图谱的英文简称、完整英文题名 |
| `authors_en`、`venue_en` | 作者与会议的英文写法 |
| `topic_en` | 简短的研究主题 |
| `summary_en` | 清单的一句话方法概括 |
| `method_en`、`innovation_en` | 悬停预览中的方法与贡献 |

已有中文字段继续保留。相应英文属性可以在本地覆盖公开介绍。新增论文未整理英文概括时，清单可用英文主题或与简称不同的题名补位。仍为空就暂留空白。个人方法和贡献应以读到的论文证据为准，未核实的字段留空即可。

在 `pdf_zh` 和 `pdf_en` 中各放一个真实可用的版本链接。缺失的版本留空。清单或论文节点打开选择器后，仍能进入 **Paper Note** 查阅笔记。若使用外部 PDF，请保留真实文件并启用 PDF++。

## 论文卡属性示例

```yaml
projects: [Visual-Agent]
routes: [visual]
topic_en: "Video retrieval"
summary_en: "Ranks video segments by their similarity to a text query."
next_va: ["[[Papers/后续论文卡文件名]]"]
related: ["[[Papers/对照论文卡文件名]]"]
pdf_zh: "[[References/中文文件名.pdf]]"
pdf_en: "[[References/英文文件名.pdf]]"
materials: ["[[References/中文文件名.pdf]]", "[[References/英文文件名.pdf]]", "[[Notes/笔记文件名]]"]
```

正文示例的名称需换成实际存在的文件。三条预设路线标识为 visual、agent、vlm。多项目收录时把多个项目标识放进同一列表。同一篇论文有多条路线时，主路线放在 `routes` 首位，其他路线依次追加。

## 如何维护清单和原生图谱

- **项目**　在 `Projects` 下为每个项目建文件夹，插入 Project 模板作为该目录的 `Index.md`。把 `project_id` 和 `name` 中的「项目名」换成实际值。选定唯一的项目标识后保持不变。首页正文只保留 `research-atlas` 的 `dashboard` 代码块，研究问题和长笔记另开文档。全库或项目清单里的 **Graph** 按钮可带入筛选范围。
- **接读**　`next_va` 是 Visual Agent 的建议后继。Breadcrumbs 可由它推导前驱，无需手填 `prev_va`。想为新项目设置独立接读关系，在项目首页的属性加 `next_field: next_memory`，再在论文卡的 `next_memory` 属性填后继双链列表。用项目属性 `order` 存放本项目的有序论文双链，可调整推荐次序。
- **对照**　`related` 可从关系任一端登记。按 **Ctrl + G** 默认进入原生图谱的论文层，可浏览全部关系，也可单独看接读顺序或方法对照。悬停查看英文方法与贡献，单击后选择阅读版本或 **Paper Note**。勾选后节点发光并打勾。项目的外部 0、1、2 层分别用于收起外部论文、查看直接关联、再向外展开一层。
- **资料**　论文卡保留 `research-atlas` 的 `materials` 代码块，即可点 **Show Materials in Graph** 进入资料层。`materials` 属性列出阅读材料。笔记的 `paper` 属性应指向对应论文卡。笔记中的图片请放进 `Attachments` 后用内部链接关联。
- **路线**　路线卡的 `links` 属性连接其他路线，论文卡的 `routes` 决定成员。项目与路线可用 `name_en` 指定英文名称，并在 `question_en`、`description_en` 写入英语问题和简介。按 Ctrl + G 切换到 **Tracks** 看跨线关系，切到 **Native** 查看常规链接。右上角保留原生设置。

图谱增强依赖非公开接口，避免与 Extended Graph 同开。若 Obsidian 升级后显示异常，可关闭 Research Atlas，从 [[Views/Papers.base|备用清单]] 或普通论文卡继续。更多说明见 [[Home/Guide|使用指南]]。
