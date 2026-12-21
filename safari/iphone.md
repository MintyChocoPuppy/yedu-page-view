# 页读 0.6.1 · iPhone Safari 试用

在 Windows 和 iPhone 之间，只需要传一个小压缩包。推荐先用 Userscripts 试用，无需 Mac、开发者会员、证书或连接电脑。扩展作用于 Safari 浏览器里的 ChatGPT 网页。官方 ChatGPT App 中不会出现「页读」。

## 用 iPhone 试读

1. 在 iPhone 安装 [Userscripts（Justin Wasack，App Store）](https://apps.apple.com/cn/app/userscripts/id1463298887)。打开一次，查看它当前使用的脚本目录。也可以把目录选在「我的 iPhone」下新建的专用文件夹，例如「页读脚本」。
2. 把 **Folio-iPhone-Userscripts.zip** 通过你使用的文件传输方式存入手机「文件」App。轻点压缩包解压。将 **Folio.user.js** 文件本身拷入上一步选定的脚本目录，不要只放压缩包或包含它的文件夹。脚本还可直接从交付目录拷贝。用 iCloud 时先确保已下载到设备。参见 [Userscripts 的 iOS 说明](https://github.com/quoid/userscripts#ios-ipados)。
3. 用 Safari 打开 [ChatGPT 网页](https://chatgpt.com/)，在地址栏的页面菜单中选「管理扩展」，启用 Userscripts。访问权限只需允许 chatgpt.com。也能在系统「设置」里搜索 Safari，进入「扩展」管理。参见 [Apple 的 iPhone Safari 扩展说明](https://support.apple.com/zh-cn/guide/iphone/iphab0432bf6/ios)。
4. 进入一条已保存的对话。**从 Safari 的页面菜单打开一次 Userscripts 面板，等列表加载完成，确认「页读 · 对话翻页」已启用，再刷新对话。** 以后替换脚本文件也要重复这一步，便于管理器发现变化。可参阅 [Userscripts 的文件更新说明](https://github.com/quoid/userscripts#faqs)。点击网页右侧的「页读」，左右滑动书页，点左上角书名打开目录，点右上角的页码展开缩略图。退出阅读器后可以再次点「页读」。
5. 点每页右上方的便条图标，写一张便条后收起、重开、刷新。便条底部弹出，拖动顶栏可调节高度或下拉收起。点可互动的卡片会尝试在书页上方展开原件。建议使用较新的 iOS，原生浮层依赖浏览器的 Popover 支持。实际功能取决于网页已加载的组件和当前 Safari 版本。

## 这一版如何提问

- 底部中央「继续正文」使用原对话。点圆形图标可以收起或展开入口。长按图标后左右移动可以预览不同书页，松手跳页。也可直接点页码后选择缩略图。
- 点本页右上角的「追问」准备独立分支，末页也一样。按需选择文字，点「选文追问」。点击「创建独立分支」才会尝试调用 ChatGPT 网页自己的分支操作。不会自动发送问题或提交测试。
- 脚本版无法像独立扩展一样管理所有标签页。若网页另开分支，在新标签中点「页读」。要能核对来源链接和原回答才会关联。旧分支可用「关联已有分支」。分支点是所属的整条回答，包含本页之后仍属于这条回答的部分。临时分支首次发送前请勿关闭或刷新。
- 点便条中的「原件」或「继续追问」可返回已关联的网页分支。脚本版优先在当前页通过原生链接切换，不能保证跨标签去重。若原网页有未发送的草稿，先保留它，避免打断输入。Safari 限制自动打开新标签页，或网页未提供原生分支菜单时，可继续使用正文和手写便条。
- 重开时可读保存的排版和摘录，恢复标题、列表、表格和强调。外部图片网址和网页脚本不会写入摘录。远程原图、原生互动和超出保存上限的内容需回到可用的原件。早期纯文字便条需打开原分支一次，等待回复加载后才能补回可用格式。

## 数据和更新

脚本版读写 Userscripts 提供的脚本存储，独立扩展使用扩展数据库。两者与 Windows Chrome 各自保存便条、阅读位置及分支关系。当前不自动跨设备同步。账号中的原聊天仍由网站管理。不会额外上传数据、读取登录凭据或请求私有接口。请用专用脚本目录，只放自己信任的脚本。设备给 Userscripts 的网站权限可能也供该管理器内其他匹配的脚本使用。

如果看不到入口，检查在 Safari 正常标签页里访问的是 chatgpt.com，文件名以 .user.js 结束，脚本目录和授权正确。若只需要停用，关掉 Userscripts 中的页读开关再刷新。若已经安装了早期版本，用 0.6.1 的同名文件替换，避免并存多个版本。复制或替换后，先在 Safari 中打开 Userscripts 面板，再刷新页面。移除管理器、清理数据或切换版本前，先另存重要笔记。

## 可选的独立 Safari 扩展

**Folio-Safari-WebExtension.zip** 是给 Apple 打包工具的源码包，根目录包含 manifest.json。iPhone 无法直接把它当作 App 安装。Windows 浏览器可使用 [Apple 的 Safari Web Extension Packager](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect)，此路线需要 Apple Developer Program 会员和可用的 App Store Connect 权限。

1. 在 [App Store Connect](https://appstoreconnect.apple.com/) 的「App」中新建 iOS App 记录，使用团队自己的唯一标识符。
2. 在「用户和访问」中选 Xcode Cloud，再选 Safari Web Extension Packager，按页面提示选择相应记录、上传 **Folio-Safari-WebExtension.zip** 和所需图标。另有 1024 像素图标位于 WebExtension 目录。
3. 在 Xcode Cloud 查看打包报告，通过后按 TestFlight 流程邀请自己测试。安装后在 Safari 授权 chatgpt.com。使用独立版前先停用脚本版，避免出现两个入口。云端打包会使用会员的 Xcode Cloud 额度。

本次没有上传 Apple、申请账号、签名或发布。已在 Windows WebKit 的 393 × 852 模拟视口配合合成网页验证两种运行方式。Userscripts 存储和 Safari 标签页接口使用测试替身，另用 Chromium 的临时扩展环境检查真实扩展消息与数据库。尚未通过苹果打包器或 iPhone 真机安装验证。

## 留给你检查

在 iPhone 竖屏查看首页、含表格的便条和原生输入框，确认长按缩略图、便条的上拉与下滑，以及文字、页码与动态岛及底部工具条之间的距离，试试弹出键盘、收起便条、横向滑动时是否遮挡内容。
