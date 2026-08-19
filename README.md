# HomeCompass · 置业罗盘

HomeCompass（置业罗盘）是一个多人共用的爱尔兰购房决策辅助工具，基于 Next.js API 和 SQLite，用于看房、筛房、预算复盘和报价前证据核对。街道目录按「郡 → 镇 → 街道」组织、覆盖全爱尔兰；街道档案与 PPR 成交样本是全员共同维护的公共数据（每次修改记录修改人并写入历史；街道档案可按历史回滚）。PPR 成交按全国、带地址、类型化导入（首次需要跑一次全量导入，见 `docs/DEPLOYMENT.zh.md`），每条街道 / 镇 / 郡都有一份按近 3 年 PPR 算出的默认价带；起始街道档案是 Athlone 的 28 条手工样例。（最初的产品需求见 `Athlone_Home_Assistant_PRD_v4.md`，其中的 Athlone 区域枚举已被本模型取代。）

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

首次使用先在 `/register` 用邀请码注册。**第一个注册的账号是 owner**，会自动接管登录功能上线前的全部数据；之后的账号各自拥有独立的看房记录和预算设置，街道档案 / PPR / 行情数据全员共享：任何登录用户都能新建/编辑街道档案和补充成交样本（记录修改人、保留修改历史，街道详情页可查看差异并一键回滚），两人同时改同一条街时后保存的一方会被提示重新加载，**删除只有 owner 能做**。

首次部署 / 升级后跑一次 PPR 全国全量导入（把 `PPR-ALL.csv` 放在项目根目录，或用 `--download` 逐月下载）：

```bash
python3 scripts/import_ppr.py --full --json          # 本地有 PPR-ALL.csv
python3 scripts/import_ppr.py --full --download --json  # 没有 CSV：从 propertypriceregister.ie 逐月下载
```

之后应用内「行情 → 刷新 PPR 数据」按月增量更新。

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
3. 在看房页的记录列表点「新建看房」，粘贴 Daft 链接自动回填，或手动录入基本信息（需要时也可先在街道页选街道）。
4. 需要补充时展开「房屋条件 / 现场观察 / 交易状态」等折叠分组继续录入。
5. 实时查看结论、建议最高价、预算状态和红旗（手机上有吸底结论条，计算依据可展开）。
6. 在评估卡内逐项把红旗标记为“仍未核实 / 已核实 / 已接受风险 / 放弃”，保存记录。
7. 记录列表默认按等级/评分排序，红旗数显示为徽章，可切换「仅看有红旗」。

## 页面说明

顶级导航只有三个：首页、看房、设置；街道与行情是二级页。

- 首页：预算驾驶舱，显示贷款上限、现金上限、绝对上限、舒适买入价、看房记录数量、未解决红旗数量和「市场行情」概览卡（你在设置里选的 CSO 区域的最新中位价，未选则全爱尔兰；点击进入行情页）。
- 看房：列表 → 详情两级。列表按等级/评分排序、红旗数显示为徽章、可筛「仅看有红旗」；详情编辑器录入 Listing 并实时生成预算、估价、评分、红旗和结论，红旗在评估卡内就地处理。
- 街道（二级页，从看房编辑器「浏览街道档案」进入）：按郡 → 镇（镇下拉随郡联动）、街道等级、房型价带和预算筛选 Street Profile，卡片显示「子区, 镇, Co. 郡」；没有人工价带的街道显示「PPR 默认价带（近 3 年）」，样本不足时依次退到镇级 / 郡级并标明；「用于看房」把街道写回当前记录并返回编辑器；街道档案的新建（填郡/镇/街名，服务端生成 key，同镇同名会直接打开已有档案）/编辑/删除和 PPR 成交样本的补充/删除也在这里就地完成，详情头显示数据来源与最后修改人，底部「修改历史」可看每次改动的字段差异并回滚。
- 行情（二级页，从首页行情卡进入）：CSO 中位价曲线、PPR 年度趋势（全爱尔兰 / 郡 / 镇）和全国成交记录浏览（地址搜索）。

导航位置存在 URL 里（tab/view/id 等参数）：刷新不丢位置，浏览器前进后退可用。
- 设置：偏好滑块与硬规则（估价引擎参数收在「高级参数」折叠）、预算情景、通勤与地点（购房地区 郡/镇/CSO 区域、主要工作地点、自己的 POI）。

## 数据怎么存

所有数据默认保存在服务端 SQLite 文件：

```text
data/athlone-home-assistant.sqlite
```

可以通过 `SQLITE_DB_PATH` 覆盖数据库路径。

主要表：

- `users` / `user_meta`：登录账号，以及每用户的预算设置和估价参数。
- `meta`：全局键（seed 标记、CSO 缓存元数据等）。
- `listings`：看房记录（每用户私有，`user_id` 列区分）。
- `streets`：街道档案（全员共享）。主键 `select_key` = `<郡>--<镇>--<街道>` slug（如 `westmeath--athlone--the-glen`，见 `lib/streetKey.ts`；尚未被引用过的旧导入占位街道仍是 `westmeath-xxx` 旧 key，等全国 PPR 重导时统一），列含 county / town / area / source（seed·ppr·manual）/ updated_by / updated_at，`data` 存完整 JSON。
- `revisions`：共享数据修改历史（街道档案的新建/修改/删除/恢复、PPR 样本的新建/修改/删除，含改前改后 JSON 与修改人；街道可经 API 回滚，PPR 暂无恢复端点）。
- `ppr`：PPR 成交（全国、带地址的类型化表；导入器行按月替换，用户补充的样本记录 `createdBy`）。
- `ppr_stats`：镇/郡级 PPR 默认价带（近 3 年样本数 / 中位 / P25 / P75）；街道级存在 `streets.ppr_*` 列。
- `streets_fts` / `ppr_fts`：FTS5 全文索引（街道搜索、PPR 地址搜索）。
- `pois` / `street_distances`：每用户私有的兴趣点（owner 继承默认的 TUS/IDA/镇中心）与街道到兴趣点的距离缓存（Nominatim 定位全员复用，OSRM 车程按各自 POI 计算）。

页面通过 `/api/listings`、`/api/streets`、`/api/ppr`、`/api/settings` 和 `/api/params` 读写数据（全部需要登录）。如需备份，直接备份服务端的 SQLite 文件即可。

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
- [lib/streetKey.ts](/home/stanley/jobs/m_housing/lib/streetKey.ts)：街道 key / 郡列表 / 地名归一化（前后端共用）。
- [scripts/irish_towns.json](/home/stanley/jobs/m_housing/scripts/irish_towns.json)：郡 → 规范镇名 gazetteer（导入器分类镇、街道编辑器建议都用它；不在名单里的镇显示为「其他」，需要就把镇名加进这个文件再重导）。
- [lib/seed.ts](/home/stanley/jobs/m_housing/lib/seed.ts)：默认配置和样例数据。
- [lib/valuation.ts](/home/stanley/jobs/m_housing/lib/valuation.ts)：预算、估价、评分、红旗和结论。
- [lib/db.ts](/home/stanley/jobs/m_housing/lib/db.ts)：SQLite 连接、schema 与迁移。

## 专业提示

发现结构、潮湿、屋顶、电气、排水等疑虑时，应请 surveyor。产权、边界、规划许可、地役权、租赁权或合同问题，应请 solicitor。预算和贷款额度以 lender 的书面 AIP 与贷款条件为准。
