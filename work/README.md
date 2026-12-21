# 页读 0.2.1 源码与离线回归测试

在 Windows 下使用 Node.js 24 和 npm，把源码压缩包解压到单独的目录，保留 work 子目录的结构。测试在独立的 Chromium 和合成页面中运行，无需登录账号。

```powershell
Set-Location work
npm.cmd ci
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD 'browsers'
node node_modules/playwright/cli.js install chromium
$env:FOLIO_STAGE = '1'
npm.cmd test
```

`FOLIO_STAGE=1` 将文件写入 work/stage。正式打包时在 PowerShell 运行下面两行，默认生成 work 同级目录 outputs 下的「页读-Chrome」和「翻页学习·本地演示.html」。

```powershell
$env:FOLIO_STAGE = '0'
npm.cmd run build
```

正式包内只有 manifest.json、worker.js 和 reader.js。每次构建先做 TypeScript 严格检查。版本号从 manifest.json 注入。演示使用相同的阅读器代码和自带的数学课例。已安装的本地扩展在文件更新后需重新加载，请先收起互动层、处理临时便条并退出阅读器。

## 源码导览

- src/source.ts 扫描已挂载的正文、标题、组合图解和测验。先识别语义完整的组件，再向下处理普通排版容器。题目和末尾操作保留对整组测验的引用。
- src/render.ts 生成无可执行事件的书页预览，保留有限的格式、布局、图标、图像与选择状态。对齐及宽度来自限定的排版标记。
- src/pages.ts 在 361 × 652 的逻辑正文框中分页。标题组和首个内容块共同排入，长段落优先在标点附近按完整字素分段，互动预览的高度保持稳定。
- src/contents.ts 从实际分页结果计算章节树和页码。目录、页码按钮、缩略图和章节标记共用这份索引。
- src/layer.ts 用浏览器 Popover API 将网页原件临时放到书页上方。原件不换父节点。关闭时撤销占位、标记、样式表和监听器。题目切换在滚动达到极限时仍优先采用明确指定的题号。
- src/main.ts 管理生成跟随、历史片段加载、翻页和临时便条。扩展只在用户主动调用时启用，没有固定站点权限、对话数据库或外发逻辑。

## 验证范围

| 文件 | 检查内容 |
| --- | --- |
| tests/layers.mjs | 原生顶层、遮罩、键盘、切题、同一滚动位置的多道题、父节点事件、iframe 输入状态、组件移除和退出清理 |
| tests/diagrams.mjs | 分叉连接线、分支末端、配套图例、多行流程图与独立表格、图片和卡片的区别 |
| tests/chapters.mjs | 12 个混合层级标题、分页和目录一致性、长段内容、搜索、缩略图拖动、无标题回退和追加消息 |
| tests/demo.mjs | 单文件课例、两种视口、图形切换、滑杆、六题作答反馈和重做、模拟追问与生成回看 |
| tests/virtual.mjs | 七轮虚拟列表、替换或复用容器、原始控件重载和便条定位 |
| tests/release.mjs | 权限、域名限制、独立 Chrome 测试配置中的扩展加载、44 次跳页、字素复原和退出清理 |

无头模式下若工具栏快捷键不可用，发行测试会直接注入同一份打包脚本执行功能断言。测试不包含真实对话、账号数据和截图，也不替代人工视觉验收。
