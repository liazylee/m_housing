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
    listings/
    params/
    ppr/
    settings/
    state/
    streets/
  layout.tsx
  page.tsx
  globals.css

lib/
  backup.ts
  seed.ts
  sqlite.ts
  types.ts
  valuation.ts

docs/
  ARCHITECTURE.md
```

关键文件职责：

- `app/page.tsx`：主工作台。包含首页、街道筛选、看房录入、红旗、榜单、设置、数据管理几个 tab。
- `app/api/**/route.ts`：服务端 API。页面通过 `fetch` 调用这些接口读写 SQLite。
- `lib/sqlite.ts`：SQLite schema、seed 初始化、CRUD、备份导入导出。
- `lib/types.ts`：业务数据模型，是整个项目的数据契约。
- `lib/seed.ts`：首次启动时写入 SQLite 的默认配置、街道样例、PPR 样例和空 Listing 模板。
- `lib/valuation.ts`：预算、估价、评分、红旗和结论引擎。这里是纯函数，不直接读写数据库。
- `lib/backup.ts`：客户端 JSON 导入导出 helper，内部调用 `/api/backup`。

计算公式、参数含义和现实用途的中文说明见：

- [计算数字逻辑说明](./CALCULATION_LOGIC.zh.md)

## 4. 架构分层

项目分为四层：

1. UI 层：`app/page.tsx`
   负责收集用户输入、展示计算结果、调用 API 保存/删除/导入/导出。

2. API 层：`app/api/*`
   负责暴露应用状态、设置、参数、房源、街道、PPR 和备份接口。

3. 数据访问层：`lib/sqlite.ts`
   负责 SQLite 表结构、首次 seed、持久化、CRUD 和备份恢复。

4. 计算引擎层：`lib/valuation.ts`
   输入 `Listing`、`StreetProfile`、`BuyerSetting`、`GeneralParams`、`PprComparable[]`，输出实时评估结果。

重要原则：计算结果不落库。`ListingEvaluation`、`BudgetResult`、红旗列表、评分、结论都是展示时实时计算出来的。

## 5. 启动和 Seed 流程

首次请求 API 时：

1. API route 调用 `lib/sqlite.ts`。
2. `sqlite.ts` 创建 SQLite 文件和表。
3. `ensureSeeded()` 检查 `meta.seeded`。
4. 如果没有 seed，则写入：
   - `meta.buyerSetting`
   - `meta.generalParams`
   - `meta.lastBackupAt`
   - `streets`
   - `ppr`
5. 页面调用 `/api/state` 读取 setting、params、streets、ppr、listings。
6. 每条 listing 在页面中通过 `evaluateListing()` 实时生成展示结果。

## 6. SQLite 数据结构

SQLite 表在 `lib/sqlite.ts` 中创建。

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

- `GET /api/state`：读取页面所需的完整状态。
- `GET /api/settings`：读取买家设置。
- `PUT /api/settings`：保存买家设置。
- `GET /api/params`：读取估价参数。
- `PUT /api/params`：保存估价参数。
- `GET /api/listings`：读取看房记录。
- `POST /api/listings` / `PUT /api/listings`：新增或更新看房记录。
- `DELETE /api/listings/[id]`：删除看房记录。
- `GET /api/streets`：读取街道档案。
- `POST /api/streets` / `PUT /api/streets`：新增或更新街道档案。
- `DELETE /api/streets/[selectKey]`：删除街道档案。
- `GET /api/ppr`：读取 PPR 样本。
- `POST /api/ppr` / `PUT /api/ppr`：新增或更新 PPR 样本。
- `DELETE /api/ppr/[id]`：删除 PPR 样本。
- `GET /api/backup`：导出完整 JSON。
- `POST /api/backup`：按 `merge` 或 `replace` 导入完整 JSON。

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
- 如果字段需要查询排序，再在 `lib/sqlite.ts` 中增加冗余列和索引；否则只存进 JSON `data` 即可。
- 修改估价、评分、红旗逻辑时优先改 `lib/valuation.ts`，不要把计算结果写入 SQLite。
- 大批量数据导入可以先复用 `/api/backup` 的 JSON 格式；如果要支持 CSV，再新增专门的导入 API。
