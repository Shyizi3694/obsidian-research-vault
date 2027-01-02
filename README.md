# Research Atlas 2.3 · Obsidian 论文路线库

在 Index 按研究路线浏览论文，在 Obsidian 原生关系图谱中追踪方法与阅读顺序。Visual Agent 示例库含 **34 篇论文**，分为 Visual Agents、General Agents 和 Vision-Language Models 三条路线。

[下载 2.3.0 公开重建套件](https://github.com/Shyizi3694/obsidian-research-vault/archive/refs/tags/v2.3.0.zip)　·　[首次安装](#windows-首次安装)　·　[旧库升级](#旧库升级)　·　[私人备份与换机](#私人备份与换机)

## 2.3 快速上手

1. 打开 `Home/Index`，搜索 `VideoAgent`。看简称中的 Fan 和 Wang 区分同名论文。论文简称使用主路线色，方法概括采用较淡的文字，右侧是路线名。缩窄分栏后，方法移到下一行。
2. 悬停或将焦点移到论文上按空格，查看英文方法与贡献。单击条目或 **Continue Reading**，选择 **Chinese PDF**、**Original PDF** 或 **Paper Note**。公开安装只有英文原文，私人译文可以从自己的备份恢复。
3. 点 **Graph** 带入当前结果，或按 Ctrl + G 查看原生图谱。单击论文节点也会出现同一选择器。拖动节点可调整布局。需要查看笔记或附件时，在论文卡点击 **Show Materials in Graph**。
4. 读完后点行首圆圈，图谱节点会带上 ✓ 和暖黄色光晕。再次点击撤销。打开文件或预览不改进度。同一篇论文在多个项目中共享一张卡和一份阅读记录。

| 当前焦点 | 键盘操作 |
| --- | --- |
| 搜索框与清单 | ↓ 进入结果，↑ ↓ 浏览。正文上按空格预览，Enter 选版本。圆圈上按空格切换进度 |
| Filters | 阅读状态分段控件用方向键切换。菜单中按 ↑ ↓ 移动，Enter 确认，Esc 取消 |
| 阅读选择器 | ← → 切换可用版本，Tab 或 Shift + Tab 移动焦点，Enter 确认，Esc 返回 |
| Find Node | ↑ ↓ 浏览结果，Enter 打开选中项，Esc 退出 |

## 英文界面与本地资料

**界面与检索。** Atlas 的清单、增强图谱、命令与阅读选择器使用英文。Obsidian 自己的菜单、右侧原生图谱设置和 **Native** 视图保留原语言和原文件名。英文界面不改写已有的中文论文卡和笔记，可继续用卡片中已有的中文词检索。

**离线英文资料。** 34 篇示例的英文信息随插件提供，按 `paper_id` 关联。需要自定义时可在论文卡补充 `summary_en`、`method_en`、`innovation_en` 等属性。新增论文尚未填写英文方法时，优先显示英文主题或不重复的英文题名，都缺失时留空。参见[新增论文和英文属性](template/Templates/Guide.md)。

**字体与外观。** Windows 优先使用 Segoe UI Variable Text，macOS 由系统提供 SF Pro，其他平台按本机可用字体回退。无需单独安装字体。工具栏、浮动预览和选择器采用适配深浅主题的玻璃效果。按 Ctrl + P 执行 **Toggle Simplified Appearance** 可切换简化外观。减少透明度时也可通过 ✓ 辨认已读节点。

## 清单与图谱

- **查找论文**　全库入口为 `Home/Index`，项目入口为 `Projects/Visual-Agent/Index`。使用 **All Tracks** 按路线筛选，**Filters** 可选择阅读状态、问题路径或排序。**Continue Reading** 指向当前结果中排在最前的未读论文。[查看五条问题路径](template/Home/Guide.md#五条问题路径)
- **理解图谱**　按 Ctrl + G 进入 **Papers**。示例项目共有 110 对不同关系，含 58 条接读建议和 71 对方法对照，其中 19 对重合，混合视图优先显示接读方向。阅读建议与论文之间的真实引用需分开判断。
- **局部探索**　用 **Graph** 从清单带入结果，使用 **Find Node** 找到论文并查看直接关联。空间不足时，可从这里查看完整预览。**Materials** 显示单篇论文的文件与笔记，**Tracks** 展示路线联系，**Native** 回到原生图谱。
- **跨项目查看**　选择项目后，外部 0 层仅看项目成员，1 层看直接相邻的外部论文，2 层再向外一步。外部论文不增加项目进度。路线层还可在多个项目间显示项目与路线的联系。

**公开与私人内容。** 公开仓库包含插件源码、模板、书目、英文介绍和重建工具。**首次公开重建从零篇已读开始**。文献 PDF、笔记、私人摘要、批注、实际阅读状态、工作区和第三方插件程序留在公开仓库之外。

## Windows 首次安装

1. 安装 [Obsidian](https://obsidian.md/download) 桌面版 1.14.0 或更高版本，以及 [Python](https://www.python.org/downloads/) 3.10 或更高版本。脚本只用标准库，检查 `py -3 --version` 或 `python --version` 能找到解释器。
2. 用 Git 克隆本仓库，或通过 GitHub 的 **Code → Download ZIP** 下载并完整解压。保留 `template/.obsidian`。**不要把代码目录当作 Vault 打开。**
3. 关闭准备维护的 Vault，双击 `Setup.cmd`。依次指定独立的 Vault 文件夹、真实 PDF 根目录、可选的私人 ZIP。第一次建议用空的 Vault 目录。默认在 D 盘分别创建 `AI-Research-Vault` 和 `AI-Research-Documents`，没有 D 盘时改用用户主目录。已有 PDF 可放在指定的文献根目录下。目录可以包含空格和中文。
4. 完成后在 Obsidian 中选择「打开本地仓库」，直接选择第一个文件夹。先检查插件来源，信任后再按应用提示允许社区插件。脚本不会更改其他 Vault、系统信任设置或自动登录。社区插件具备与应用相同的访问权限。[Obsidian 插件安全说明](https://obsidian.md/help/plugin-security)
5. 在文件列表中打开 `Home/Index.md`。如果只看到代码块，请检查「设置 → 第三方插件」里的 Research Atlas 是否开启。新增论文、项目、路线和笔记见 [模板使用说明](template/Templates/Guide.md)。

### 命令行安装

以下 PowerShell 示例都在仓库根目录执行，生成内容保存在仓库之外。按需修改变量。也可在仓库根目录直接运行 `python -B -X utf8 scripts/manage.py` 并追加相同参数。

```powershell
$vault = Join-Path $HOME 'Research Vault'
$pdf = Join-Path $HOME 'Research Documents'
$cache = Join-Path $HOME 'Research Cache'
$backup = Join-Path $HOME 'Research Backup'
.\Setup.cmd setup --vault "$vault" --pdf-root "$pdf" --cache "$cache"
```

安装会复用目标目录里 SHA-256 匹配的 PDF，文件名不同的匹配项会复制到标准位置。缺少的文件从 [catalog.json](catalog.json) 所列的固定来源下载，共 22 份有版本号的 arXiv 原文、12 份会议原文和 3 份会议补充。程序按域名限速，对暂时性错误重试，并检查文件头、结尾、页数和 SHA-256。页数检查面向这批文献，遇到不支持的 PDF 结构会报错。同名文件内容不同会保留原件并报告冲突，脚本不会用另一版论文顶替。

安装按 [plugins.lock.json](plugins.lock.json) 从上游正式 release 获取三款插件，核对 SHA-256、插件 ID、版本和最低应用版本。新库只列入校验成功的插件及随模板提供的 Research Atlas。已手动调整的启用列表会保留，需自行检查是否启用了所需插件。

| 组件 | 版本 | 用途 |
| --- | --- | --- |
| [PDF++](https://github.com/RyotaUshio/obsidian-pdf-plus) | 0.40.31 | 从 Obsidian 访问库外 PDF |
| [Breadcrumbs](https://github.com/michaelpporter/breadcrumbs) | 4.24.1 | 为接读关系推导反向链接 |
| [Base Graph](https://github.com/AndyEveritt/obsidian-base-graph) | 0.4.0 | 为 Bases 表格提供关系图视图 |
| [Research Atlas](template/.obsidian/plugins/research-atlas) | 2.3.0 | 论文清单、共享进度和原生图谱增强 |

**兼容性和降级。** 需要启用 Obsidian 内置「关系图谱」。Research Atlas 使用非公开的原生图谱接口。满足最低版本要求也不能保证后续每个版本的内部接口都相同。这套研究库未安装 Extended Graph。不要与 Extended Graph 同开。检测到它或 Graph Nested Tags 时，Research Atlas 会保留清单和原生图谱，暂停图谱增强。如果单击节点直接打开论文卡，可在论文层点 **Find Node**，选中论文后打开阅读选择器。遇到不兼容时切到 **Native**，必要时关闭 Research Atlas 后重启本库。此时可直接打开 `Views/Papers.base` 管理已读状态，或从 Markdown 卡片查看论文和笔记。Base Graph 是单独的 Bases 备用视图，PDF++ 可独立使用。

**遇到网络错误时**，查看 Vault 内隐藏的 `.research/last-report.json`。状态码 `0` 表示请求的内容已就绪，`2` 表示缺项或冲突，`1` 表示操作中止。原文缺失时仍会生成论文卡、出处和阅读关系。部分网络可能对 CVF 的 01、03、04 正文及 01、03 补充返回 HTTP 403。可稍后重跑同一命令，或把合法取得、版本相同的 PDF 放入文献目录后重跑。已校验的文件会直接复用。使用 `--report` 可将本次报告另存到库外新文件。

`--cache` 可选，仅缓存成功下载的资源，以哈希值为文件名，包含第三方程序和可能受版权保护的论文。使用 `--offline` 将禁止联网，缺少的插件需要事先准备缓存。请勿把缓存、报告、PDF 或私人 ZIP 上传到公共仓库。

## 旧库升级

支持从 1.0.0、2.0.0、2.1.0 和 2.2.0 升级到 2.3.0。请先关闭目标 Vault 并备份。下载新版配置到单独目录，打开 PowerShell 并进入该目录。把 `$vault` 设为现有库的完整路径，再执行以下两条命令。第一条仅预览，核对结果后再执行第二条。升级不需要联网、PDF 根目录或重新下载论文。

```powershell
.\Setup.cmd upgrade --vault "$vault"
.\Setup.cmd upgrade --vault "$vault" --apply
```

按文件校验，兼容 Windows 换行与 UTF-8 BOM。只升级与受支持版本原始内容匹配的首页、说明、模板和自带扩展文件。原件会先备份到 `.research/backups` 的时间目录。用户自行修改过的文件会保留并报告，扩展的三个程序文件中如有一个缺失或检测到自改，整组均保留。退出码 2 代表存在需要人工核对的差异，其他可升级文件仍可通过预览和应用分别处理。发生冲突时请从新模板中逐项合并，切勿覆盖整个 `.obsidian`。要回退时关闭目标库，将备份中对应的文件按相对路径复制回原处。

原版 2.2.0 升级时预计更新 7 个文件，分别是插件的三个程序文件、`Home/Guide.md`、`Home/Restore.md`、`Templates/Guide.md` 和 `Templates/Paper.md`。已有的论文卡无需批量改写或添加字段。

重启 Obsidian 后，在「设置 → 第三方插件」确认 Research Atlas 为 2.3.0。在 `Home/Index` 中选一篇论文，按 Esc 取消。再按 Ctrl + G，单击同一论文节点核对选择器。检查读过的论文仍有 ✓。

常规 `setup` 仍保留已有模板。在空库迁移时，用新版 `setup --private` 读取 `export` 生成的私人 ZIP。若持有完整离线套件，请先解压外层包，选择内层的 `Research-Private.zip`。旧指南可能随个人资料一并恢复，请在重建后运行上述升级预览。升级不改论文卡、真实 PDF、笔记、进度、批注、后续新增的项目或其他插件。原有论文卡的 `materials` 代码块会由新版扩展显示资料按钮。

## 私人备份与换机

先关闭要备份的 Vault。以下命令生成**未加密**的文献与笔记迁移包，保存到自己信任的位置。请另行安全保存导出时显示的 SHA-256，并在新机使用 `Get-FileHash` 比对。只导入自己创建且能确认来源的备份。

```powershell
$zip = Join-Path $backup 'Research-private.zip'
.\Setup.cmd export --vault "$vault" --pdf-root "$pdf" --out "$zip" --include-english --extras
Get-FileHash -LiteralPath "$zip" -Algorithm SHA256
```

- 默认包含 34 份原排版译文、论文卡、个人关系、路线、已读记录、笔记、批注和附件。工具扫描 `Home`、`Projects`、`Papers`、`Notes`、`Attachments`、`Routes`、`Templates`、`Views` 下的非隐藏文件。已读值只存于对应论文卡。
- `--include-english` 同时归档这批英文文献，方便来源失效时恢复。`--extras` 额外保留已有的 3 份中文补充和 4 份旧版双语 PDF，不为它们生成重复节点。
- 只有公开版或 PDF 不全时，可加 `--allow-partial` 明确允许缺件。没有备份的译文无法凭空恢复。私人 ZIP 不含隐藏目录、插件设置、插件程序、工作区、缓存和代理。自定义目录、新增的库外 PDF、其他插件单独保存的数据、超过 200 MiB 的单文件需另行备份。
- 文件名已存在时导出会停止，下一次请改用新文件名。迁移包内的校验清单用于检测损坏，不证明来源可信。

在新机准备 2.3.0 的重建套件，重新定义上面的变量，指向新的 Vault、PDF 目录与复制过来的 ZIP。优先恢复到空目录。如要完全离线，请把准备好的缓存一起带过去，并添加 `--offline`。

```powershell
.\Setup.cmd setup --vault "$vault" --pdf-root "$pdf" --private "$zip" --cache "$cache"
```

如果已有 2.2 离线套件，旧版 `Restore.cmd` 会安装随包附带的 2.2 插件。要直接恢复为 2.3，请完整解压旧套件，将 `$zip` 指向其中的 `Research-Private.zip`，`$cache` 指向其中的 `cache` 目录，再用新版安装目录执行上面的命令。旧版离线套件已包含原文和程序缓存时，可追加 `--offline`。安装完毕后运行 `upgrade` 预览，检查是否需要更新随旧私人导出包恢复的指南和模板。

工具先回读核验整个 ZIP，再还原文献与笔记，最后按新路径生成 PDF++ 代理。重复运行会复用无变化的文件。导入到已有公开库时，只升级内容未改动且未勾选的基础卡和空白笔记。遇到不同的个人内容会保留目标文件并报告冲突。需要比较版本时，请将 ZIP 恢复到另一空目录后人工合并。

## 修复路径与重新导入

`References` 下的文件虽然有 PDF 扩展名，内容只是一个本地 URI。真实文件在文献目录的 `Papers` 和 `Chinese/OriginalLayout` 下。代理依赖 PDF++ 的实验性功能，安装工具要求编码后的 URI 短于 300 字节。遇到过长路径请缩短根目录名。[PDF++ 外部文献说明](https://ryotaushio.github.io/obsidian-pdf-plus/external-pdf-files.html)

如只移动了文献目录，先把 `$pdf` 改成新路径，再运行以下命令。第一行仅预览，第二行才更新代理。若有冲突或缺项，修复会停止。每次修复前会把即将修改的文件保存到 Vault 内的 `.research/backups`。请在关闭 Vault 后从对应时间目录复制所需文件回原位置。

```powershell
.\Setup.cmd repair --vault "$vault" --pdf-root "$pdf"
.\Setup.cmd repair --vault "$vault" --pdf-root "$pdf" --apply
```

首次从已维护的双语库迁移时，若尚无 `.research/library.json`，可额外传 `--overlay` 指向自己保存的译文校验 JSON。其 `files` 数组与目录清单字段相同，用 `kind` 为 `zh` 的条目，包含 `number`、`path`、`pages` 和 `sha256`。导出命令也接受此选项。常规私人包恢复会自动登记这些校验值。

更新公开书目可使用 `refresh` 预览，新文献应先放到文献目录。人工修改过的关系、正文和个人笔记不会被公开模板静默覆盖。用户勾选的已读状态会保留。

```powershell
.\Setup.cmd refresh --vault "$vault" --pdf-root "$pdf"
.\Setup.cmd refresh --vault "$vault" --pdf-root "$pdf" --apply
```

## 交换旧网页的阅读进度

旧网页和 Obsidian 之间没有后台同步。先在原网页导出进度 JSON，再用下面的命令检查并选择性导入。工具按稳定的论文标识、短名和版本核对，空列表代表全部未读。可在 `--from` 后列出多份文件，不一致时只比较差异，拒绝合并。写入前自动备份受影响的卡片。

```powershell
$old = Join-Path $backup 'web-progress.json'
$new = Join-Path $backup 'vault-progress.json'
.\Setup.cmd progress-import --vault "$vault" --from "$old"
.\Setup.cmd progress-import --vault "$vault" --from "$old" --apply
.\Setup.cmd progress-export --vault "$vault" --out "$new"
```

导出的 JSON 只覆盖示例项目，可以由兼容的旧网页主动导入。切回原网页不会自动读取 Vault 进度。

## 开发检查

在仓库根目录执行 `node --check template/.obsidian/plugins/research-atlas/main.js` 和 `node tests/graph.cjs`。后者用合成节点检查项目边界、清单选取和直接关联，再模拟单击、拖动、取消、修饰键与插件卸载，核对阅读选择器和原生图谱的操作边界。运行检查需要 Node.js 18 或更高版本，安装和使用文献库无需 Node.js。
