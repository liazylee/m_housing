# HomeCompass（置业罗盘）架构与数据说明

本文档说明当前项目如何组织、数据如何存储、API 如何读写，以及后续维护时应该从哪里入手。

## 1. 项目定位

这是一个基于 Next.js 的买房决策辅助工具。它不抓取实时房源，不替代 surveyor、valuer、solicitor 或 lender。（看房录入提供 `/api/scrape` 的 Daft.ie 单房源手动解析辅助，按需解析用户给出的单个房源页，不做批量或定时抓取。）系统的核心目标是：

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

默认 SQLite 文件（历史文件名，保持不变以兼容既有部署）：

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
    listings/
      [id]/
    auth/[...nextauth]/
    listings/
      [id]/
    lookup/
      counties/
      towns/
      street-grades/
      street-match/
      streets/
    market/
    params/
    pois/
      [id]/
    ppr/
      [id]/
      refresh/
      stats/
    register/
    scrape/
    settings/
    streets/
      [selectKey]/
        distances/
        revisions/
          [id]/restore/
  login/
  register/
  layout.tsx
  page.tsx
  providers.tsx
  globals.css

auth.ts / auth.config.ts / proxy.ts   # Auth.js 配置与路由守卫（见 §5）

components/
  i18n.tsx            # I18nContext + useT（React 侧；lib/i18n.ts 保持纯数据）
  ui/                 # fields / metrics / FlagPill / Segmented / ScenarioSwitch
  charts/             # TrendChart / StackedBarChart（内联 SVG）
  shared/             # PprList（PPR 对照统一渲染）/ StreetDistances / pprBand.ts（街道→镇→郡价带回退）
  tabs/
    DashboardTab.tsx
    ViewingTab.tsx    # 列表 → 详情两级壳（列表 = Watchlist，详情 = ListingEditor）
    StreetsTab.tsx
    MarketTab.tsx
    SettingsTab.tsx   # 子视图壳：偏好与规则 / 预算情景 / 通勤与地点
    viewing/          # ListingEditor / ScrapePanel / Checklist / EvaluationCard / Watchlist
    settings/         # RulesPanel / ScenariosPanel / PlacesPanel

lib/
  db.ts
  api.ts              # apiJson（含 ApiError：状态码 + 409 的 existingKey）与设置保存 helper
  streetKey.ts        # 街道 key / 26 郡列表 / 地名归一化（无 server-only，前后端共用）
  gazetteer.ts        # 读取 scripts/irish_towns.json（郡 → 规范镇名）
  rppi.ts             # 郡 → CSO HPM09 RPPI 区域映射
  format.ts           # money / percent / pretty
  options.ts          # 表单选项字典（含 grade；郡列表在 streetKey.ts）
  palette.ts          # 颜色单一来源（tailwind 与图表共用）
  sw-cleanup.ts
  i18n.ts
  seed.ts
  types.ts
  valuation.ts
  repositories/
    search.ts
    fts.ts
    bootstrap.ts
    pagination.ts
    SettingsRepository.ts
    StreetRepository.ts
    RevisionRepository.ts
    ListingRepository.ts
    PprRepository.ts
    LookupRepository.ts
    MarketRepository.ts
    DistanceRepository.ts
    PoiRepository.ts
    UserRepository.ts
  services/
    SettingsService.ts
    StreetService.ts
    ListingService.ts
    PprService.ts
    PprRefreshService.ts
    MarketService.ts
    LookupService.ts
    DistanceService.ts
    GeoService.ts
    PoiService.ts
    RegisterService.ts

docs/
  ARCHITECTURE.md
  CALCULATION_LOGIC.zh.md
  DEPLOYMENT.zh.md
```

关键文件职责：

- `app/page.tsx`：主工作台的编排层（约 400 行）。持有全部根状态（当前 tab 与子视图、语言、看房草稿、街道筛选条件）、7 个 TanStack Query 缓存和全部写入函数；各 tab 的渲染在 `components/tabs/*`。导航为 3 个顶级 tab：首页 / 看房（列表 → 详情两级：默认是记录列表，点开进详情编辑器；红旗以列表徽章 + 评估卡内联下拉处理，列表可筛「仅看有红旗」）/ 设置（子视图：偏好与规则 · 预算情景 · 通勤与地点），另有 2 个不进底部导航、URL 可达的二级页：行情（从首页「市场行情」概览卡进入，返回回首页）和街道（从看房编辑器「浏览街道档案」进入，「用于看房」把街道写回当前草稿并返回编辑器；街道档案的新建/编辑/删除与 PPR 样本的补充/删除也在这里就地完成）。导航状态整体存 URL query（`tab` / `view` / `id` / `filter` / `sview`，经 `useSearchParams` + `router.push` 读写）：刷新不丢位置、浏览器前进后退可用；看房编辑器刷新后按 `id` 从已保存记录恢复（未保存的草稿修改不跨刷新）。跨 tab 跳转（新建看房、街道「用于看房」）统一经根组件的 `openListingRecord()` 落到看房详情编辑器；首页两张状态卡跳到记录列表（红旗卡带「仅看有红旗」筛选）。看房编辑器只默认展开基本信息，其余分组折叠并显示已填计数；抓取面板置顶；移动端有吸底结论条。行情 tab 展示 CSO 中位价曲线（区域可选全部 140 个 Eircode 区域或全爱尔兰汇总，叠加当前预算情景的绝对上限/舒适买入价参考线）、PPR 年度趋势图（范围 = 全爱尔兰 / 任一郡 / 郡内任一镇；中位价 + P25–P75 区间、成交量新旧拆分）和 PPR 分页浏览（全国、地址 FTS 搜索）；页内有"刷新 CSO 数据"和"刷新 PPR 数据"两个手动刷新按钮。图表为内联 SVG，无图表依赖。数据通过 TanStack Query 按模块懒加载（settings / params / streets / ppr / listings 各自一个缓存），写入后只失效受影响的 queryKey（如保存看房记录只失效 `listings`），全量 `invalidateQueries()` 仅用于加载失败后的重试按钮。看房草稿在根组件维护"已保存基线"做脏检查：新建/打开其他记录/街道页「用于看房」在会丢失未保存修改时先弹确认。
- `app/providers.tsx`：客户端 `QueryClientProvider`，在 `layout.tsx` 中包裹整个应用。
- `app/api/**/route.ts`：服务端 API。只负责 HTTP、解析参数、调用 Service，不含 SQL。
- `lib/db.ts`：SQLite 连接、表结构、索引，以及 `meta` 键值读写（`getMeta`/`setMeta`）。
- `lib/repositories/*`：数据持久化层，只写 SQL 与行 <-> 对象映射，不含业务逻辑。`bootstrap.ts` 负责首次 seed、街道目录同步（只插入缺失、不覆盖）和一次性价带统计填充；`search.ts` 是街道/看房记录的内存模糊打分（归一化函数来自 `lib/streetKey.ts`），`fts.ts` 生成 FTS5 MATCH 表达式（前缀 token + county/town 列过滤），街道搜索 = FTS 取候选（bm25 前 500）再内存打分，PPR 搜索纯 FTS；`RevisionRepository.ts` 写读共享数据修改历史。
- `lib/streetKey.ts`：街道身份规则（`buildStreetKey`、`slugifyStreetPart`、`canonicalCounty`、`IRISH_COUNTIES`、`streetLocationLabel`），无 `server-only`，UI 也用它拼「镇, Co. 郡」标签；Python 导入器逐字移植了同一套归一化/slug 规则（`build_street_key`，脚本 `--selftest` 校验），按 精确 key → 手工街别名（郡/镇限定）→（郡, 街道 slug）命中已有档案，新占位街道同样是 `郡--镇--街道` key。
- `lib/services/*`：业务逻辑层。API 只调用 Service；Service 调用 Repository。目前多为轻量封装（在读之前调用 `ensureSeeded()`），后续阶段会加入分页、排序、校验、聚合等逻辑。
- `lib/types.ts`：业务数据模型，是整个项目的数据契约。
- `lib/seed.ts`：首次启动时写入 SQLite 的默认配置、街道样例、PPR 样例和空 Listing 模板。
- `lib/valuation.ts`：预算、估价、评分、红旗和结论引擎。这里是纯函数，不直接读写数据库。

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
   - `streets`
   - `ppr`
5. 页面通过 TanStack Query 分别调用 `/api/settings`、`/api/params`、`/api/listings` 懒加载各模块数据；街道与 PPR 不再整表下载，而是根据"看房记录 + 当前草稿"用到的街道键，按需调用 `/api/streets?keys=...` 和 `/api/ppr?streetKeys=...`。
6. 每条 listing 在页面中通过 `evaluateListing()` 实时生成展示结果；街道档案缺失的 listing 显示"街道档案缺失"，不再退回到任意街道估价。

### 登录与多用户

- 根目录 `proxy.ts`（Next 16 的 middleware 替代）守卫所有路由：未登录访问页面重定向 `/login`，访问 `/api/*` 返回 JSON 401。公开例外：`/login`、`/register`、`/api/auth/*`、`/api/register` 和 PWA 壳资源（manifest/sw/icon）。
- 认证配置拆两层：`auth.config.ts`（无 DB，供 proxy 打包）+ `auth.ts`（Credentials `authorize` 查库比对 bcrypt 哈希）。JWT session，`user.id`/`role` 写进 token。**`proxy.ts` 不得 import `lib/db.ts`**（native 模块不能进 proxy bundle）。
- 注册走 `POST /api/register`（非 Auth.js）：校验 `AUTH_INVITE_CODE`（timingSafeEqual）、邮箱唯一、密码 ≥8 位。第一个注册账号 `role='owner'`，其余 `member`。
- 数据归属：`listings`、`buyerSetting`、`generalParams`、`pois` 每用户私有（`listings.user_id` / `pois.user_id` 列 + `user_meta` 表；Athlone 三个 seed POI 归 owner）；`streets`、`ppr`、`ppr_stats`、`cso_series` 全员共享，`street_distances` 按 (street_key, poi_id) 缓存、各用户只看到自己 POI 的行。
- 共享数据协作规则（覆盖 streets 与 ppr）：任何登录用户可新建/编辑街道档案、补充 PPR 样本；写入经 Service 打上 `source`（seed / ppr / manual）、`createdBy/At`、`updatedBy/At`，并把改前/改后 JSON 记入 `revisions` 表（街道详情页「修改历史」列出最近 20 条：动作、修改人、时间、字段级差异，可一键「回滚到改前」/「恢复该街道」；PPR 只记 create/update/delete，暂无恢复端点）；街道保存带乐观并发：客户端回传自己看到的 `updatedAt`，与库中不一致（含从未编辑过 → 已被人编辑）返回 409 `stale` + 当前档案，UI 提示"刚被 X 修改，已重新加载"并放弃本次编辑；定位写入坐标也会更新 `updatedAt`，避免旧表单把新坐标抹掉；**删除街道 / PPR 样本仅 owner**（路由按 session role 判 403，UI 对非 owner 隐藏删除按钮）；seed 目录同步只插入缺失行、被用户删过的（有 delete 修订）不复活，导入器不覆盖有 `updated_by` 的行。
- 存量迁移：`lib/db.ts` 启动时做幂等列迁移（`listings.user_id`，`''` 表示未认领），`claimLegacyData()` 在启动和 owner 注册时把未认领 listings 和 meta 里的旧设置移交 owner。
- 私有路由（listings/settings/params）在 handler 里经 `lib/auth-helpers.ts` 的 `currentUserId()` 二次校验（含用户已删除检查）；共享路由的读只依赖 proxy 守卫，streets/ppr 的写/删经 `currentUser()` 取 id 与 role（打溯源、判 owner）；pois 与 distances 路由经 `currentUserId()` 按用户读写。

## 6. SQLite 数据结构

SQLite 表在 `lib/db.ts` 中创建。

```sql
create table meta (
  key text primary key,
  value text not null
);

-- 街道目录（全国）。select_key = "<county>--<town>--<street>" 三段 slug
-- （lib/streetKey.ts buildStreetKey，如 westmeath--athlone--the-glen；镇未知记
-- unknown；未被引用的旧导入占位行暂仍是 "<county>-<street>" 旧 key）。
-- county/town/area/source/updated_* 是从 JSON 提升出来的筛选列。
create table streets (
  select_key text primary key,
  county text not null default '',
  town text not null default '',
  area text not null default '',
  street_grade text not null,
  source text not null default 'manual',   -- seed | ppr | manual
  updated_by text,
  updated_at text,
  ppr_count_3y integer,      -- 该街近 36 个月 PPR 默认价带（导入器 / 手工样本写入时重算）
  ppr_median_3y real,
  ppr_p25_3y real,
  ppr_p75_3y real,
  ppr_latest_date text,
  data text not null
);

-- 共享数据修改历史（street / ppr）：整行改前改后 JSON；街道可回滚。
create table revisions (
  id integer primary key autoincrement,
  entity text not null,        -- 'street' | 'ppr'（'poi' 预留，暂未写入）
  entity_key text not null,
  action text not null,        -- create | update | delete | restore
  changed_by text not null,
  changed_at text not null,
  before text,
  after text
);

-- PPR 成交，全国、带地址、类型化列（无 JSON）。导入器行 source='ppr'
-- 按月整体替换；用户补充的样本 'manual' 与起始样例 'seed' 永不被导入器动。
create table ppr (
  id text primary key,            -- "ppr-" + sha1(date|address|county|price)[:16]
  street_key text not null,       -- 所属街道（可能是尚未有档案的 key）
  county text not null default '',
  town text not null default '',
  area text not null default '',
  street_name text not null default '',
  address text not null default '',
  eircode text not null default '',
  date text not null,
  price real not null default 0,
  not_full_market integer not null default 0,
  vat_exclusive integer not null default 0,
  is_new integer not null default 0,
  size_desc text not null default '',
  bedrooms text not null default 'unknown',   -- 用户样本可填 3/4
  notes text not null default '',
  source text not null default 'ppr',         -- ppr | manual | seed
  created_by text,
  created_at text
);
-- 索引：(street_key, date)、(date)、(county, date)、(county, town, date)

-- 镇/郡级 PPR 默认价带（街道级存在 streets.ppr_* 列）：近 36 个月样本数、
-- 中位、P25、P75、最新成交日。导入器每次导入后整表重建。
create table ppr_stats (
  scope_type text not null,   -- 'town' | 'county'
  county text not null,
  town text not null default '',
  count_3y integer not null,
  median_3y real,
  p25_3y real,
  p75_3y real,
  latest_date text,
  computed_at text not null,
  primary key (scope_type, county, town)
);

-- 导入器的镇词表：(郡, 镇) 归一化对，全国 --full 时写入，--download 时读取，
-- 保证两种模式对同一地址解析出同一 key。由 scripts/import_ppr.py 建表。
create table ppr_town_vocab (county text not null, town text not null, primary key (county, town));

-- 全文索引（FTS5）：streets_fts（contentless，列 name/town/area/county，由触发器
-- 与首次填充维护）与 ppr_fts（external content 指向 ppr，列 address/street_name/
-- town/county，触发器维护、启动时校验 docsize 行数不一致就 rebuild）。

-- meta 里与 PPR 相关的键：pprCatalog（"nationwide-v1" = 已全国导入）、pprStatsVersion
-- （每次统计重算的时间戳，应用用来失效统计缓存）、pprImportInProgress（全量导入
-- 进行中的标记，正常结束会清除）、pprRefreshMeta、pprBandStatsVersion。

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

-- meta 的每用户版本：buyerSetting / generalParams。
-- 全局键（seeded、streetCatalogVersion、csoMeta、poiSeedVersion、
-- pprRefreshMeta…）仍在 meta。
create table user_meta (
  user_id text not null,
  key text not null,
  value text not null,
  primary key (user_id, key)
);

-- 每用户的兴趣点（校区/雇主/学校…）。user_id 列由启动迁移追加（'' = 未认领，
-- claimLegacyData 移交 owner）；seed 三个 Athlone POI（tus/ida/town_centre）归 owner。
-- BuyerSetting.mainWorkplace 存"主要工作地点"的 POI id（一键设通勤分钟用）。
create table pois (
  id text primary key,
  data text not null
  -- 另有幂等迁移追加的 user_id text not null default ''
);

-- 街道→POI 距离缓存（Nominatim 定位 + OSRM 车程 + 本地步行估算）。
-- 派生数据，可随时重算。街道坐标存在 StreetProfile JSON
-- 的可选 lat/lng 字段上（geocodeSource: nominatim|ppr|approximate|manual，
-- ppr=经该街道 PPR 成交地址定位，approximate=兜底该街道所在镇的中心近似；镇为空则无兜底）。
create table street_distances (
  street_key text not null,
  poi_id text not null,
  computed_at text not null,
  data text not null,
  primary key (street_key, poi_id)
);

-- 旧版全国 PPR 轻量表（无地址）。仅在全国带地址导入尚未跑过时（meta.pprCatalog
-- 未置 "nationwide-v1"）建表并供 national/county 行情统计读取；全国导入完成后由
-- 导入器删除，标记置上后 db.ts 不再重建。
create table ppr_national (
  id text primary key,
  county text not null,
  date text not null,
  price real not null,
  not_full_market integer not null,
  vat_exclusive integer not null,
  is_new integer not null
);

-- CSO 序列缓存：HPM08 全部 140 个 Eircode 区域的 5 条中位价序列
-- （median_all/median_ftb/median_mover/median_new/median_existing，
-- mover = 换购自住 buyer type 03）+ HPM09 全部 RPPI
-- 区域（series='rppi'）。每次 CSO 刷新整表替换；区域标签存 meta.csoMeta。
create table cso_series (
  series text not null,
  area text not null,
  month text not null,
  value real,
  primary key (series, area, month)
);
```

`data` 字段保存完整 JSON 对象；常用筛选字段单独冗余为列，便于排序和索引。这样既保留结构化查询能力，也减少业务字段变化时的迁移成本。

**streets v2 迁移（2026-08，`lib/db.ts migrateStreetsV2`）**：启动时在一个 `BEGIN IMMEDIATE` 事务里幂等执行——补 county/town/area/source/updated_* 列；若还存在旧 `region` 枚举列（Coosan / East Bank / West Bank / Monksland / Other），按 JSON 回填（region 为 Athlone 区域值的行 → county 按东西岸映射 Westmeath/Roscommon、town=Athlone、area=旧 region；seed 街即使被改成 Other 也取 seed 定义的 county/town；导入街 → JSON 里的 county，town 空；source：`PPR-ALL.csv` → ppr、`new-street-*` → manual、其余 seed）并删掉 region 列；然后改 key（`meta.streetSchemaVersion` 标记）：seed 街道按 `lib/seed.ts legacySeedStreetKeys` 映射，被看房记录/距离缓存引用且有 county 的旧 key 行（导入或手工）用 `buildStreetKey(county, town, name)`（town 为空时从该街 PPR 成交地址的最常见尾段推断，如 Hillcourt → Athlone）；`listings.street_key`/`ppr.street_key`/`street_distances.street_key` 及各自 JSON 内的 streetKey 同事务改；已被删除的 seed 街若仍有子记录引用旧 key，子记录也一并改到新 key（随后目录同步会把该 seed 街按新 key 补回）。新 key 已存在（碰撞）则跳过。未被引用的旧导入占位街道保留旧 key（`westmeath-xxx`），等全国 PPR 重导时替换。多进程同时启动（`next build` 收集页面数据、多 worker）时只有第一个进程真正迁移。**没有降级路径**：region 列被原地删除，旧版本代码对迁移后的库启动会失败，回退部署前需还原备份。

**ppr v2 迁移（2026-08，`lib/db.ts migratePprV2`）**：同样在一个 immediate 事务里、以旧表存在 `data` 列为触发条件：把旧 JSON 表改名 `ppr_v1`，建类型化 `ppr`，逐行解析 JSON 回填（county 优先 JSON，其次街道行；town 取街道行；`source` `PPR-ALL.csv`→ppr、`ppr-N` 样例→seed、其余 manual；`isNew` 按 description 含 New/Nua），删旧表后建索引。随后 `ensureFullTextIndexes` 建 FTS 表与触发器并首次填充。启动后首个请求（`bootstrap.ensureSeeded`）按 `meta.pprBandStatsVersion` 一次性跑 `recomputeAllBandStats()` 填 streets.ppr_* 与 ppr_stats（导入器已写过 `pprStatsVersion` 则跳过）。

## 7. API

除 `/api/auth/*` 与 `/api/register` 外，所有接口都要求登录（`proxy.ts` 对未登录请求直接返回 401）。listings/settings/params 按当前登录用户读写；streets/ppr/market/lookup/scrape 为全员共享。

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
- `GET /api/streets`：读取街道档案。无任何参数等同于列表第一页（全国目录不再整表输出）；`q=` 走模糊搜索（可加 `county=`/`town=` 限定范围；街名命中优先、同分短名优先）；重复的 `keys=` 参数（`?keys=a&keys=b`）按 selectKey 批量返回；带 `county`/`town`/`grade`/`beds`/`maxBudget`/`page`/`pageSize`/`sort`/`order`/`search` 时返回分页信封（默认按 county, town, name 排序；`sort` 可取 county/town/grade/name/street）。每条街道随行带 `updatedByName`（读时 join users，不落库）。
- `POST /api/streets`：新建街道。请求体不带 key（或 key 为空），服务端按 county/town/name 归一化后生成 selectKey；county 缺失/未知 → 400，同 key 已存在 → 409 `{error, existingKey}`（UI 直接打开已有档案）。写入 `source=manual` + createdBy/updatedBy，记 revision。
- `PUT /api/streets`：更新已存在的街道（404 未知 key；请求体的 `updatedAt` 与库中不一致 → 409 `{error:"stale", current}`）；key 不可改，location 字段可改；服务端覆盖 updatedBy/updatedAt，保留 source/createdBy；坐标变化时清该街道距离缓存并标 `geocodeSource=manual`；记 revision（before/after）。
- `GET /api/streets/[selectKey]`：单条街道。
- `DELETE /api/streets/[selectKey]`：删除街道档案（**仅 owner**，否则 403）；级联清距离缓存，记 revision。
- `GET /api/streets/[selectKey]/revisions?limit=`：该街道修改历史（新→旧，含修改人姓名）。
- `POST /api/streets/[selectKey]/revisions/[id]/restore`：回滚到该修订「改前」的状态（对 delete 修订即恢复删除；修订必须属于 URL 里的街道，否则 404），不做 stale 检查，记一条 restore 修订。
- `GET /api/ppr`：读取 PPR 样本。无任何选择参数时返回最新 20 条的分页信封（全国表不再整表输出）；`q=` 走 FTS5 全文搜索（地址/街名/镇/郡，前缀匹配，按日期新→旧）；`streetKey=` 返回某街道近样本；重复的 `streetKeys=` 参数按街道键批量返回全部样本；带 `page`/`pageSize`/`street`/`county`/`town`/`dateFrom`/`dateTo`/`priceMin`/`priceMax`/`sort`/`order`/`search`（FTS）时返回分页信封。
- `POST /api/ppr` / `PUT /api/ppr`：新增或更新用户样本（服务端打 `source=manual` + `createdBy/createdAt`，county/town 继承所属街道，记 revision，并重算该街道的 PPR 默认价带）；日期须为 1990 年至今、价格 > 0（400），登记册导入行不可改（409）。
- `DELETE /api/ppr/[id]`：删除用户/样例样本（**仅 owner**，否则 403；导入的登记册行 409 不可删——下次刷新会重新导入；记 revision，重算街道价带）。
- `GET /api/ppr/stats?scope=`：PPR 年度 + 月度统计（`years` 与 `months`，同一次扫描聚合），每条含成交量、新房/二手拆分和中位价、P25、P75；`months` 在首末成交月之间补齐空缺月（count 0、价格 null），保证图表 x 轴连续。scope 取 `national` / `county:<郡名>` / `town:<郡名>/<镇名>` / `street:<key>` / `eircode:<RoutingKey>`（Eircode 前三位，如 N37；行情页「按 Eircode 区域」模式与 CSO 面板共用同一个区域选择。登记册 2021-04 起才记录 Eircode 且至今约 1/4 成交缺失，该 scope 服务端钳制 `date >= 2021-04-01`，成交量必然偏低、中位价仍可参考）（默认 national），全部读全国 `ppr` 表；在全国带地址导入还没跑过时（`meta.pprCatalog` 未置），`national` 与 `county:` 退回读旧的 `ppr_national`。价格统计剔除 `notFullMarketPrice`，`vat_exclusive` 的价格按 13.5% VAT 还原；新房/二手拆分按 `is_new`（导入时按 description 含英文 "New" 或爱尔兰语 "Nua"）。结果按 scope memo，条目带 `meta.pprStatsVersion`/`pprCatalog` 戳（导入器跑完即失效），PPR 刷新或手工样本写入后清空。
- `POST /api/ppr/refresh`：应用内 PPR 刷新。服务端经 `PprRefreshService` 调用 `python3 scripts/import_ppr.py --download --json`，从 propertypriceregister.ie 下载最近 3 个月的全国月度 CSV，按月整体替换 `ppr` 里的导入行（处理 44 天申报回补与 PSRA 价格修订，全部郡、带地址、街道匹配），为新街道建占位档案并重算价带统计。需要本机有 `python3`。
- `GET /api/lookup/counties`：`ppr` 中去重后的郡列表（全国导入前读 `ppr_national`；行情页范围下拉用）。
- `GET /api/lookup/towns?county=&from=ppr|gazetteer`：`from=ppr` = 该郡在 `ppr` 表里出现过的镇（行情页镇下拉）；`from=gazetteer` = 规范镇名单（街道编辑器建议）；不带 `from` 则读街道目录（街道页镇下拉，另有 `town=Other` 筛未识别镇的街道）。
- `GET /api/market?area=`：按 Eircode 区域读取缓存的 CSO 行情快照（默认 `-` 全爱尔兰汇总；首页/行情页传用户设置里的 `csoArea`），返回该区域的中位价五条序列（全部/首购/换购 mover/新房/二手；换购序列在旧缓存里为空，下次刷新回填）、区域列表和 `rppiHouses`（HPM09 各区域"houses"指数，按 `lib/rppi.ts` 的区域码：01 全国 / 06 Dublin / 21 Border / 14 Midland / 15 West / 22 Mid-East / 23 Mid-West / 24 South-East / 19 South-West）；估价按每条街道的 county 选对应区域折算 PPR（`rppiRegionForCounty`，未知郡用全国）。未缓存时 `updatedAt` 为 `null`。
- `POST /api/market?area=`：从 CSO PxStat 拉取 HPM09（全部 20 个 RPPI 区域）与 HPM08（全部 140 个 Eircode 区域 × 5 条中位价序列），整体替换 `cso_series` 表（约 13.6 万行）。仅由用户在行情页手动触发；缓存后离线可切换任意区域。**24h TTL 节流 + 进程内并发锁**：TTL 内返回 `refreshStatus:"fresh"` 不外呼（例外：缓存里还没有 `median_mover` 序列时视为过期，下一次点击刷新即回填换购序列）；已有刷新在跑时返回 202 `"inProgress"`；`?force=true` 只绕过 TTL、不绕过锁。PPR 刷新（`POST /api/ppr/refresh?force=`）同样语义，成功后写 `meta.pprRefreshMeta`（`/api/ppr/stats` 以 `refreshedAt` 透出）；PPR 年度统计按 scope memo 化（national 约 80 万行全表扫描 ≈2s），PPR 刷新成功或手工样本写入后清空。多用户下 N 人点刷新在一个 TTL 窗口内最多产生 1 次外部请求。
- `GET /api/pois`：当前用户的兴趣点列表。
- `POST /api/pois`：新增兴趣点（归当前用户）。带 `lat/lng` 直接保存（manual）；只带地址则服务端经 Nominatim 定位（422 = 定位失败，前端转手动坐标输入）。
- `PUT /api/pois/[id]` / `DELETE /api/pois/[id]`：更新/删除自己的兴趣点（别人的 → 404）；坐标变更或删除会级联清除该 POI 的距离缓存。
- `GET /api/streets/[selectKey]/distances`：纯缓存读（永不外呼），返回该街道到当前用户每个 POI 的 `{straightM, driveM/driveMin(OSRM), walkM/walkMin(直线×1.3 @5km/h 估算), error?}`。
- `POST /api/streets/[selectKey]/distances?force&regeocode`：计算并缓存。街道无坐标时先 Nominatim 定位，回退链逐级放宽（最多 3 个街名变体 + 2 条 PPR 地址 + 1 个锚点）：`街名, 镇, Co. 郡, Ireland`→清洗掉 CJK 注记的街名→带子区（`街名, 子区, 镇, Co. 郡`；无子区则用只带郡的形式）→该街道最近 PPR 成交地址（最多 2 条去重，跳过只写到镇的地址，geocodeSource 记 `ppr`）→兜底本街道所在镇的中心 `镇, Co. 郡, Ireland`（记 `approximate`，UI 显示近似提示并保留重新定位按钮）。**镇为空的街道没有兜底锚点**，全部 miss 就诚实返回 422（宁缺毋错）。每个查询取前 3 个候选中首个落在爱尔兰范围内的结果；持久化 `geocodeFailedAt`。OSRM 失败仍落直线+步行估算行（部分成功 200）。外部调用只在此处发生，查询间隔 1.1s 遵守 Nominatim 1 req/s 政策（单次请求最多 6 个查询），结果永久缓存。
- `GET /api/lookup/streets?q=&county=&town=`：街道自动补全，返回 `{selectKey,name,county,town,area}`。
- `GET /api/lookup/street-match?address=`：先从地址文本解析郡（`Co. Westmeath` / 郡名）与目录里的镇（无郡时用只出现在一个郡的镇反推郡；Athlone 这类跨郡镇每郡各一候选），再只在该郡/镇范围内找出现于地址中的最长街名，返回 `{selectKey|null, county, town}`（抓取后自动挂街道用）。
- `GET /api/lookup/towns?county=`：该郡在街道目录中出现过的镇列表（街道页镇下拉）。
- `GET /api/lookup/street-grades`：街道评级枚举 `["S","A","B","C","Watch"]`。
- `POST /api/scrape`：Daft.ie 单房源解析辅助。请求体传 `{url}`（仅接受 daft.ie 域名，服务端带浏览器 UA 抓取）或 `{html}`（用户从自己浏览器粘贴的页面源码，绕过 Daft 对服务端抓取的 Cloudflare 拦截）；解析页面内嵌的 `__NEXT_DATA__` JSON，返回 `address/listingPrice/bedrooms/bathrooms/propertyType/sqm/ber/description` 中能识别到的部分字段（面积按 ft² 自动换算 m²，BER/房型映射到表单选项值）。仅用于看房录入时手动预填单个房源，不是爬虫。
分页/排序/搜索约定：`pageSize` 默认 20、上限 100（streets 沿用旧默认 10、上限 50）；`q=` 搜索另接受 `limit=`（默认 10，自动补全场景用），适用于 `/api/streets?q=`、`/api/ppr?q=`、`/api/ppr?streetKey=`、`/api/lookup/streets?q=`；`order` 取 `asc`/`desc`，默认 `desc`。街道的 `q=`/`search=`：FTS5 取候选（bm25 前 500；带等级/预算过滤时不设上限）再按街名命中优先的内存打分排序、结果内分页；PPR 的 `q=`/`search=`：纯 FTS5，SQL 里分页。只含标点的查询直接返回空。UI 按需加载：街道/PPR 用 `keys=`/`streetKeys=` 批量取需要的行，数据页的总数用 `page=1&pageSize=1` 信封的 `total` 字段。

## 8. 数据管理

数据维护就近放在使用它的页面：

- 街道档案在街道页维护：列表头「新建街道」（郡必填、镇/子区可填，key 服务端生成），详情头「编辑街道」（可手动填坐标；删除按钮仅 owner 可见，服务端亦校验）；详情头显示来源与最后修改人；详情底部「修改历史」折叠区可看差异并回滚；
- PPR 样本在街道页详情的「PPR 对照」区块维护：「补充成交样本」（街道自动绑定、id 自动生成）与逐条删除；
- 兴趣点（POI）、主要工作地点、购房地区（郡 / 镇 / CSO 区域，决定街道页与行情页默认范围、首页行情卡）在 设置 → 通勤与地点 维护；
- 估价引擎参数（每平方米调整额 / 试探价折让 / 最高价弹性）收在 设置 → 偏好与规则 的「高级参数」折叠中；
- 看房记录在“看房”页新增、保存和删除。

## 9. 核心模型

类型定义集中在 `lib/types.ts`：

- `BuyerSetting`：当前预算情景、预算情景列表、偏好滑块、硬规则、主要工作地点 POI id（`mainWorkplace`）、购房地区（`homeCounty` / `homeTown` / `csoArea`，可空 = 全爱尔兰）。
- `GeneralParams`：估价引擎参数。
- `StreetProfile`：街道档案和价格护栏。位置 = `county`（必填，26 郡规范拼写，`lib/streetKey.ts IRISH_COUNTIES`）+ `town`（镇/邮区，可空）+ `area`（可选子区/estate；Athlone 老 region 值 Coosan / East Bank / Monksland 落在这里）；`selectKey` 由三者 slug 拼成，创建后不变。溯源字段 `source`（seed/ppr/manual）、`createdBy/At`、`updatedBy/At`（`updatedByName` 仅读时填充）。
- `SharedRevision`：一条共享数据修订（entity/entityKey/action/changedBy/before/after）。
- `PprComparable`：PPR 可比成交样本（对应 `ppr` 表一行；含 county/town/area/eircode/isNew/sizeDesc 等导入列）。
- `PprBandStats`：一份 PPR 默认价带（近 36 个月样本数、中位、P25、P75、最新成交日；口径见 CALCULATION_LOGIC §4.2b）。`StreetProfile.pprStats` 是 streets.ppr_* 列的读时视图，`StreetProfile.areaStats.town/county` 来自 `ppr_stats`，二者都不落 JSON。`ListingEvaluation.areaReference` 是估价卡在证据不足时展示的参考价带（街道→镇→郡里第一个样本 ≥3 的）。
- `Listing`：具体看房记录。
- `ListingEvaluation`：实时计算结果，不入库。

Unknown 是合法输入。未知面积、未知 BER、未知维修预算不会让计算崩溃。

## 10. 维护建议

- 新增业务字段时，先更新 `lib/types.ts`，再更新 `lib/seed.ts` 默认值和 `components/tabs/` 下对应表单（看房表单在 `components/tabs/viewing/ListingEditor.tsx`，现场检查清单在 `components/tabs/viewing/Checklist.tsx`，其分组常量在同文件内维护）。
- 如果字段需要查询排序，再在 `lib/db.ts` 中增加冗余列和索引，并在对应 Repository 里写查询；否则只存进 JSON `data` 即可。
- SQL 只写在 `lib/repositories/*`，业务逻辑只写在 `lib/services/*`，API route 不写 SQL。
- 修改估价、评分、红旗逻辑时优先改 `lib/valuation.ts`，不要把计算结果写入 SQLite。
- 大批量数据导入走 `scripts/import_ppr.py`（模式：`--full [--csv]` 全国全量、`--full --download` 逐月下载全量（历史月份下载失败即中止，除非 `--allow-missing-months`）、`--download --months N` 应用内增量刷新、`--county X` 只清理并重导所选郡（不置全国标记）、`--dry-run`、`--selftest`、`--full --rebuild-fts` 先删触发器批量写再重建 FTS；`--db` 默认取 `SQLITE_DB_PATH`）。导入器写 `streets` 时必须填 county/town/area/source 列（`insert_new_streets`），只对不存在的 key 插入，绝不覆盖用户改过（`updated_by` 非空）的行；地址→郡/镇/子区/街道的解析、街道 key 与统计口径必须与 `lib/streetKey.ts` / `PprRepository` 保持一致（脚本自带 `--selftest`）。**镇的判定只认 `scripts/irish_towns.json` 这份 gazetteer**（26 郡约 1,900 个镇/村/城区，来自 Wikipedia 各郡 towns & villages 分类 + 城市街区 + Dublin 邮区 1–24/6W）：地址里街道之后的部分从后往前找第一个命中 gazetteer 的名字（先本郡，再任意郡；"Tallaght Dublin 24" 之类按邮区归 Dublin 24），没有命中的 town 记空、界面显示「其他」，靠后续人工修正；不再用地址尾段或频次词表当镇。应用侧 `lib/gazetteer.ts` 读同一文件，街道编辑器的镇输入框给出该郡的建议名单（可自由输入）。
- 街道 key 一律用 `buildStreetKey(county, town, name)` 生成（TS）/ `build_street_key`（Python，`StreetCatalog.resolve` 负责命中已有 key）；不要手拼。
