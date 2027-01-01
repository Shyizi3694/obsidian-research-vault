# 在 Obsidian 里添加研究资料

1. 在目标目录新建笔记，按 Ctrl + P，执行「模板：插入模板」。如果笔记处于阅读视图，先按 Ctrl + E 切到编辑视图。
2. 打开笔记右上角菜单，切到源码模式，按下面的示例编辑顶部属性。插入模板前请先给笔记命名。
3. 回到 [[Home/Index|研究总览]] 检查列表和链接。只需在清单中勾选一次，同一论文在不同项目里共用已读状态。

| 模板 | 保存位置 | 使用方式 |
| --- | --- | --- |
| Paper | Papers | 先搜索论文标识。已有论文直接编辑 projects 和 routes，不新建副本 |
| Project | Projects 下的项目目录 | 建议文件名为 Index。按项目名称修改标题，保留唯一的 project_id |
| Route | Routes | 登记路线标识、核心问题、路线交叉及原因 |
| Reading | Notes | 从笔记的 paper 和论文的 materials 两端各连一次 |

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

- **清单**　嵌入项目首页时只统计该页 project_id 对应的论文。直接打开 [[Views/Papers.base|清单]] 查看全库。
- **论文图**　悬停查看方法和贡献，点击进入论文。选择「阅读前后继」查看有向顺序，选择「方法对照」只看可比较的工作。完整图中的两类连线由属性区分。
- **路线图**　用路线卡的 links 字段关联其他路线。路线卡中嵌入的列表按 route_id 汇集论文，论文不必另抄一份。
- **资料图**　当前论文的 materials 决定展开哪些笔记和文件。新增图片或批注后，如需在本层直接看到，请补一条链接。
- **前后继**　next_va 是 Visual Agent 的接读建议。Breadcrumbs 根据它反推前驱，无需手填 prev_va。方法对照可在任一端登记。关系不代表真实引用。

将论文或路线加入其他项目时，保留原来的稳定标识和关系。新项目若需要自己的接读顺序，请为该项目配置独立字段和图谱视图，避免改动 next_va。
