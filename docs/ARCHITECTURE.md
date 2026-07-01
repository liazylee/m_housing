# Athlone Home Assistant 架构与数据说明

本文档说明当前项目如何组织、数据如何存储、API 如何读写，以及后续维护时应该从哪里入手。

## 1. 项目定位

这是一个基于 Next.js 的个人买房决策辅助工具。它不抓取实时房源，不替代 surveyor、valuer、solicitor 或 lender。系统的核心目标是：

- 让预算情景可切换、可解释、可重算；
- 让看房记录结构化，减少现场手写；
- 把街道档案、PPR 样本、价格护栏、预算、偏好评分和红旗放到同一套规则里；
- 保证历史记录不存计算结果，而是在设置变化后即时按新规则重算。

## 2. 技术栈

- `Next.js App Router`：页面和 API route。
- `React + TypeScript`：界面和类型约束。
- `TanStack Query`：客户端数据获取与缓存，按模块懒加载。
- `Tailwind CSS`：移动端优先的 UI 样式。
- `better-sqlite3 + SQLite`：服务端本地数据库。
- `ESLint + TypeScript`：静态检查。

默认 SQLite 文件：

```text
data/athlone-home-assistant.sqlite
```

可通过环境变量覆盖：

```bash
SQLITE_DB_PATH=/absolute/path/to/app.sqlite npm run dev
```

## 3. 文件结构

```text
app/
  api/
    backup/
    last-backup/
    listings/
    params/
    ppr/
    settings/
    streets/
  layout.tsx
  page.tsx
  providers.tsx
  globals.css

lib/
  db.ts
  backup.ts
  seed.ts
  types.ts
  valuation.ts
  repositories/
    search.ts
    bootstrap.ts
    SettingsRepository.ts
    StreetRepository.ts
    ListingRepository.ts
    PprRepository.ts
    BackupRepository.ts
  services/
    SettingsService.ts
    StreetService.ts
    ListingService.ts
    PprService.ts
    BackupService.ts
    LookupService.ts

docs/
  ARCHITECTURE.md
```

关键文件职责：

- `app/page.tsx`：主工作台。包含首页、街道筛选、看房录入、红旗、榜单、设置、数据管理几个 tab。数据通过 TanStack Query 按模块懒加载（settings / params / streets / ppr / listings / lastBackup 各自一个缓存），写入后调用 `invalidateQueries()` 刷新。
- `app/providers.tsx`：客户端 `QueryClientProvider`，在 `layout.tsx` 中包裹整个应用。
- `app/api/**/route.ts`：服务端 API。只负责 HTTP、解析参数、调用 Service，不含 SQL。
- `lib/db.ts`：SQLite 连接、表结构、索引，以及 `meta` 键值读写（`getMeta`/`setMeta`）。
- `lib/repositories/*`：数据持久化层，只写 SQL 与行 <-> 对象映射，不含业务逻辑。`bootstrap.ts` 负责首次 seed 和街道目录迁移；`search.ts` 是街道/PPR 共用的模糊匹配。
- `lib/services/*`：业务逻辑层。API 只调用 Service；Service 调用 Repository。目前多为轻量封装（在读之前调用 `ensureSeeded()`），后续阶段会加入分页、排序、校验、聚合等逻辑。
- `lib/types.ts`：业务数据模型，是整个项目的数据契约。
- `lib/seed.ts`：首次启动时写入 SQLite 的默认配置、街道样例、PPR 样例和空 Listing 模板。
- `lib/valuation.ts`：预算、估价、评分、红旗和结论引擎。这里是纯函数，不直接读写数据库。
- `lib/backup.ts`：客户端 JSON 导入导出 helper，内部调用 `/api/backup`。

计算公式、参数含义和现实用途的中文说明见：

- [计算数字逻辑说明](./CALCULATION_LOGIC.zh.md)

## 4. 架构分层

项目分层如下：

1. UI 层：`app/page.tsx`
   负责收集用户输入、展示计算结果、调用 API 保存/删除/导入/导出。

2. API 层：`app/api/*`
   只负责 HTTP、参数解析和调用 Service，不写 SQL。

3. Service 层：`lib/services/*`
   业务逻辑层。API 只经由 Service 访问数据；Service 在读之前调用 `ensureSeeded()`，再委托 Repository。后续阶段的分页、排序、校验、聚合都加在这一层。

4. Repository 层：`lib/repositories/*`
   数据持久化层，只含 SQL 与行 <-> 对象映射，不含业务逻辑。

5. SQLite 层：`lib/db.ts`
   负责连接、表结构、索引和 `meta` 键值读写。

6. 计算引擎层：`lib/valuation.ts`
   输入 `Listing`、`StreetProfile`、`BuyerSetting`、`GeneralParams`、`PprComparable[]`，输出实时评估结果。当前在 UI 层（`app/page.tsx`）内实时调用。

依赖方向单向：`API → Service → Repository → db`。`bootstrap.ts`（seed/迁移）位于 Repository 层，向上被 Service 调用，向下调用其它 Repository，因此依赖图无环。

重要原则：计算结果不落库。`ListingEvaluation`、`BudgetResult`、红旗列表、评分、结论都是展示时实时计算出来的。

## 5. 启动和 Seed 流程

首次请求 API 时：

1. API route 调用对应的 Service。
2. `lib/db.ts` 在模块加载时创建 SQLite 文件、表和索引。
3. Service 调用 `bootstrap.ts` 的 `ensureSeeded()`，检查 `meta.seeded`。
4. 如果没有 seed，则写入：
   - `meta.buyerSetting`
   - `meta.generalParams`
   - `meta.lastBackupAt`
   - `streets`
   - `ppr`
5. 页面通过 TanStack Query 分别调用 `/api/settings`、`/api/params`、`/api/streets`、`/api/ppr`、`/api/listings`、`/api/last-backup` 懒加载各模块数据。
6. 每条 listing 在页面中通过 `evaluateListing()` 实时生成展示结果。

## 6. SQLite 数据结构

SQLite 表在 `lib/db.ts` 中创建。

```sql
create table meta (
  key text primary key,
  value text not null
);

create table streets (
  select_key text primary key,
  region text not null,
  street_grade text not null,
  data text not null
);

create table ppr (
  id text primary key,
  street_key text not null,
  date text not null,
  data text not null
);

create table listings (
  id text primary key,
  street_key text not null,
  offer_status text not null,
  visit_date text not null,
  data text not null
);
```

`data` 字段保存完整 JSON 对象；常用筛选字段单独冗余为列，便于排序和索引。这样既保留结构化查询能力，也减少业务字段变化时的迁移成本。

## 7. API

当前接口：

- `GET /api/settings`：读取买家设置。
- `PUT /api/settings`：保存买家设置。
- `GET /api/params`：读取估价参数。
- `PUT /api/params`：保存估价参数。
- `GET /api/listings`：读取看房记录。无查询参数时返回完整数组；带 `page`/`pageSize`/`status`/`street`/`sort`/`order`/`search` 时返回分页信封 `{page,pageSize,total,items}`。
- `POST /api/listings` / `PUT /api/listings`：新增或更新看房记录。
- `DELETE /api/listings/[id]`：删除看房记录。
- `GET /api/streets`：读取街道档案。无参数返回完整数组；`q=` 走模糊搜索；带 `region`/`grade`/`beds`/`maxBudget`/`page`/`pageSize`/`sort`/`order`/`search` 时返回分页信封。
- `POST /api/streets` / `PUT /api/streets`：新增或更新街道档案。
- `DELETE /api/streets/[selectKey]`：删除街道档案。
- `GET /api/ppr`：读取 PPR 样本。无参数返回完整数组；`q=` 走模糊搜索；`streetKey=` 返回某街道近样本；带 `page`/`pageSize`/`street`/`dateFrom`/`dateTo`/`priceMin`/`priceMax`/`sort`/`order`/`search` 时返回分页信封。
- `POST /api/ppr` / `PUT /api/ppr`：新增或更新 PPR 样本。
- `DELETE /api/ppr/[id]`：删除 PPR 样本。
- `GET /api/lookup/streets?q=`：街道自动补全，仅返回 `{selectKey,name,region}`。
- `GET /api/lookup/regions`：去重后的 region 列表。
- `GET /api/lookup/street-grades`：街道评级枚举 `["S","A","B","C","Watch"]`。
- `GET /api/last-backup`：读取上次备份时间 `{ lastBackupAt }`。
- `GET /api/backup`：导出完整 JSON。
- `POST /api/backup`：按 `merge` 或 `replace` 导入完整 JSON。

分页/排序/搜索约定：`pageSize` 默认 20、上限 100（streets 沿用旧默认 10、上限 50）；`order` 取 `asc`/`desc`，默认 `desc`；带 `search` 时用与 `q=` 相同的模糊评分，再在结果内分页。无参数的数组响应保持向后兼容：当前 UI 经 TanStack Query 懒加载这些完整数组用于客户端评估；带参数的分页信封供后续按需查询使用。

## 8. 数据管理

页面的“数据”tab 支持：

- 导出完整 JSON；
- 导入完整 JSON，支持合并或替换；
- 新增、编辑、删除街道档案；
- 新增、编辑、删除 PPR 样本；
- 看房记录可在“看房”页新增、保存和删除。

## 9. 核心模型

类型定义集中在 `lib/types.ts`：

- `BuyerSetting`：当前预算情景、预算情景列表、偏好滑块、硬规则。
- `GeneralParams`：估价引擎参数。
- `StreetProfile`：街道档案和价格护栏。
- `PprComparable`：PPR 可比成交样本。
- `Listing`：具体看房记录。
- `ListingEvaluation`：实时计算结果，不入库。

Unknown 是合法输入。未知面积、未知 BER、未知维修预算不会让计算崩溃。

## 10. 维护建议

- 新增业务字段时，先更新 `lib/types.ts`，再更新 `lib/seed.ts` 默认值和 `app/page.tsx` 表单。
- 如果字段需要查询排序，再在 `lib/db.ts` 中增加冗余列和索引，并在对应 Repository 里写查询；否则只存进 JSON `data` 即可。
- SQL 只写在 `lib/repositories/*`，业务逻辑只写在 `lib/services/*`，API route 不写 SQL。
- 修改估价、评分、红旗逻辑时优先改 `lib/valuation.ts`，不要把计算结果写入 SQLite。
- 大批量数据导入可以先复用 `/api/backup` 的 JSON 格式；如果要支持 CSV，再新增专门的导入 API。

