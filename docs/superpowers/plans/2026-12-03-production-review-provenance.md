# 项目制作包与审片来源记录 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有项目交付流程上提供持久化制作简报、授权/来源记录和视频时间码审片反馈。

**Architecture:** `Project.productionBrief` 保存结构化项目简报；`Asset.metadataJson.rightsRecord` 与既有来源字段共同构成来源/权利记录；`DeliveryComment.timecodeMs` 记录精确视频批注位置。项目页与 token 分享页沿用现有 DeliveryShare/Item 接口和权限边界。

**Tech Stack:** Next.js App Router、TypeScript、Prisma、PostgreSQL JSONB、React HTML video。

---

## 文件职责

- `apps/server/prisma/schema.prisma`：增加 Project 简报和评论时间码字段。
- `apps/server/prisma/migrations/20261203000000_production_review_package/migration.sql`：新增字段的兼容迁移。
- `apps/web/src/app/api/projects/[projectId]/production-brief/route.ts`：项目简报读写及项目写权限检查。
- `apps/web/src/app/api/projects/[projectId]/assets/[assetId]/rights/route.ts`：接受严格校验的 rightsRecord 更新，维持既有 provenance 字段。
- `apps/web/src/app/api/delivery/[token]/comments/route.ts`：验证并持久化 timecodeMs。
- `apps/web/src/lib/delivery/service.ts`：只在 token 返回的 delivery item 内附带来源/授权摘要。
- `apps/web/src/app/projects/[id]/delivery/*`：制作简报和资产声明编辑。
- `apps/web/src/app/delivery/[token]/*`：视频播放和时间码反馈。

### Task 1: 持久化数据合同

- [x] 添加 `Project.productionBrief Json?` 与 `DeliveryComment.timecodeMs Int?`。
- [x] 创建只增加可空 JSONB / INTEGER 列的 PostgreSQL 迁移。
- [x] 验证代码/schema 只新增这两个持久化字段；未运行数据库迁移。

### Task 2: 项目制作简报 API 和编辑器

- [x] 用 `getCurrentUser()` 和 `requireProjectWriteAccess()` 保护简报读写。
- [x] 接受并保存 `targetAudience`、`deliverables`、`references`、`styleNotes`、`rightsNotes` 字符串字段；每项限制 4000 字符。
- [x] 在项目交付页放置轻量编辑表单，并显示保存状态；数据通过服务端项目字段持久化。

### Task 3: 资产权利声明和所选交付摘要

- [x] 增加项目范围内的 rightsRecord 更新接口：`status`、`scope`、`territory`、`expiresAt`、`proofUrl`、`verification`。
- [x] 仅允许 `verification: user-declared`；拒绝 verified、未知字段、超长文本、无效日期和非 HTTP(S) proof URL。
- [x] 与现有 metadataJson 合并保存，写入 `updatedAt`、`updatedBy`，不覆盖 lineage。
- [x] 只向 public delivery 的已选 DeliveryItem 序列化来源字段、rightsRecord 状态和摘要；不包含 prompt、私有未选 Asset 或未选 Canvas 节点。
- [x] 项目交付页展示可编辑权利记录，并如实标识“用户声明，未独立核验”。

### Task 4: 审片播放器和时间码批注

- [x] 用原生 `<video controls>` 提供选中视频播放。
- [x] 在反馈表单中同步当前播放毫秒，并允许将播放位置绑定到评论。
- [x] 评论 API 验证 0 至 24 小时，并要求 timecodeMs 对应 share 中 video 类型的目标项。
- [x] 将 `timecodeMs` 写入数据库并在反馈列表渲染 `HH:MM:SS.mmm`；非视频评论传 null。

### Task 5: 检查

- [x] `git diff --check`。
- [x] `cd apps/web && npx tsc --noEmit`。
- [x] `cd apps/web && npx next build`。
- [x] 未部署、执行数据库迁移、调用生成、付费、支付、Provider 或执行器变更。
