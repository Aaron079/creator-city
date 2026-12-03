# 项目制作包、审片批注与授权来源设计

## 目标

让项目团队能在现有项目交付页维护制作简报、审片版本与可追溯的资产来源/授权记录，并让受控交付链接上的反馈落到对应视频时间点。

## 方案

- 在 `Project` 上保存可选的结构化 `productionBrief`，供项目成员维护目标受众、交付规格、参考风格和权利备注。
- 沿用 `DeliveryShare` 和 `DeliveryItem` 表示一次被明确选择的审片版本；外部页面只读取 share 的选择项，并保留现有过期、停用边界。
- 在 `DeliveryComment` 增加可空 `timecodeMs`，视频播放时间随评论持久化；非视频和整体评论保持为空。
- 授权/来源继续保存于 `Asset.metadataJson`：保留现有 `sourceAssetIds`、provider lineage 和 `licenseIntent`，增补 `rightsRecord`，其状态明确区分 `user-declared` 与 `verified`。本轮 UI 只允许用户声明，不提供“已核验”设置。
- 项目交付页增加轻量简报编辑、授权记录编辑和逐条视频播放器。交付摘要只展示所选项目的来源/授权摘要，不泄露项目未选资产。

## 边界

不创建新项目、交付、审片或授权平行存储；不改支付、Provider、生成、执行器、数据库目标、云部署或杭州配置；不触发付费模型调用。数据库迁移只添加可空字段，不在本地外执行。

## 验收

- 项目简报通过服务端 API 保存并在刷新后恢复。
- 每个视频交付项可以播放；评论可以绑定该项和当前播放毫秒位置，服务端验证时间码非负且目标项属于当前 share。
- 分享页仅获得所选 delivery items 的来源/rights 摘要；未授权资产不可由 token 访问；过期/停用链接仍不可访问。
- 资产授权声明服务端持久化，默认 `user-declared`，用户不能通过请求将其设置为 `verified`。
- `cd apps/web && npx tsc --noEmit` 与 `cd apps/web && npx next build` 成功。
