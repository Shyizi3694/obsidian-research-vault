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

- 在 `name` 中写简称。同名论文可在简称后附第一作者姓氏，分别保留唯一的 `paper_id` 和独立的文件名。中英文全称分别写入 `zh` 和 `title`。
- 用一句话把核心方法写入 `method`。这行文字用于清单和检索，缺失时会显示已有的主题或题名。把具体创新写入 `innovation`，悬停或「找节点」时阅读。未核实的内容可留空。
- 在 `pdf_zh` 和 `pdf_en` 中各放一个真实可用的版本链接。缺失的版本留空。清单或论文节点打开选择器后，仍能进入论文卡查阅笔记。若要使用外部 PDF，请保留真实文件并启用 PDF++。

## 论文卡属性示例

```yaml
projects: [Visual-Agent]
routes: [visual]
next_va: ["[[Papers/后续论文卡文件名]]"]
related: ["[[Papers/对照论文卡文件名]]"]
pdf_zh: "[[References/中文文件名.pdf]]"
pdf_en: "[[References/英文文件名.pdf]]"
materials: ["[[References/中文文件名.pdf]]", "[[References/英文文件名.pdf]]", "[[Notes/笔记文件名]]"]
```

正文示例的名称需换成实际存在的文件。三条预设路线标识为 visual、agent、vlm。多项目收录时把多个项目标识放进同一列表。新增路线使用同样的方式加入 routes。

## 如何维护清单和原生图谱

- **项目**　在 `Projects` 下为每个项目建文件夹，插入 Project 模板作为该目录的 `Index.md`。把 `project_id` 和 `name` 中的「项目名」换成实际值。选定唯一的项目标识后保持不变。首页正文只保留 `research-atlas` 的 `dashboard` 代码块，研究问题和长笔记另开文档。全库或项目清单里的「关系图谱」按钮可带入筛选范围。
- **接读**　`next_va` 是 Visual Agent 的建议后继。Breadcrumbs 可由它推导前驱，无需手填 `prev_va`。想为新项目设置独立接读关系，在项目首页的属性加 `next_field: next_memory`，再在论文卡的 `next_memory` 属性填后继双链列表。用项目属性 `order` 存放本项目的有序论文双链，可调整推荐次序。
- **对照**　`related` 可从关系任一端登记。按 **Ctrl + G** 默认进入原生图谱的论文层，可选「全部关系」（混合）「接读顺序」「方法对照」。悬停查看 `method` 与 `innovation`，单击后选择阅读版本或「打开论文卡」。勾选后节点发光并打勾。项目的外部 0、1、2 层分别用于收起外部论文、查看直接关联、再向外展开一层。
- **资料**　论文卡保留 `research-atlas` 的 `materials` 代码块，便可点击「在关系图谱中查看资料」。`materials` 属性列出阅读材料。笔记的 `paper` 属性应指向对应论文卡。笔记中的图片请放进 `Attachments` 后用内部链接关联。
- **路线**　路线卡的 `links` 属性连接其他路线，论文卡的 `routes` 决定成员。按 Ctrl + G 切换到「路线」看跨线关系，切到「原图」查看常规链接。右上角保留原生设置。

图谱增强依赖非公开接口，避免与 Extended Graph 同开。若 Obsidian 升级后显示异常，可关闭 Research Atlas，从 [[Views/Papers.base|备用清单]] 或普通论文卡继续。更多说明见 [[Home/Guide|使用指南]]。
