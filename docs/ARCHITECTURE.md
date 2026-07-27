# Athlone Home Assistant 架构与数据说明

本文档说明当前项目如何组织、数据如何存储、API 如何读写，以及后续维护时应该从哪里入手。

## 1. 项目定位

这是一个基于 Next.js 的个人买房决策辅助工具。它不抓取实时房源，不替代 surveyor、valuer、solicitor 或 lender。（看房录入提供 `/api/scrape` 的 Daft.ie 单房源手动解析辅助，按需解析用户给出的单个房源页，不做批量或定时抓取。）系统的核心目标是：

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
- `next-auth v5 (Auth.js) + bcryptjs`：邮箱密码登录（JWT session）与邀请码注册。
- `ESLint + TypeScript`：静态检查。

必需环境变量（见 `.env.example`，本地放 `.env.local`）：

```bash
AUTH_SECRET=...        # Auth.js 会话签名密钥（openssl rand -base64 32）
AUTH_INVITE_CODE=...   # 注册邀请码；留空时注册关闭
```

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
      [id]/
    lookup/
      counties/
      regions/
      street-grades/
      street-match/
      streets/
    market/
    params/
    ppr/
      [id]/
      refresh/
      stats/
    scrape/
    settings/
    streets/
      [selectKey]/
  layout.tsx
  page.tsx
  providers.tsx
  globals.css

components/
  i18n.tsx            # I18nContext + useT（React 侧；lib/i18n.ts 保持纯数据）
  ui/                 # fields / metrics / FlagPill / Segmented / ScenarioSwitch
  charts/             # TrendChart / StackedBarChart（内联 SVG）
  shared/             # PprList（三处 PPR 对照的统一渲染）
  tabs/
    DashboardTab.tsx
    ViewingTab.tsx    # 子视图壳：记录 / 榜单 / 红旗
    StreetsTab.tsx
    MarketTab.tsx
    SettingsTab.tsx   # 子视图壳：偏好与规则 / 预算情景 / 数据与备份
    viewing/          # ListingEditor / ScrapePanel / Checklist / EvaluationCard / Watchlist / Flags
    settings/         # RulesPanel / ScenariosPanel / DataPanel

lib/
  db.ts
  backup.ts
  api.ts              # apiJson 与设置保存 helper
  format.ts           # money / percent / pretty
  options.ts          # 表单选项字典（含 region / grade）
  palette.ts          # 颜色单一来源（tailwind 与图表共用）
  sw-cleanup.ts
  i18n.ts
  seed.ts
  types.ts
  valuation.ts
  repositories/
    search.ts
    bootstrap.ts
    pagination.ts
    SettingsRepository.ts
    StreetRepository.ts
    ListingRepository.ts
    PprRepository.ts
    LookupRepository.ts
    MarketRepository.ts
    BackupRepository.ts
  services/
    SettingsService.ts
    StreetService.ts
    ListingService.ts
    PprService.ts
    PprRefreshService.ts
    MarketService.ts
    BackupService.ts
    LookupService.ts

docs/
  ARCHITECTURE.md
  CALCULATION_LOGIC.zh.md
```

关键文件职责：

- `app/page.tsx`：主工作台的编排层（约 300 行）。持有全部根状态（当前 tab 与子视图、语言、看房草稿、街道筛选条件）、8 个 TanStack Query 缓存和全部写入函数；各 tab 的渲染在 `components/tabs/*`。导航为 5 个顶级 tab：首页 / 看房（子视图：记录 · 榜单 · 红旗）/ 街道 / 行情 / 设置（子视图：偏好与规则 · 预算情景 · 数据与备份）；移动端导航固定在底部。跨 tab 跳转（新建看房、街道「用于看房」、首页状态卡）统一经根组件的 `openListingRecord()` 落到看房·记录子视图。行情 tab 展示 CSO 中位价曲线（区域可选全部 140 个 Eircode 区域或全爱尔兰汇总，叠加当前预算情景的绝对上限/舒适买入价参考线）、PPR 年度趋势图（范围可选 Athlone 镇 / 全爱尔兰 / 任一郡；中位价 + P25–P75 区间、成交量新旧拆分）和 PPR 分页浏览（仅本地两郡数据，全国表不存地址）；页内有"刷新 CSO 数据"和"刷新 PPR 数据"两个手动刷新按钮。图表为内联 SVG，无图表依赖。数据通过 TanStack Query 按模块懒加载（settings / params / streets / ppr / listings / lastBackup 各自一个缓存），写入后调用 `invalidateQueries()` 刷新。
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

1. UI 层：`app/page.tsx`（状态与编排）+ `components/`（渲染）
   page.tsx 持有根状态、query 缓存与写入函数；components/tabs/* 负责收集用户输入、展示计算结果，经 props 回调保存/删除/导入/导出。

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
5. 页面通过 TanStack Query 分别调用 `/api/settings`、`/api/params`、`/api/listings`、`/api/last-backup` 懒加载各模块数据；街道与 PPR 不再整表下载，而是根据"看房记录 + 当前草稿"用到的街道键，按需调用 `/api/streets?keys=...` 和 `/api/ppr?streetKeys=...`。
6. 每条 listing 在页面中通过 `evaluateListing()` 实时生成展示结果；街道档案缺失的 listing 显示"街道档案缺失"，不再退回到任意街道估价。

### 登录与多用户

- 根目录 `proxy.ts`（Next 16 的 middleware 替代）守卫所有路由：未登录访问页面重定向 `/login`，访问 `/api/*` 返回 JSON 401。公开例外：`/login`、`/register`、`/api/auth/*`、`/api/register` 和 PWA 壳资源（manifest/sw/icon）。
- 认证配置拆两层：`auth.config.ts`（无 DB，供 proxy 打包）+ `auth.ts`（Credentials `authorize` 查库比对 bcrypt 哈希）。JWT session，`user.id`/`role` 写进 token。**`proxy.ts` 不得 import `lib/db.ts`**（native 模块不能进 proxy bundle）。
- 注册走 `POST /api/register`（非 Auth.js）：校验 `AUTH_INVITE_CODE`（timingSafeEqual）、邮箱唯一、密码 ≥8 位。第一个注册账号 `role='owner'`，其余 `member`。
- 数据归属：`listings`、`buyerSetting`、`generalParams`、`lastBackupAt` 每用户私有（`listings.user_id` 列 + `user_meta` 表）；`streets`、`ppr`、`ppr_national`、`cso_series` 全员共享。
- 存量迁移：`lib/db.ts` 启动时做幂等列迁移（`listings.user_id`，`''` 表示未认领），`claimLegacyData()` 在启动和 owner 注册时把未认领 listings 和 meta 里的旧设置移交 owner。
- 私有路由（listings/settings/params/backup/last-backup）在 handler 里经 `lib/auth-helpers.ts` 的 `currentUserId()` 二次校验（含用户已删除检查）；共享路由只依赖 proxy 守卫。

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
  -- 另有幂等迁移追加的 user_id text not null default ''（'' = 未认领的旧数据）
);

-- 登录账号（Auth.js Credentials）。密码只存 bcrypt 哈希；
-- 第一个注册账号是 owner，自动认领所有登录功能上线前的数据。
create table users (
  id text primary key,
  email text not null unique collate nocase,
  password_hash text not null,
  name text not null default '',
  role text not null default 'member',
  created_at text not null
);

-- meta 的每用户版本：buyerSetting / generalParams / lastBackupAt。
-- 全局键（seeded、streetCatalogVersion、csoMeta、poiSeedVersion、
-- pprRefreshMeta…）仍在 meta。
create table user_meta (
  user_id text not null,
  key text not null,
  value text not null,
  primary key (user_id, key)
);

-- 共享兴趣点（校区/雇主/学校…）。可编辑；seed 三个（tus/ida/town_centre，
-- id 对齐 BuyerSetting.mainWorkplace）；进 JSON 备份。
create table pois (
  id text primary key,
  data text not null
);

-- 街道→POI 距离缓存（Nominatim 定位 + OSRM 车程 + 本地步行估算）。
-- 派生数据，可随时重算；不进 JSON 备份。街道坐标存在 StreetProfile JSON
-- 的可选 lat/lng 字段上（geocodeSource: nominatim|manual）。
create table street_distances (
  street_key text not null,
  poi_id text not null,
  computed_at text not null,
  data text not null,
  primary key (street_key, poi_id)
);

-- 全国 PPR 轻量统计表：无地址、无街道匹配，仅供行情统计。
-- 由 scripts/import_ppr.py 建立/刷新；不进 JSON 备份（可随时从公开数据重建）。
create table ppr_national (
  id text primary key,
  county text not null,
  date text not null,
  price real not null,
  not_full_market integer not null,
  vat_exclusive integer not null,
  is_new integer not null
);

-- CSO 序列缓存：HPM08 全部 140 个 Eircode 区域的 4 条中位价序列
-- （median_all/median_ftb/median_new/median_existing）+ HPM09 全部 RPPI
-- 区域（series='rppi'）。每次 CSO 刷新整表替换；区域标签存 meta.csoMeta；
-- 不进 JSON 备份。
create table cso_series (
  series text not null,
  area text not null,
  month text not null,
  value real,
  primary key (series, area, month)
);
```

`data` 字段保存完整 JSON 对象；常用筛选字段单独冗余为列，便于排序和索引。这样既保留结构化查询能力，也减少业务字段变化时的迁移成本。

## 7. API

除 `/api/auth/*` 与 `/api/register` 外，所有接口都要求登录（`proxy.ts` 对未登录请求直接返回 401）。listings/settings/params/backup/last-backup 按当前登录用户读写；streets/ppr/market/lookup/scrape 为全员共享。

当前接口：

- `GET/POST /api/auth/[...nextauth]`：Auth.js 内置端点（登录 callback、session、csrf、signout）。
- `POST /api/register`：邀请码注册。`{name,email,password,inviteCode}`；403 邀请码错误 / 409 邮箱已存在 / 400 校验失败。
- `GET /api/settings`：读取当前用户的买家设置。
- `PUT /api/settings`：保存买家设置。
- `GET /api/params`：读取估价参数。
- `PUT /api/params`：保存估价参数。
- `GET /api/listings`：读取看房记录。无查询参数时返回完整数组；带 `page`/`pageSize`/`status`/`street`/`sort`/`order`/`search` 时返回分页信封 `{page,pageSize,total,items}`。
- `POST /api/listings` / `PUT /api/listings`：新增或更新看房记录。
- `DELETE /api/listings/[id]`：删除看房记录。
- `GET /api/streets`：读取街道档案。无参数返回完整数组；`q=` 走模糊搜索；重复的 `keys=` 参数（`?keys=a&keys=b`）按 selectKey 批量返回；带 `region`/`grade`/`beds`/`maxBudget`/`page`/`pageSize`/`sort`/`order`/`search` 时返回分页信封。
- `POST /api/streets` / `PUT /api/streets`：新增或更新街道档案。
- `DELETE /api/streets/[selectKey]`：删除街道档案。
- `GET /api/ppr`：读取 PPR 样本。无参数返回完整数组（仅保留向后兼容，UI 不再调用）；`q=` 走模糊搜索；`streetKey=` 返回某街道近样本；重复的 `streetKeys=` 参数按街道键批量返回全部样本；带 `page`/`pageSize`/`street`/`dateFrom`/`dateTo`/`priceMin`/`priceMax`/`sort`/`order`/`search` 时返回分页信封。
- `POST /api/ppr` / `PUT /api/ppr`：新增或更新 PPR 样本。
- `DELETE /api/ppr/[id]`：删除 PPR 样本。
- `GET /api/ppr/stats?scope=`：PPR 年度统计，返回每年成交量、新房/二手拆分和中位价、P25、P75。`athlone`/`westmeath`/`roscommon` 读街道匹配的 `ppr` 表；`national` 与 `county:<郡名>` 读全国轻量表 `ppr_national`。价格统计剔除 `notFullMarketPrice`，新房价按 13.5% VAT 还原（新房判断同时匹配英文 "New" 与爱尔兰语 "Nua"）。
- `POST /api/ppr/refresh`：应用内 PPR 刷新。服务端经 `PprRefreshService` 调用 `python3 scripts/import_ppr.py --download --json`，从 propertypriceregister.ie 下载最近 3 个月的全国月度 CSV：整月替换 `ppr_national`（处理 44 天申报回补与 PSRA 价格修订），并对配置郡（Westmeath/Roscommon）走街道匹配更新 `ppr` 表。需要本机有 `python3`。
- `GET /api/lookup/counties`：`ppr_national` 中去重后的郡列表（行情页范围下拉用）。
- `GET /api/market?area=`：按 Eircode 区域读取缓存的 CSO 行情快照（默认 `N37`；`-` 为全爱尔兰汇总），返回该区域的中位价四条序列（全部/首购/新房/二手）、区域列表和估价用的 Midland RPPI 指数。未缓存时 `updatedAt` 为 `null`。
- `POST /api/market?area=`：从 CSO PxStat 拉取 HPM09（全部 20 个 RPPI 区域）与 HPM08（全部 140 个 Eircode 区域 × 4 条中位价序列），整体替换 `cso_series` 表（约 10.9 万行）。仅由用户在行情页手动触发；缓存后离线可切换任意区域。**24h TTL 节流 + 进程内并发锁**：TTL 内返回 `refreshStatus:"fresh"` 不外呼；已有刷新在跑时返回 202 `"inProgress"`；`?force=true` 只绕过 TTL、不绕过锁。PPR 刷新（`POST /api/ppr/refresh?force=`）同样语义，成功后写 `meta.pprRefreshMeta`（`/api/ppr/stats` 以 `refreshedAt` 透出）；national 统计按郡 memo 化（约 80 万行全表扫描 ≈1s），PPR 刷新成功后清空。多用户下 N 人点刷新在一个 TTL 窗口内最多产生 1 次外部请求。
- `GET /api/pois`：共享兴趣点列表。
- `POST /api/pois`：新增兴趣点。带 `lat/lng` 直接保存（manual）；只带地址则服务端经 Nominatim 定位（422 = 定位失败，前端转手动坐标输入）。
- `PUT /api/pois/[id]` / `DELETE /api/pois/[id]`：更新/删除兴趣点；坐标变更或删除会级联清除该 POI 的距离缓存。
- `GET /api/streets/[selectKey]/distances`：纯缓存读（永不外呼），返回该街道到每个 POI 的 `{straightM, driveM/driveMin(OSRM), walkM/walkMin(直线×1.3 @5km/h 估算), error?}`。
- `POST /api/streets/[selectKey]/distances?force&regeocode`：计算并缓存。街道无坐标时先 Nominatim 定位（回退链：默认→bounded→按 region 映射县名；结果须落在 Athlone 边界框内），失败持久化 `geocodeFailedAt` 返回 422；OSRM 失败仍落直线+步行估算行（部分成功 200）。外部调用只在此处发生，遵守 Nominatim 1 req/s 政策，结果永久缓存。
- `GET /api/lookup/streets?q=`：街道自动补全，仅返回 `{selectKey,name,region}`。
- `GET /api/lookup/street-match?address=`：在街道名中找出现于地址文本的最长匹配，返回 `{selectKey|null}`（抓取后自动挂街道用）。
- `GET /api/lookup/regions`：去重后的 region 列表。
- `GET /api/lookup/street-grades`：街道评级枚举 `["S","A","B","C","Watch"]`。
- `POST /api/scrape`：Daft.ie 单房源解析辅助。请求体传 `{url}`（仅接受 daft.ie 域名，服务端带浏览器 UA 抓取）或 `{html}`（用户从自己浏览器粘贴的页面源码，绕过 Daft 对服务端抓取的 Cloudflare 拦截）；解析页面内嵌的 `__NEXT_DATA__` JSON，返回 `address/listingPrice/bedrooms/bathrooms/propertyType/sqm/ber/description` 中能识别到的部分字段（面积按 ft² 自动换算 m²，BER/房型映射到表单选项值）。仅用于看房录入时手动预填单个房源，不是爬虫。
- `GET /api/last-backup`：读取当前用户的上次备份时间 `{ lastBackupAt }`。
- `GET /api/backup`：导出 JSON = 当前用户的私有数据（设置 + 看房记录）+ 完整共享 streets/ppr（让备份文件自包含）。
- `POST /api/backup`：按 `merge` 或 `replace` 导入。私有部分写入当前用户；streets/ppr 一律合并 upsert；`replace` 只清空当前用户自己的 listings，不动共享表；导入的 listing id 若已属于其他用户则换新 UUID，不会抢占。

分页/排序/搜索约定：`pageSize` 默认 20、上限 100（streets 沿用旧默认 10、上限 50）；`q=` 模糊搜索另接受 `limit=`（默认 10，自动补全场景用），适用于 `/api/streets?q=`、`/api/ppr?q=`、`/api/ppr?streetKey=`、`/api/lookup/streets?q=`；`order` 取 `asc`/`desc`，默认 `desc`；带 `search` 时用与 `q=` 相同的模糊评分，再在结果内分页。无参数的完整数组响应仅保留向后兼容；UI 已改为按需加载：街道/PPR 用 `keys=`/`streetKeys=` 批量取需要的行，数据页的总数用 `page=1&pageSize=1` 信封的 `total` 字段。

## 8. 数据管理

设置 tab 的「数据与备份」子视图支持：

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

- 新增业务字段时，先更新 `lib/types.ts`，再更新 `lib/seed.ts` 默认值和 `components/tabs/` 下对应表单（看房表单在 `components/tabs/viewing/ListingEditor.tsx`，现场检查清单在 `components/tabs/viewing/Checklist.tsx`，其分组常量在同文件内维护）。
- 如果字段需要查询排序，再在 `lib/db.ts` 中增加冗余列和索引，并在对应 Repository 里写查询；否则只存进 JSON `data` 即可。
- SQL 只写在 `lib/repositories/*`，业务逻辑只写在 `lib/services/*`，API route 不写 SQL。
- 修改估价、评分、红旗逻辑时优先改 `lib/valuation.ts`，不要把计算结果写入 SQLite。
- 大批量数据导入可以先复用 `/api/backup` 的 JSON 格式；如果要支持 CSV，再新增专门的导入 API。

