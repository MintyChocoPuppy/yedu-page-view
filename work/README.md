# 页读 0.1.0 源码与离线测试

使用 Windows、Node.js 24 和 npm。把此压缩包解压至独立目录，保留 work 子目录的结构。输出默认写入 work 同级的 outputs。所有测试使用合成内容，勿将测试浏览器指向个人配置目录。

```powershell
Set-Location work
npm.cmd ci
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD 'browsers'
node node_modules/playwright/cli.js install chromium
npm.cmd test
```

仅构建可使用 `npm.cmd run build`。生产包只包含 manifest.json、worker.js、reader.js，在 Chrome 扩展管理页手动加载。单文件演示会内嵌同一阅读器。更新已加载的扩展时，先关闭已打开的阅读器，在 Chrome 的扩展管理页对页读点「重新加载」，再回到需要的对话打开。

## 结构

- src/source.ts 识别可见的消息、DIL 内容及普通 Markdown，将题组拆成题块。
- src/render.ts 将文字和支持的标记转为被动阅读预览。原网页控制交互行为。数据不写入文件。
- src/pages.ts 在固定宽度的隔离容器测量内容，保留原始文本顺序，长段落以字素为单位切在页面边界。
- src/main.ts 处理手动激活、当次会话缓存、翻页、定位原件、临时便条及生成跟随。
- tests/demo.mjs 验证离线课例。tests/virtual.mjs 模拟七轮按需加载和容器复用。tests/release.mjs 检查权限、域名限制、正式包在临时 Chrome 配置的加载和长段落还原，测试站点由本地路由拦截。若无头浏览器无法发出工具栏快捷键，功能部分直接加载同一打包脚本。
- 不包含私人对话、账户、浏览器数据、测试截图或安装依赖。

改版后如网站控件标记变更，优先核对 source.ts 的识别规则。网页版自身能否恢复卸载组件的状态须按控件另行验证。
