# L 站帖子查找增强 v2.5.2 - Firefox 版（帖子工作台）

适用于 `https://linux.do` 的 Firefox 扩展（Manifest V3，含 gecko 配置，Firefox 142+）。

## v2.5.2 修复

- **修复后台脚本在 Firefox 上完全不启动**：之前 manifest 只声明了 `background.service_worker`，而 Firefox 至今不支持扩展 service worker（`extensions.backgroundServiceWorker.enabled` 被锁定为 `false`），后台脚本从未运行，DeepSeek 精排在火狐上必然失败。现在改为 Firefox 支持的 `background.scripts`（事件页）。`background.js` 本来就是按 service worker 的约束写的，在事件页里同样能正常工作。
- 其余修复与 Chrome 版 v2.5.2 一致（批量获取时间窗口漂移、持续拉取被静默关闭、缓存无上限增长、AI 范围与页签不一致、破坏性操作确认、存储失败提示等），详见 `../L站帖子查找增强/README.md`。

功能与 Chrome 版完全一致：

- 高价值帖子提取：使用标题、分类、标签、摘要、外部资料链接和互动数据进行本地 0-100 分规则评分，重点识别资源、漏洞、安全研究、注册机、原理、方法、教程和开源内容；可在“高价值”页签按 50/60/70/80 分门槛筛选，不使用 AI、不上传内容。
- DeepSeek 价值精排：API Key 仅由扩展后台使用，默认只保存在会话；可选择 `deepseek-chat`、`deepseek-reasoner` 或手动模型名。AI 评分缓存至 IndexedDB，支持暂停继续、AI 精选页签、AI 价值优先排序及漏洞/白嫖/羊毛偏好权重；可选补充首帖和点赞较高的两条回复。
- 按最近 1-10 天批量获取帖子（走 L 站 JSON 接口，限流自动重试，可暂停续传，进度按时间覆盖度显示，中断后继续会补抓最新页）。
- 插件内分页浏览：上一页 / 下一页 / 首末页 / 页码跳转，每页 20/30/50 条，帖子新标签页打开。
- 搜索筛选：多词共搜、仅标题搜索、排除词、分类 / 标签 / 发帖人、屏蔽用户、回复数 / 浏览量下限、时间范围与时间依据、隐藏已读。
- 排序：最新活动、最新发布、热度、最多回复、最多浏览。
- 收藏与已读：星标收藏、收藏备注、独立收藏页签、JSON 导出导入（含备注）；点开过的帖子自动标记已读，可一键隐藏。
- 深色模式：自动 / 浅色 / 深色三态；持续拉取间隔 15/30/60 秒可选；桌面面板宽度可拖拽调节；←/→ 翻页快捷键；自带扩展图标。
- 数据保存在 IndexedDB，刷新和重开浏览器自动恢复；30 天 / 2 万条自动清理。
- v2.3 起插件不再改动原站列表（不隐藏、不重排，只加星标），页面变动走节流轻同步，真实站点上不再拖慢页面（实测页面风暴下主线程占用降为约 1/8）。
- 桌面双栏工作台，手机端（Firefox for Android）底部抽屉布局。

## 临时安装（桌面 Firefox）

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 点击“临时载入附加组件”。
3. 选择本目录中的 `manifest.json`。
4. 打开或刷新 `https://linux.do/latest`。

注意：临时附加组件在 Firefox 重启后会失效，需要重新载入；想长期使用可将 zip 提交到 AMO 自签名。

## 权限说明

仅请求 `https://linux.do/*` 主机权限用于读取同源的主题列表接口，以及 `https://api.deepseek.com/*` 用于可选的 AI 精排（未填写 API Key 时不会发起任何请求）；不收集、不上传任何数据（`data_collection_permissions: none`）。

## 与 Chrome 版的关系

本目录的 `content.js`、`background.js`、`styles.css`、`options.*` 与 `../L站帖子查找增强/` 逐字节相同，**不要直接改这里**：先改 Chrome 目录，再在工作区根目录执行同步脚本。

```bash
node tools/sync-shared.mjs
```

只有 `manifest.json` 是本目录独有的（`background.scripts` 与 `browser_specific_settings`）。
