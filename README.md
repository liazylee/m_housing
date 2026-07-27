# Athlone Home Assistant

基于 `Athlone_Home_Assistant_PRD_v4.md` 实现的买房辅助工具。它使用 Next.js API 和 SQLite 存储数据，用于 Athlone 看房、筛房、预算复盘和报价前证据核对。

这个工具不做实时抓取，也不替代 surveyor、valuer、solicitor 或 lender。它的价值是让每套房都按同一套规则留下结构化证据：预算是否承受得住、街道价带是否合理、可比成交是否足够、红旗是否被认真处理。

## 快速开始

```bash
npm install
cp .env.example .env.local   # 填入 AUTH_SECRET（openssl rand -base64 32）和 AUTH_INVITE_CODE
npm run dev
```

打开：

```text
http://localhost:3000
```

首次使用先在 `/register` 用邀请码注册。**第一个注册的账号是 owner**，会自动接管登录功能上线前的全部数据；之后的账号各自拥有独立的看房记录和预算设置，街道档案 / PPR / 行情数据全员共享。

生产构建：

```bash
npm run build
npm run start
```

质量检查：

```bash
npm run lint
npm run typecheck
```

## 使用流程

1. 首页选择预算情景：保守、基准或拉伸。
2. 在设置页调整 AIP、存款、现金缓冲、偏好滑块和硬规则。
3. 在街道页筛选目标街道，选择某条街进入看房记录。
4. 在看房页录入地址、价格、BER、花园、翻修、停车、规划风险、维修预算等信息。
5. 右侧实时查看模型合理价、试探价、建议最高价、剩余现金、评分、红旗和下一步。
6. 在红旗页逐项标记“仍未核实 / 已核实 / 已接受风险 / 放弃”。
7. 在榜单页查看 A/B 级或标星房源。
8. 定期在备份页导出完整 JSON。

## 页面说明

- 首页：预算驾驶舱，显示贷款上限、现金上限、绝对上限、舒适买入价、看房记录数量、未解决红旗数量和最近备份时间。
- 街道：按区域、街道等级、房型价带和预算筛选 Street Profile。
- 看房：现场录入 Listing，并实时生成预算、估价、评分、红旗和结论。
- 红旗：集中处理所有 Listing 的风险项。
- 榜单：显示 A/B 级或标星房源，辅助 shortlist。
- 设置：修改预算情景、偏好滑块、硬规则和估价参数。
- 数据：导出/导入完整 JSON，并维护街道档案和 PPR 样本。

## 数据怎么存

所有数据默认保存在服务端 SQLite 文件：

```text
data/athlone-home-assistant.sqlite
```

可以通过 `SQLITE_DB_PATH` 覆盖数据库路径。

主要表：

- `users` / `user_meta`：登录账号，以及每用户的预算设置、估价参数和最近备份时间。
- `meta`：全局键（seed 标记、CSO 缓存元数据等）。
- `listings`：看房记录（每用户私有，`user_id` 列区分）。
- `streets`：街道档案（全员共享）。
- `ppr`：PPR 可比成交样本（全员共享）。
- `pois` / `street_distances`：共享兴趣点（默认 TUS/IDA/镇中心）与街道到兴趣点的距离缓存（Nominatim 定位 + OSRM 车程；同街区算一次全员复用）。

页面通过 `/api/listings`、`/api/streets`、`/api/ppr`、`/api/settings`、`/api/params` 和 `/api/backup` 读写数据（全部需要登录）。请使用数据页定期导出 JSON 备份；备份包含你自己的私有数据和共享的街道/PPR。

## 核心逻辑

预算逻辑：

- 按 AIP、LTV、存款、印花税、交易成本、家具预算和现金缓冲计算贷款上限、现金上限和绝对上限。
- 当前房价会即时计算买入后的剩余现金。
- 超预算、现金为负或现金缓冲不足会触发红旗。

估价逻辑：

- 第一部分用街道 3 房 / 4 房价带生成街道参考价。
- 第二部分用同街、同房型 PPR 生成参考价；1 年内成交权重 1.0，1-2 年权重 0.5，超过 2 年权重 0.1。
- 第三部分按面积、BER、翻修、花园、停车、规划风险和维修预算计算房屋自身加减价。
- 输出街道参考价、PPR 参考价、房屋加减价、模型合理价、试探价和建议最高价。

评分逻辑：

- 用户设置 0-5 偏好滑块。
- 系统自动归一成 100 分权重。
- Unknown 不会报错，按中性值评分，并通过 Info 红旗提示补证据。

红旗逻辑：

- 红旗独立于评分。
- Critical 或 High 风险不会被高总分抵消。
- 每条红旗都有等级、说明和下一步行动。

更详细的架构、计算公式、数据模型和扩展方式见：

[docs/ARCHITECTURE.md](/home/stanley/jobs/m_housing/docs/ARCHITECTURE.md)

## 重要文件

- [app/page.tsx](/home/stanley/jobs/m_housing/app/page.tsx)：主界面。
- [lib/types.ts](/home/stanley/jobs/m_housing/lib/types.ts)：数据模型。
- [lib/seed.ts](/home/stanley/jobs/m_housing/lib/seed.ts)：默认配置和样例数据。
- [lib/valuation.ts](/home/stanley/jobs/m_housing/lib/valuation.ts)：预算、估价、评分、红旗和结论。
- [lib/db.ts](/home/stanley/jobs/m_housing/lib/db.ts)：SQLite 连接、schema 与迁移。
- [lib/backup.ts](/home/stanley/jobs/m_housing/lib/backup.ts)：客户端 JSON 备份 helper。

## 专业提示

发现结构、潮湿、屋顶、电气、排水等疑虑时，应请 surveyor。产权、边界、规划许可、地役权、租赁权或合同问题，应请 solicitor。预算和贷款额度以 lender 的书面 AIP 与贷款条件为准。
