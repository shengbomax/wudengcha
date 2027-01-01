# 普尔查 0.6.6 · 旧版下载与升级入口

普尔查的源码、使用说明和新版下载已迁至 **[shengbomax/puer](https://github.com/shengbomax/puer)**。

- [下载最新版](https://github.com/shengbomax/puer/releases/latest)　·　[按电脑型号选择安装包](https://shengbomax.top/puer/)　·　[产品官网](https://puer.shengbomax.top/)
- 用旧版普尔查时，仍可直接选择「检查更新」。本入口保留早期下载地址和旧版需要的文件名。
- 没有更新按钮时，请先保存并导出重要项目，再从官网下载对应系统和处理器的安装包。请保留原来的项目目录。
- 核对[本版校验文件](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-SHA256SUMS.txt)。同名附件在两个入口的内容一致。

使用 Git 拉取源码时，把已有本地仓库指向普尔查主仓库。

    git remote set-url origin https://github.com/shengbomax/puer.git
    git fetch origin

[查看历史版本](https://github.com/shengbomax/puer/releases)

---

# 普尔查 0.6.6

从零散线索中，找到值得相信的出处。

普尔查是一款 AI 辅助的公开信息检索与分析工作台。检索网页、GitHub 项目和学术文献，打开原文核对引用，再导出带来源的 Word 报告。AI 服务按需接入。

[官网与功能介绍](https://puer.shengbomax.top/)　·　[下载与安装教程](https://shengbomax.top/puer/)　·　[GitHub 发布页](https://github.com/shengbomax/puer/releases/tag/0.6.6)　·　[SHA-256](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-SHA256SUMS.txt)

| 电脑与系统 | 安装包 | 帮助 |
| --- | --- | --- |
| Mac，Apple 芯片或 Intel，macOS 14 及以上 | [通用 DMG](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-macOS-universal2.dmg) | [Mac 安装教程](https://shengbomax.top/puer/mac/) |
| Windows 10 / 11，Intel 或 AMD 64 位 | [x64 EXE](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Windows-x64.exe) | [查看系统类型](https://shengbomax.top/puer/windows/) |
| Windows on Arm，64 位 | [ARM64 EXE](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Windows-arm64.exe) | [Windows 安装教程](https://shengbomax.top/puer/windows/) |
| 32 位 Windows 10，旧设备兼容版 | [x86 EXE](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Windows-x86.exe) | [兼容限制](Docs/Build.md) |
| Linux x86_64 | [DEB](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-x64.deb) · [RPM](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-x64.rpm) · [tar.xz](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-x64.tar.xz) | [Linux 安装教程](https://shengbomax.top/puer/linux/) |
| Linux aarch64 | [DEB](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-arm64.deb) · [RPM](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-arm64.rpm) · [tar.xz](https://github.com/shengbomax/puer/releases/download/0.6.6/Puer-0.6.6-Linux-arm64.tar.xz) | [Linux 安装教程](https://shengbomax.top/puer/linux/) |

下载无需登录。浏览器下载中断时，请保持[官网下载页](https://shengbomax.top/puer/)打开，按提示继续。首次安装请选择上表中的普尔查安装包。发布页另列的兼容附件供旧版更新器使用。

**源码与构建**　[Mac 工程](普尔查.xcodeproj) · [Swift 源码](Sources/) · [Windows 和 Linux 共享客户端](Windows/) · [Linux 打包](Linux/) · [从源码构建与核验](Docs/Build.md)

仓库展示桌面用户端、测试和构建说明。账号后台与运维服务独立部署。开发构建默认使用离线账号示例，可直接体验访客检索。正式客户端可使用邮箱登录。

## 旧版升级

[普尔查主仓库](https://github.com/shengbomax/puer)提供源码和正式版下载。旧版仍可从原入口检查更新。使用 Git 时，请执行 `git remote set-url origin https://github.com/shengbomax/puer.git`。若当前版本没有更新按钮，请在上表选择对应系统和架构，核对校验值后安装。升级前建议先导出重要项目，无需删除原有数据。

## 本版更新

本次安全更新适用于 Mac、Windows 和 Linux，建议保存项目后升级。

- 打开网页预览、搜索结果和研究报告时，客户端会把外部内容与界面脚本分开处理。Mac 将预览所需的脚本编入应用。
- 注册过程中只短时保留密码校验信息，操作结束后清理。客户端也会核对用于安装和更新的文件。
- 已安装用户仍可选择「检查更新」。旧版会从原入口取得兼容包，升级后从 `shengbomax/puer` 检查新版本。原有项目位置保持不变。

如果 Mac 更新窗口里只有「本地更新」，请先保存并退出旧应用，再按 [Mac 安装教程](https://shengbomax.top/puer/mac/#upgrade) 安装通用版，从「应用程序」打开普尔查。旧版文件选择器无法识别新版通用包。如需使用旧窗口，请在完整校验清单中核对文件名以 arm64.dmg 结尾的 Mac 兼容映像，挂载后选择其中的应用。

Mac 用户首次安装请选上表的 **universal2** 通用版。旧版自动更新器会选择兼容包，可能保留原来的内部进程名。希望 Mac 进程也显示「普尔查」时，请退出应用并用上表的通用版替换。无需手动改名。安装前请备份项目，升级时沿用原安装位置。详见[验证范围](Docs/Validation.md)。

## 登录与访客

- **只想先搜一搜**　选择「以访客身份使用」，可以检索公开关键词、预览结果。查询电话号段、查看 IP、保存项目和导出报告等操作需要登录。
- **创建账号**　点「注册账号」，使用自己控制的邮箱，为普尔查设置独立密码，在本次注册窗口输入最新邮件里的 6 位数字。重新获取后请展开最新邮件，先前的验证码不能用于新请求。
- **换电脑登录**　Mac、Windows 和 Linux 可登录同一个账号。本机项目按账号分开保存，换电脑请先导出。Linux 需要已解锁的系统密钥环才能持久保存登录。重置密码或撤销设备会话后需要重新登录。卸载前建议先退出登录。使用共用电脑时，请在离开前主动退出。
- **切换语言**　在登录页或工作台选择 English 或中文。已打开的原网页、用户输入和引用材料保留原文。
- **迁移项目**　原有本机项目库可复制给当前账号。请确认资料属于自己，按提示操作，原件保留。项目、摘录、导出文件及订阅保持在各自电脑，换机前请自行备份。

![普尔查邮箱登录窗口，右上角可切换语言](Docs/SignIn.png)

[英文登录界面](Docs/English.png)　·　[账号和数据说明](Docs/Account.md)　·　[发布验证](Docs/Validation.md)　·　[数据来源与许可](Docs/Credits.md)

[构建说明](Docs/Build.md)列出了从本仓库的用户端源码编译和自检的方法。账号服务部署配置与管理工具保持私有。

![五个默认来源和可选的 GitHub、Google 搜索](Docs/Home.jpg)

## 关键词查询和个人隐私查询

查公开主题、账号线索和论文，请用「关键词查询」。核对自己的号码、网络出口或已有文稿，请用「个人隐私查询」。两种查询使用不同的资料范围。普尔查无需额外启动其他查询工具。

### 手机与 IP

> 我的查询功能基于GitHub开源项目，仅用于查询个人隐私数据，请勿用于非法用途

1. 登录后先阅读声明和备案说明，确认只查询本人信息并同意脱敏备案。点「仅查电话号段」可在本机判断号码所属号段。完成查询需要联网保存备案。
2. 只想查网络时，留空号码，点「查询我的 IP 并分析」。填入号码时按钮为「查询手机号和我的 IP」。普尔查通过 ipify 获取出口，再将同一个 IP 发给 ipwho.is。两个服务均不会收到号码。号段与网络归属无法确认个人身份或实时位置。
3. 两项完成后可直接导出遮盖后的本机 Word 报告。要用 AI 解读，请先点「预览发送内容」，核对摘要和服务商，再点「确认发送并生成报告」。摘要不含原号码、完整 IP 或具体地名。服务商仍可看到连接的网络出口。
4. 每次查询按账号记录时间、类型、遮挡后的号码或 IP 和状态，供负责人核查。备案不含完整号码、完整 IP、位置或报告。离开或撤回同意会清空页面中的本次结果，云端备案保留至账号注销。导出的文件由你保管。

![个人隐私查询前的授权说明，使用示例数据](Docs/Identity.png)

### 本机资料自查

勾选隐私保护协议后，至少填写一项本人信息，支持手机号、邮箱、用户名和 IPv4 地址。可核对当前项目的标题、摘要、网址和已保存选段，粘贴不超过 50,000 字符的文字，或选择一份不超过 1,000,000 字节的 UTF-8 TXT/CSV。只使用本人有权处理的资料。

结果仅列出遮盖后的匹配项和位置。CSV 按物理行处理，先核对同一行同时出现多项信息的地方，按本次整改清单检查原资料、调整公开范围并复查。撤回同意、切换板块或关闭工作台会清空本次自查输入、文件内容和结果。原有项目和剪贴板保持不变。查询自己的号段和公网出口时请切换到「手机与 IP」。

**复查修改稿**　只选择一份 TXT 或 CSV，取消勾选项目资料并清空粘贴区。完成首次检查后，点「选择修改版复查」。只保留上一稿的字段计数和多项同现行数，显示修改稿中的位置。改动待查字段或资料范围会重置比较。次数相同的内容也值得回看。

![虚构资料的复查示例](Docs/Privacy.png)

**本人账号报告**　在左上角切换到同名模式，重新勾选同意，载入本人已有的 Maigret CSV、JSON、JSONL 或 NDJSON。文件限 UTF-8、1 MB、5,000 条。规范化网址相同的记录会合并。可展开冲突明细，单独标记「本人确认」「已排除」或「待核对」。没有外部账号查询，切换模式即清空本次资料和标记。原有的资料导入功能仍可单独使用。

![仅在本机核对报告中的冲突](Docs/Owner.png)

「本机资料自查」在本机处理输入和结果，内容不写入研究项目。不查询泄露库、实时位置或平台注册记录。勾选协议只代表使用者声明，无法验证身份。匹配不能确认归属，未匹配也不能证明没有泄露。通用检索词会发送给所选服务，请勿在该栏填写个人隐私。

## 学术检索

输入题名、作者、主题或 DOI，例如 `10.7717/peerj.4375`，点击「查文献」。专用页面匿名向 [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) 和 [OpenAlex](https://help.openalex.org/data/works/) 请求书目，每源最多取 20 条。遇到限额、失败或无结果时单独标示。不会使用综合检索的私人来源、AI 或密钥。作者、年份、类型、开放获取和排序均在本批结果内应用。

先返回的书目可以先读。后到的结果会合并并尽量保留所选文献、筛选和阅读位置。可停止等待并保留已到达的资料。超时或服务短暂故障时，可只补查失败的来源一次。限流时进入冷却期。旧项目的学术历史可能只标示整轮耗时。

![学术检索演示数据，逐项核对来源](Docs/Scholar.png)

- DOI 一致时合并，缺 DOI 时只按 OpenAlex 作品编号去重。同名不会自动合并。优先展示完全匹配的题名，再综合两源的原始排名。
- 两源可能共用数据。被引数优先显示 OpenAlex 数据，保留各自数值，不相加。撤稿、更新、作者和年份差异需要复核。缺少撤稿标记不保证有效，引用之前请查阅出版方公告和原文。
- 只有点击「加入项目资料」才收录选定书目、检索词和来源状态。已保存项目会自动写入本机。打开原站将访问外部网站。可复制参考文献草稿或导出带书目的 Word 资料清单。书目不会自动成为已确认结论或原文证据。

## 来源状态

从综合检索的来源列表点「来源状态与耗时」，或从「学术检索」进入「来源状态」。各组时间条从该轮开始计算，区分请求、排队、重试和本机处理。时间条仅列出普尔查发出的公开检索请求，显示初始域名。不会汇总网页预览、AI 或私人来源的连接，也不能据此推算网络丢包。

- 查看本人公网出口请使用「个人隐私查询」中的「手机与 IP」。分流时，连接其他服务可能使用不同的出口。
- 「运行详情」仅在展开时采样主进程的 CPU 和常驻内存，收起或关闭即停止。无须管理员权限。关闭面板会清掉检测结果。
- 更新不改动独立终端工具、系统代理和证书。没有全机抓包、定位或后台测速。

![使用模拟请求展示来源耗时](Docs/Connections.png)

## 第一次使用

- **Mac** 使用 macOS 14 或更高版本，Intel 和 Apple 芯片共用同一个安装包。打开 DMG，将「普尔查」拖到「应用程序」再启动。
- **Windows** 在「设置 → 系统 → 关于」查看系统类型，选择 x64、ARM64 或 32 位 x86。运行 EXE 按向导安装，在开始菜单打开「普尔查」。本版没有 Windows 代码签名证书，系统可能显示未知发布者提示，请核对来源及校验值。
- **Linux** 运行 `uname -m`，x86_64 选 x64，aarch64 选 ARM64。Ubuntu 22.04+ 或 Debian 12+ 选 DEB，Fedora 选 RPM，便携版需要可用的用户命名空间。
- 升级前请先导出项目备份。Mac 登录后从「普尔查」菜单选择「检查更新」，Windows 和 Linux 可按 Ctrl + U。Linux 请按原安装格式手动更新。请使用新版打开包含 Crossref 记录的项目。
- 登录进入工作台后，可按需接入 AI。文中图片为 Mac 版操作示例，不同系统的操作有少量差别。

**Mac 版使用本机临时签名，未经过 Apple 公证。** 从网上下载时，macOS 可能阻止打开。请先核对下载来源和 SHA-256。参阅 [Apple 的 Mac 应用安全说明](https://support.apple.com/zh-cn/102445)。

1. 选择「关键词查询」，在上框输入 `swiftlang`，按回车搜索。点击「关联词」可以再加 `Swift` 和 `SwiftUI`。每个词分别查询，重复网址合并，点结果栏顶部的词语可以筛选。
2. 下框可以留空。也可以写「优先找官方组织和源码，排除教程」。直接回车时，辅助说明仅参与本机排序。按 ⇧↩ 换行。
3. 请勿把本人号码或 IP 填入公开检索栏。需要核对自己的信息时，返回首页选择「个人隐私查询」。
4. 点结果标题访问原网站。只勾选左侧方框可以挑选材料，不会打开原网页。「显示全部」会列出近似项和默认隐藏的条目。
5. 需要书面结果时，选择「摘要速览」，核对服务商和发送材料。生成后可查看编号来源、复制正文或导出 Word。


文中的截图使用演示数据。不同来源的搜索范围、返回数量和响应速度会变化。

## 让每条结论都能回到原文

1. **检查来源**　按回车直接检索，或先打开检索计划，按组织、仓库、论文等目标调整词语和来源。点结果标题预览原网站，再选取不超过 600 字的一段连续正文。可单独预览本页可读正文，页面复杂时请手选。
2. **本机留存**　核对最终地址、原句与前后文。选择「保存为项目」后才写入本机 SQLite。以后可按项目、域名和关键字查找，查看历史及命中记录。跨项目复用由你逐项选择。导出的 JSON、CSV、Word 均未加密。
3. **原文核对**　给每条结论标注时间、依据和关系。可以直接手写，也可以选择 1 至 10 个合格的公开选段，预览脱敏文字与服务商，确认后请 AI 起草。未解决冲突、证据不足、待复核和未确认条目不会当作已采用结论。Word 引用可往返跳转。没有合格结论时可先导出资料清单。
4. **订阅变化**　每个已保存项目可订阅最多 10 个网页选段或 GitHub 仓库版本。选择每天、每周或手动。首轮建立基线，此后只提示相关变化或连续检查受阻。应用退出时不检查。导入的项目默认暂停订阅并要求本机复核。
5. **迁移与恢复**　导入项目前先预览，旧 CSV 保留原标记。保存失败会回滚。重新打开本机项目无需重新搜索。项目归档前可查看依赖，归档后可恢复。

![工作台核对示例，展示人工确认、修订记录和原句。界面使用演示数据](Docs/Workspace.png)

示例中的短引来自 [Swift 项目迁移公告](https://www.swift.org/blog/swiftlang-github/)。实际操作见[研究项目和原文核对](Docs/Research.md)。

## 搜索与验证

默认勾选必应、DuckDuckGo、OpenAlex、百度和 360 搜索。可选 GitHub 与 Google 搜索。Google 使用右侧的官方结果页，不批量读取 Google 列表。应用只在提交后查询，精确短语设置只影响网页搜索。点击「来源」或「来源状态」查看每项查询的结果。

- 遇到安全验证或限流会显示该来源的状态，其他来源继续返回。可针对临时失败项重试或按提示补查官网、仓库，保留已选材料。
- [Sherlock](https://github.com/sherlock-project/sherlock) 的 418 条主页模板在本机核对公开索引返回的网址。点「Sherlock」或「仅主页」查看匹配的主页。软件不会逐站探测账号，也不会把同名当成身份确认。Mac 的「核对已知主页」可对照自己提供的样本。
- GitHub 可查公开组织、登录名和显示名。AI 方案可另选指定所有者的公开仓库。OpenAlex 按 [PyAlex](https://github.com/J535D165/pyalex) 的检索方式查询学术作品。额度受限时可在「检索与隐私」填入个人 OpenAlex 密钥。
- 查询进度按已处理任务计算，失败和受限也会结束任务。可用结果数量另行显示。云端 AI 未提供真实进度时，界面会标明「预估」。

![侦探拿放大镜搜索的进度示例](Docs/Lookout.gif)

![三个关键词合并后的界面，使用本机模拟结果](Docs/Search.jpg)

## 接入云端 AI

点击顶部「接入 AI」或按 ⌘,（Windows 与 Linux 用 Ctrl+,）。按照所选服务的指引在官方工具中授权，或在官方平台取得 API 密钥及模型 ID。安装了聊天客户端不一定代表配套工具已经登录。客户端订阅与 API 用量可能分开计费。

**DeepSeek Harness** 直接打开官方客户端，在模型设置中配置云端服务并按提示授权，再回来点「验证并连接」。普尔查先检查 [headless 支持](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/bundle/headless)，不需要复制命令到终端。Windows 会检测标准目录里的官方客户端。若独立调用没有可用模型，请切换到 DeepSeek API。

三个系统都支持以下五家云端 API 和自定义兼容接口。Mac 和 Windows 支持 Antigravity CLI 和 DeepSeek Harness。Linux 可使用云端 API，也可连接应用能识别的 Antigravity CLI 可执行文件。Mac 还可选 Codex、Qwen Code 和快捷指令。

**接入 Gemini**　选择「Gemini」下的「Antigravity CLI」。首次使用先按 [Google 官方说明](https://antigravity.google/docs/cli/) 安装命令行工具，在 Mac 和 Linux 终端或 Windows PowerShell 执行 `agy login`。已登录可直接点「验证并连接」。普尔查使用该工具当前选择的模型和账号，每次通过标准输入发起独立请求。请留意模型、用量与工具的会话保留设置。Mac 上原有的 Gemini CLI 选项会自动迁移，需重新验证。Windows 检测官方默认安装位置 `%LOCALAPPDATA%\agy\bin\agy.exe`。如当前系统不支持工具的受限模式，或使用 Google AI Studio 密钥，请选「Gemini API」。

| 入口 | 可用方式 |
| --- | --- |
| ChatGPT | [Codex](https://developers.openai.com/codex/cli/) 使用 ChatGPT 账号，或使用 [OpenAI API](https://platform.openai.com/api-keys) |
| Gemini | [Antigravity CLI](https://antigravity.google/docs/cli/) 或 [Google AI Studio](https://aistudio.google.com/apikey) |
| 千问 | [阿里云百炼](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope/) 的地域、工作空间 ID、模型 ID 和密钥，或 [Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/users/configuration/auth/) |
| 豆包 | [火山方舟](https://docs.volcengine.com/docs/ark/quick-start-beginner?lang=zh) 北京区 API，填写已开通的模型 ID 或接入点 ID |
| DeepSeek | DeepSeek Harness 或 [DeepSeek 开放平台](https://api-docs.deepseek.com/zh-cn/) |
| 其他方式 | HTTPS Chat Completions 兼容服务，或自己信任的 macOS 快捷指令。指令要接收文本并返回纯文本 |

「验证并连接」只发送固定测试短句，可能消耗少量额度。确认成功后可继续添加其他服务。顶部菜单允许切换本次已连接的 AI。应用可记住上次的非敏感连接设置，API 密钥只在本次运行的内存中保留。官方工具自行管理登录和会话。

![首次启动的云端 AI 连接向导](Docs/Welcome.png)

**辅助提炼**需要单独点击「AI 提炼」。发送前可核对主关键词和说明。得到方案后可以修改补充词、优先项、排除项和仓库范围，或选两个关联词，确认后再搜索。

**自动分析**默认关闭。启用后每轮新搜索最多交给所选服务 20 条公开匹配，包括标题、摘要、来源和短编号，网址在本机回填，Mac 还可附匹配说明。切换连接或退出会关闭自动分析。手动选定材料可以控制分析范围。自动授权不含原文。发送公开原文选段需要在工作台单独逐批确认。摘要速览只读索引，仍需按出处核对。

## 隐私与本机资料

账号服务保存已验证邮箱、设备会话和经同意的脱敏查询备案。详见[资料范围和账号注销](Docs/Account.md)。

- 勾选的搜索服务会收到检索词。预览原页会访问目标网站和网页依赖的服务，可能留下网络记录。直接输入的公开 HTTPS 网址不会作为查询或报告材料。
- 在「检索与隐私」中可按需连接自己的 [Khoj](https://github.com/khoj-ai/khoj) 知识库和 [Monica](https://github.com/monicahq/monica) 联系人服务。启用的私人服务会收到关键词与关联词。返回的私人资料、导入的报告和清单不交给 AI。
- 应用会遮盖部分常见敏感内容。可选连接 [Presidio](https://github.com/data-privacy-stack/presidio) 分析服务进一步处理公开标题和摘要。启用后如脱敏失败，将停止该次 AI 分析。任何规则都有遗漏的可能，请在发送前复核。不要在检索词、模型 ID、网址和辅助说明中填写密钥。
- Windows 和 Linux 可导入公开 HTTPS 链接、CSV 和 TXT。Mac 还支持导入 Sherlock、Maigret、DetectDee 报告和 HTML 书签。应用在本机识别网址、合并来源并保留核对标记。用 ⌘S 或 Ctrl+S 保存完整 CSV，文件未加密，请妥善保管。仅处理本人或有权使用的资料。
- 使用「检查更新」时，客户端会访问 GitHub。发现更高的稳定版本后，应用会按系统和架构核对安装包、大小和 SHA-256。Linux 请按原有格式手动安装。Mac 还会检查签名、备份旧版，并支持本地应用更新。没有更新入口的早期版本请从官网下载最新版。
- 「意见反馈」可导出 TXT，不会自动发送搜索记录或报告。详见[发布与验证说明](Docs/Build.md)。

## 快捷键

Windows 与 Linux 支持 Ctrl+L 聚焦，Ctrl+, 接入 AI，Ctrl+S 保存清单，Ctrl+U 检查更新。以下是 Mac 快捷键。

| 操作 | 快捷键 |
| --- | --- |
| 聚焦关键词 / 填写辅助说明 | ⌘L / ⇧⌘L |
| 搜索 / 辅助说明换行 | ↩ / ⇧↩ |
| 切换结果 | ⌥↑ / ⌥↓ |
| 上一页 / 下一页 / 搜索首页 | ⌘[ / ⌘] / ⇧⌘H |
| AI 连接 / 摘要速览 | ⌘, / ⇧⌘R |
| 导入 / 保存完整清单 | ⌘O / ⌘S |
| 使用指南 | ⌘/ |
| 普尔查账号 | ⌘U |
| 检查更新 | 登录后从「普尔查」菜单打开 |
