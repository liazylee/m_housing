# Athlone 买房辅助工具 — 产品需求文档（PRD v4）

> **版本**：v4.0  
> **定位**：SQLite 存储、通过 Next.js API 读写数据的个人买房决策辅助工具。  
> **核心用户**：一名在 TUS Athlone 工作、首次置业、预算与偏好会变化的自住买家。  
> **本文用途**：产品需求、默认配置、数据字典与验收标准的单一事实来源。架构实现细节可单独放入 `docs/ARCHITECTURE.md`。

---

## 0. 本版目标与关键变化

上一版已经把“区域、估价护栏、红旗、评分、看房记录”放进同一个工具。本版解决三个实际问题：

1. **预算不是常量**：AIP、存款、现金缓冲、愿意拉伸的程度会变化，系统必须支持多种预算情景与一键切换。
2. **用户输入不能像报税**：现场看房时，绝大多数输入应该是下拉、单选、滑块、勾选，而不是手打自由文本。
3. **所有需要先设定的数据必须可见、可解释、有默认值**：用户知道系统为何得出某个结论，且能按自身情况改掉默认值。

### 产品原则

- **估价是护栏，不是假装精准的市场价。** 重点是发现“明显不划算”“超出承受范围”“需要证据才能出价”的房子。
- **红旗独立于评分。** 一套房总分不低，不代表 BER F、结构性维修或直接邻接工地就可以忽略。
- **偏好属于买家。** 权重用滑块表达，不要求用户输入 30、15、15 这种毫无生活气息的数字。
- **系统默认不替用户做阶层或人群判断。** 街道档案只记录可验证的房屋、交通、规划、配套和现场观察。
- **高分仅表示值得认真考虑，不表示适合长期居住。** 采光、邻里、噪音、气场和实际通勤仍需复看。

---

## 1. 产品定位

这是一个帮助用户在 Athlone 看房、筛房、复盘、报价前核对证据的个人工具。

它不是：

- 自动估价器；
- 房产中介替代品；
- surveyor、valuer 或 solicitor 的替代品；
- 实时挂牌抓取平台；
- 多人协作或投资组合管理系统。

它要帮助用户完成的核心动作是：

1. 看清自己的 **可承受范围** 与不同预算情景；
2. 按自定义偏好筛选街道与房源；
3. 现场快速结构化记录一套房；
4. 把 **价格护栏、可比成交、红旗、偏好评分** 放在同一页面；
5. 防止因心动、焦虑或“别人可能抢走”而让标准漂移。

---

## 2. 技术与架构约束

| 维度 | 选型 | 说明 |
|---|---|---|
| 框架 | Next.js（App Router）+ React + TypeScript | 移动端优先，适合 PWA |
| 形态 | Web App | 通过 Next.js 页面和 API 使用 |
| 数据 | SQLite + Next.js API routes | 数据保存在服务端 SQLite 文件 |
| 估价逻辑 | `lib/valuation.ts` 纯函数 | 不依赖网络，输入即时重算 |
| 初始数据 | 打包 seed 数据 | 首次运行后写入 SQLite，并可在应用内编辑 |
| 样式 | Tailwind CSS | 单手操作、大点击区域、少滚动 |
| 备份 | JSON 导出 / 导入 | SQLite 数据迁移与恢复的必要保险 |

### 数据存储提示

所有数据默认保存于服务端 SQLite 文件。迁移机器、删除数据库文件或更换 `SQLITE_DB_PATH` 会影响数据可见性，因此首页与设置页必须提供并提醒使用：

- **导出完整 JSON 备份**
- **导入 JSON 恢复或合并**
- 显示“最近备份时间”

---

## 3. 首次启动：必须提前设置的数据清单

首次启动不要让用户面对几十个字段。采用 **“必填 3 分钟设置 + 可稍后设置的高级配置”**。

### 3.1 必填设置（首次启动必须完成）

| 类别 | 字段 | 控件 | 默认值 | 说明 |
|---|---|---:|---:|---|
| 预算 | 已确认 AIP | 数字输入，€ | 270,000 | 以正式 AIP 或最保守预期为准 |
| 预算 | 可动用存款 | 数字输入，€ | 40,000 | 仅填愿意用于买房的资金，不含不想动用的储蓄 |
| 预算 | 买房方式 | 单选 | 首次买房 | 影响提示与税费说明，不替代银行规则 |
| 通勤 | 主要工作地点 | 单选 | TUS Athlone | 可选 TUS / IDA / Town Centre / Custom |
| 通勤 | 最长单程通勤 | 单选 | 15 分钟车程 | 可选 10 / 15 / 20 / 25 / 30 / 不限 |
| 房屋 | 最少卧室数 | 单选 | 3 房 | 可选 2 / 3 / 4 / 5+ |
| 房屋 | 最低可接受花园 | 单选 | Medium | 可选 Very Small / Small / Medium / Large / Very Large |
| 能源 | 最低可接受 BER | 单选 | D | 可选 A / B / C / D / E / F / G |

### 3.2 高级设置（首次有默认值，之后可编辑）

| 类别 | 字段 | 控件 | 默认值 | 为什么需要 |
|---|---|---:|---:|---|
| 预算 | 最大 LTV | 下拉 | 90% | 用于计算贷款支持的房价上限 |
| 预算 | 印花税率 | 数字输入 % | 1% | 计算现金占用；可随规则变化编辑 |
| 预算 | 律师与过户预算 | 数字输入，€ | 2,500 | 含 solicitor、检索、登记等预留 |
| 预算 | 验房预算 | 数字输入，€ | 700 | survey、valuation 等可合并或拆分 |
| 预算 | 搬家与初始杂费 | 数字输入，€ | 1,500 | 搬家、保险、钥匙、基础购买等 |
| 预算 | 家具/家电初始预算 | 数字输入，€ | 4,000 | 不同房子差别很大，必须可改 |
| 预算 | 最低现金缓冲 | 数字输入，€ | 5,000 | 防止把所有现金压进交易 |
| 预算 | 是否允许预算拉伸 | 开关 | 开启 | 允许显示 Stretch 情景，但不自动推荐 |
| 预算 | 拉伸上限 | 下拉 | +€15,000 | 可选 0 / 10k / 15k / 20k / 自定义 |
| 房屋 | 可接受房型 | 多选 | 半独立、独立、排屋 | 默认不含 apartment；可自行开启 |
| 房屋 | 是否接受油炉 | 单选 | 可以，但扣分 | 可选 可接受 / 仅在价格明显低时 / 不接受 |
| 房屋 | 是否接受大翻修 | 单选 | 仅轻度翻新 | 可选 不接受 / 仅轻度 / 接受中度 / 接受大修 |
| 规划 | 对在建项目容忍度 | 单选 | 仅警告 | 可选 不接受（硬红旗）/ 仅警告 / 可接受 |
| 规划 | 对直接邻接大型项目容忍度 | 单选 | 不接受 | 适用于后花园贴工地、施工入口、道路连接点 |
| 复看 | 同一房源最低复看次数 | 单选 | 2 次 | 可选 1 / 2 / 3；报价前提醒 |

### 3.3 不应让用户提前填写的数据

以下信息在没有现场看房、BER 证书、PPR 或专业报告时不要猜测，初始值应该是 **Unknown / 未核实**：

- 精确建筑面积
- BER 证书编号与有效性
- 锅炉、窗户、屋顶的实际年龄
- 潮湿、结构、排水问题
- 维修预算
- 边界与规划项目的真实距离
- 产权、地役权、管理费、租赁权条款
- 同街可比成交的最终可比性

系统必须允许“未核实”，而不是逼用户瞎选一个。数据完整不等于数据真实，人类最擅长把空白格填成幻觉。

---

## 4. 预算系统：可浮动预算与情景模式

### 4.1 三个预算情景

首页和估价器顶部均显示当前情景，并允许一键切换。

| 情景 | 默认 AIP | 默认存款 | 现金缓冲 | 用途 |
|---|---:|---:|---:|---|
| Conservative 保守 | €270,000 | €40,000 | €5,000 | 只使用已确认或最保守额度；默认情景 |
| Base 基准 | €280,000 | €40,000 | €5,000 | 仅作内部工作假设；拿到新 AIP 后应修改 |
| Stretch 拉伸 | €285,000 | €40,000 | €3,000 | 仅在房子明显更优且交易后仍可承受时显示 |

> 以上 Base 与 Stretch 的 AIP 是**默认模板**，不是对用户获批额度的预测。正式 AIP 出来后必须覆盖它们。

### 4.2 预算公式

```text
贷款支持上限 = AIP / 最大 LTV

现金支持上限 =
  (存款 - 律师与过户 - 验房 - 搬家杂费 - 家具预算 - 现金缓冲)
  / (1 - 最大 LTV + 印花税率)

绝对上限 = min(贷款支持上限, 现金支持上限)
```

### 4.3 首页预算输出

首页必须同时显示：

- **贷款上限**：银行贷款能力在当前 LTV 下支持的房价；
- **现金上限**：存款、税费和缓冲允许的房价；
- **绝对上限**：两者较低者；
- **舒适买入价**：绝对上限减去当前情景的拉伸额度；
- **剩余现金预测**：按任意输入房价即时显示；
- **提醒**：当剩余现金低于设定缓冲时亮黄旗，低于 €0 时亮红旗。

### 4.4 预算状态选项

房源详情页应显示：

- `Comfortable`：低于舒适买入价；
- `Within limit`：低于绝对上限但高于舒适买入价；
- `Stretch`：只在拉伸模式下可承受；
- `Over budget`：超过绝对上限，直接红旗。

---

## 5. 输入设计：尽量选项化，少量字段才允许手填

### 5.1 现场录入原则

1. **先选后写**：能归类的数据均使用下拉、单选、滑块或勾选。
2. **Unknown 是合法答案**：未查清的信息不允许靠猜。
3. **自由文本只保留给不可结构化信息**：地址、URL、个人感受、报价备注。
4. **数值输入只保留给真实数值**：价格、面积、日期、成本、天数。
5. **选择项从数据库动态生成**：BER、花园、翻修、停车、规划风险必须来自标准字典，不可每次随意拼写。

### 5.2 Listing 看房记录字段与控件

| 字段 | 控件 | 默认 / 选项 |
|---|---|---|
| 地址 | 文本 | 必填，自由文本 |
| 房源链接 | URL | 可选 |
| 看房日期 | 日期选择 | 默认今天 |
| 报价 | 数字输入，€ | 必填 |
| 卧室数 | 单选 | 2 / 3 / 4 / 5+ / Unknown |
| 房型 | 单选 | Detached / Semi-detached / Terraced / End-terrace / Duplex / Apartment / Bungalow / Unknown |
| 建筑面积 | 数字输入 m² + Unknown 开关 | 默认 Unknown |
| BER | 下拉 | A1 / A2 / A3 / B1 / B2 / B3 / C1 / C2 / C3 / D1 / D2 / E1 / E2 / F / G / Unknown |
| 供暖 | 单选 | Gas / Oil / Electric / Heat Pump / Solid Fuel / Mixed / Unknown |
| 翻修状态 | 单选 | Move-in Ready / Minor Refresh / Moderate Renovation / Major Renovation / Structural Concern / Unknown |
| 花园大小 | 单选 | Very Small / Small / Medium / Large / Very Large / None / Unknown |
| 花园朝向 | 单选 | North / East / South / West / Mixed / Unknown |
| 停车 | 单选 | Street Only / One Driveway / Two+ Driveway / Garage / Allocated / Unknown |
| 采光 | 单选 | Excellent / Good / Average / Poor / Unknown |
| 噪音 | 单选 | Very Quiet / Quiet / Average / Busy / Very Busy / Unknown |
| 邻里第一印象 | 单选 | Positive / Neutral / Concern / Unknown |
| 布局满意度 | 5 档单选 | 1 很差 至 5 很好 |
| 转售直觉 | 5 档单选 | 1 很弱 至 5 很强 |
| 规划风险 | 单选 | None Known / Possible Nearby / In Construction Nearby / Directly Adjacent / Unknown |
| 维修预算 | 数字输入 € + Unknown | 默认 Unknown |
| 挂牌天数 | 数字输入天 + Unknown | 默认 Unknown |
| 看房热度 | 单选 | No visible interest / Some interest / Busy viewing / Multiple offers claimed / Unknown |
| 报价状态 | 下拉 | Watching / Viewing Booked / Viewed / Revisit Needed / Offer Planned / Offer Submitted / Countered / Rejected / Sale Agreed / Lost / Purchased / Withdrawn |
| 个人笔记 | 多行文本 | 可选 |

### 5.3 现场检查清单：只选不写

下列内容应做成分组卡片，可在现场快速点选：

**外部与环境**

- 停车：足够 / 勉强 / 不足 / 未核实
- 道路：安静 / 一般 / 繁忙 / 未核实
- 花园私密性：很好 / 一般 / 差 / 未核实
- 后方是否直接面对施工或空地：否 / 可能 / 是 / 未核实
- 垃圾与维护：良好 / 一般 / 令人担忧 / 未核实

**房屋状况**

- 潮湿迹象：无明显 / 可疑 / 明显 / 未核实
- 裂缝：无明显 / 表面性疑似 / 需要专业意见 / 未核实
- 屋顶与檐沟：良好 / 可疑 / 明显老化 / 未核实
- 窗户：现代双层 / 旧双层 / 单层 / 未核实
- 锅炉/热泵信息：近期更新 / 较旧 / 不明 / 未核实
- 电箱与插座：现代 / 较旧 / 需要查 / 未核实

**法律与交易**

- BER 证书已看：是 / 否
- 建筑面积已核对：是 / 否
- 产权类型已问：是 / 否
- 规划图已核对：是 / 否
- PPR 成交已看：是 / 否
- 第二次看房：是 / 否
- surveyor 需求：暂不需要 / 建议做 / 必须做

---

## 6. 偏好与评分：用户改滑块，系统自动归一为 100 分

### 6.1 默认偏好权重

用户看到的是 0–5 的滑块，不显示复杂权重计算。系统将滑块自动归一为 100 分。

| 评分维度 | 默认偏好滑块 | 归一后默认权重 | 解释 |
|---|---:|---:|---|
| 地段与街道稳定性 | 5 | 20 | 包含街道档案、环境、可达性与长期吸引力 |
| 花园与户外空间 | 5 | 20 | 反映用户已明确重视大花园 |
| BER 与运行成本 | 4 | 16 | 能源等级与未来升级压力 |
| 规划与未来供给风险 | 4 | 16 | 施工、道路、直接邻接、大型新房替代 |
| TUS 通勤 | 3 | 12 | 到主要工作地点的实际时间 |
| 房屋布局 | 2 | 8 | 卧室、储物、厨房与日常使用感 |
| 停车 | 1 | 4 | 车位与道路停车可行性 |
| 转售能力 | 1 | 4 | 主流户型、街道流动性、明显硬伤 |

> 默认总滑块值为 25，归一后为 100。权重会因用户滑块变化自动重算。

### 6.2 可选偏好维度

避免一开始让界面过度复杂，但可以在“高级偏好”开启：

- 学区 / 未来家庭适配
- 安静度
- 步行至镇中心或商店
- 翻修容忍度
- 可接受的社会住房/大型开发邻近程度
- 自然采光

默认：关闭。启用后系统从现有八项中重新归一，而不是让总分超过 100。

### 6.3 评分结论

| 分数 | 等级 | 文案 |
|---:|---|---|
| 85–100 | A | 值得优先复看与做成交对照 |
| 75–84 | B | 有吸引力，但需核实短板 |
| 65–74 | C | 只有价格明显合适时值得继续 |
| 0–64 | D | 默认不优先，除非存在特殊优势 |

固定提示：**高分代表“值得认真考虑”，不代表“适合你住”。红旗优先于总分。**

---

## 7. 硬规则、红旗与默认阈值

### 7.1 硬规则（用户可改）

| 规则 | 控件 | 默认值 | 命中后的默认行为 |
|---|---|---|---|
| 最低 BER | 下拉 | D | E/F/G 触发强红旗，不自动删除 |
| 最小花园 | 下拉 | Medium | Small/Very Small 触发“偏好不符”黄旗 |
| 最大通勤 | 下拉 | 15 分钟车程 | 超出触发黄旗 |
| 最低卧室 | 下拉 | 3 | 低于要求触发红旗 |
| 可接受翻修 | 下拉 | 仅轻度翻新 | Major / Structural 触发红旗 |
| 直接邻接大型开发 | 单选 | 不接受 | Directly Adjacent 触发红旗 |
| 挂牌价超过绝对上限 | 开关 | 是 | 直接红旗 |
| 维修预算红旗阈值 | 数字输入 € | 20,000 | 高于阈值触发红旗 |
| 最低现金缓冲 | 数字输入 € | 5,000 | 买入后低于此值触发红旗 |

### 7.2 红旗文案默认库

| 触发条件 | 默认文案 |
|---|---|
| BER E / F / G | “能源等级偏低：运行成本和未来升级压力可能明显高于 C 级及以上房屋。请把升级路径和成本写进报价，而不是假装它不存在。” |
| Major Renovation | “需要大翻修：装修不是换窗帘。报价应扣除时间、预算超支和居住不便。” |
| Structural Concern | “疑似结构性问题：停止依赖中介口头说明，报价前应由 surveyor 判断。” |
| 维修预算 ≥ €20k | “初步维修预算已达到红旗阈值。请确认这是保守估计，还是尚未发现的问题的开场白。” |
| 直接邻接在建/规划大型项目 | “直接邻接大型项目：施工、私密性、道路和未来转售感受需单独评估。” |
| 超预算 | “挂牌价高于当前情景绝对上限。除非 AIP、现金或交易条件已真实改变，否则不要把喜欢误写成预算。” |
| 现金缓冲不足 | “买入后现金缓冲过薄。任何锅炉、漏水或搬家费用都可能把交易从兴奋变成事故报告。” |
| 可比成交不足 3 笔 | “近期可比成交不足三笔，模型只能做粗略护栏。报价前需要扩大比较范围或等待更多证据。” |

### 7.3 红旗分级

- `Critical`：超过绝对预算、结构性问题、未知产权严重风险；默认建议放弃或暂停。
- `High`：BER E 以下、大修、直接邻接大型项目、维修预算过高；默认建议复看与专业核实。
- `Medium`：花园不符、通勤超限、油炉、看房热度高但证据不足；默认建议谈价或补证据。
- `Info`：资料缺失、PPR 样本不足、挂牌时间不明；提醒补齐信息。

---

## 8. 街道档案（Street Profile）

每条街道必须是可维护的独立档案，避免只写“大区”。

### 8.1 Street 数据字段

| 字段 | 类型 | 默认 / 口径 |
|---|---|---|
| `selectKey` | 规范键 | 例如 `brawny-drive` |
| `name` | 文本 | 街道/estate 名称 |
| `region` | 下拉 | Coosan / East Bank / West Bank / Monksland / Other |
| `streetGrade` | 单选 | S / A / B / C / Watch |
| `locationScore` | 1–5 | 以配套、街道感受、通勤与稳定性综合评估 |
| `commuteScore` | 1–5 | 到主工作地点的默认通勤便利度 |
| `typicalBuildEra` | 多选 | pre-1980 / 1980–99 / 2000–09 / 2010–19 / 2020+ / Mixed |
| `typicalBER` | 多选 | A–B / C / D / E+ / Mixed / Unknown |
| `typicalGarden` | 单选 | Very Small / Small / Medium / Large / Mixed |
| `bed3Low/High` | 数字 | 街道的护栏价带，不是承诺估价 |
| `bed4Low/High` | 数字 | 同上 |
| `bed3RefSqm` | 数字 | 用于面积修正 |
| `bed4RefSqm` | 数字 | 用于面积修正 |
| `newBuildCompare` | 单选 | None / Low / Medium / High |
| `planningRisk` | 多选 | None Known / Road Works / New Build / Social Housing / Commercial / Flood / Other |
| `planningRiskDetail` | 文本 | 仅事实与来源，不写传闻 |
| `evidenceStrength` | 单选 | High / Medium / Low |
| `buyerNotes` | 多行文本 | 用户自己的持续观察 |
| `lastReviewedAt` | 日期 | 强制显示新鲜度 |

### 8.2 街道详情页布局

1. 顶部：街道等级、区域、近期核对日期；
2. 价格护栏：3 房/4 房价带、参考面积、新房竞争；
3. 生活画像：常见房龄、BER、花园、通勤、停车；
4. 规划与道路：只显示已知项目、距离、阶段、信息来源；
5. PPR 对照：近期成交优先；
6. 用户观察：可编辑私有笔记；
7. “该街看房必查”清单。

---

## 9. 基准与估价护栏

### 9.1 估价的输入与输出

输入：

- 街道基准价带；
- 卧室数、面积、BER、翻修、花园、停车、规划风险；
- 维修预算；
- 当前预算情景。

输出：

- 模型合理价（粗略护栏）；
- 建议试探价；
- 建议最高价；
- 当前挂牌与护栏的差距；
- 当前预算情景下的现金余额；
- 同街/同区域 PPR 成交区间与样本数；
- 红旗；
- 偏好评分与结论。

### 9.2 默认调整参数（所有值均可在“高级设置”编辑）

这些是用于筛选与解释的**默认模板**，不应被当作估价师结论。

| 类别 | 选项 | 默认价格调整 | 默认评分（0–5） |
|---|---|---:|---:|
| BER | A / B | +4% | 5 |
| BER | C | +1% | 4 |
| BER | D | 0% | 3 |
| BER | E | -5% | 1 |
| BER | F / G | -10% | 0 |
| 翻修 | Move-in Ready | 0% | 5 |
| 翻修 | Minor Refresh | -2% | 4 |
| 翻修 | Moderate Renovation | -5% | 2 |
| 翻修 | Major Renovation | -9% | 1 |
| 翻修 | Structural Concern | -15% | 0 |
| 花园 | Very Small / None | -5% | 0 |
| 花园 | Small | -3% | 1 |
| 花园 | Medium | 0% | 3 |
| 花园 | Large | +4% | 5 |
| 花园 | Very Large | +6% | 5 |
| 停车 | Street Only | -2% | 1 |
| 停车 | One Driveway | 0% | 3 |
| 停车 | Two+ Driveway | +2% | 5 |
| 停车 | Garage | +3% | 5 |
| 规划 | None Known | 0% | 5 |
| 规划 | Possible Nearby | -1% | 3 |
| 规划 | In Construction Nearby | -4% | 2 |
| 规划 | Directly Adjacent | -8% | 0 |

### 9.3 计算公式

```text
价带中位 = (街道低位 + 街道高位) / 2

PPR 参考价 = 同街可比成交的加权平均
  过滤非完整市场价样本；VAT-exclusive 样本先 ×1.135 还原；
  本地缓存了 CSO RPPI 指数时，按 (最新月指数 / 成交月指数) 做时间折算；
  按成交新旧赋权：1 年内 1.0 / 1-2 年 0.5 / 超 2 年 0.1；最多取最近 12 条

估值锚点 =
  无可用 PPR         → 价带中位
  无价带(低/高位为 0) → PPR 参考价
  两者都有            → 价带中位与 PPR 参考价按占比混合，
                        PPR 占比 = min(65%, PPR 总权重 / (PPR 总权重 + 3))

面积调整 = 分段递减(
  实际面积 - 参考面积,
  每平方米调整额,
  超出参考面积递减系数
)

模型合理价 = max(0, 估值锚点
  + 面积调整
  + 估值锚点 × (BER% + 翻修% + 花园% + 停车% + 规划%)
  - 维修预算)

建议试探价 = max(0, 模型合理价 - 试探价折让)
建议最高价 = min(模型合理价 + 最高价弹性, 当前情景绝对上限)
```

> 百分比调整乘的是估值锚点而非挂牌价，避免高挂牌放大调整金额。完整推导、默认参数与算例见 `docs/CALCULATION_LOGIC.zh.md` 第 4 节。

默认高级参数：

| 参数 | 默认值 |
|---|---:|
| 每平方米调整额 | €1,000 |
| 超出参考面积递减系数 | 0.70 |
| 试探价折让 | €7,500 |
| 最高价弹性 | €5,000 |
| 维修预算红旗阈值 | €20,000 |

### 9.4 估价页面的呈现顺序

1. **可比成交（主锚）**；
2. 价格护栏（辅助）；
3. 预算情景与现金余额；
4. 红旗；
5. 评分；
6. 个人笔记与下一步。

PPR 可比成交少于 3 笔时，系统必须明确显示“证据不足”。

---

## 10. Decision Engine：结论用人话，不只给数字

系统每套房都输出一个明确但不装神谕的结论。

### 10.1 结论等级

| 条件 | 结论 | 默认行动 |
|---|---|---|
| Critical 红旗命中 | 暂停 / 放弃 | 不报价；先专业核实或预算改变 |
| 高分 + 无 High 红旗 + 价格≤最高价 | 优先复看 | 做 PPR、规划、BER、第二次看房 |
| 评分 B/C + 可谈价 | 谨慎推进 | 以明确短板压价 |
| 评分低或价格高于最高价 | 非优先 | 除非出现明显新证据，否则不投入太多时间 |
| 资料不足 | 信息不足 | 补 BER、面积、PPR、规划与维修信息 |

### 10.2 文案规则

输出结构固定为：

```text
结论：谨慎推进
理由：花园符合偏好、通勤合格，但挂牌已接近预算上限，且周边新房供应较高。
下一步：复看后花园、核对规划边界、取得 BER 证书与近 12 个月 PPR 对照。
```

避免输出：

- “必买”；
- “必跌”；
- 对邻里人口、阶层或犯罪作无证据推断；
- 把模型护栏说成真实市价。

---

## 11. 页面与功能清单

> **实现状态**：以下 F1–F10 在当前实现中组织为 5 个顶级 tab——首页（F1）、看房（F4 录入 + F7 榜单 + F5 红旗，三个子视图；F8 放弃原因内嵌于录入表单）、街道（F2/F3）、行情（CSO 与 PPR 统计，PRD 未单列）、设置（F6 偏好规则 + 预算情景 + F9/F10 数据与备份，三个子视图）。移动端导航固定在底部。

### F1 首页：预算驾驶舱

- 当前预算情景切换；
- 贷款上限、现金上限、绝对上限、舒适买入价；
- 最近看房与红旗数量；
- 最近备份时间；
- 快速新建看房记录。

### F2 Street Finder：街道筛选

筛选控件全部选项化：

- 预算范围；
- 3 房 / 4 房；
- 最低街道等级；
- 最低通勤分；
- 最低地段分；
- 最大规划风险；
- 新房竞争程度；
- 区域。

### F3 Street Detail：街道档案

展示档案、风险、PPR、价格护栏、必查事项、用户备注。

### F4 Listing Valuator：看房现场录入与实时计算

- 选项化表单；
- 即时预算、护栏、评分、红旗；
- Unknown 兜底，不显示 NaN；
- 保存后历史记录实时重算。

### F5 Red Flags：红旗独立页面

- 所有看房记录中未解决的红旗；
- 可按 Critical / High / Medium 过滤；
- 每项标记“已核实 / 仍未核实 / 已接受风险 / 放弃”。

### F6 Preference Settings：偏好滑块与硬规则

- 0–5 偏好滑块；
- 自动归一为 100；
- 硬规则下拉与开关；
- 恢复默认值按钮；
- “改动预览”：说明这会如何改变当前候选排序。

> **实现状态**：当前设置页可编辑 最低 BER / 最低卧室 / 最小花园 / 维修红旗阈值、估价引擎参数（每平方米调整额 / 试探价折让 / 最高价弹性）与各情景的 AIP / 存款 / 现金缓冲 / 拉伸额度；其余硬规则（最大通勤、可接受翻修、直接邻接容忍度、最低现金缓冲、超预算开关）与 LTV / 印花税 / 各项费用暂无编辑 UI，可经 JSON 备份导入修改。恢复默认与改动预览未实现。

### F7 Watchlist：梦想排行榜

- 仅显示 A/B 级或用户标星的房源；
- 排序：总分、红旗数量、挂牌价、看房日期、报价状态；
- 显示放弃理由和“后悔检查”。

> **实现状态**：当前榜单展示全部房源（按 评级 → 分数 → 看房日期 排序），A/B 或标星过滤与标星入口暂未实现；`starred` 字段已在数据模型中预留。

### F8 Rejected Reasons：放弃原因库

每次将房源标记为 `Lost`、`Withdrawn` 或 `Not pursuing` 时，要求至少选择一个原因：

- 价格不合理；
- 花园太小；
- BER 低；
- 翻修风险；
- 规划/施工风险；
- 位置/通勤；
- 布局不适合；
- 竞争过热；
- 资料不足；
- 其他（可写备注）。

这会帮助用户观察自己是否在反复为同一种问题浪费时间。

### F9 基准数据编辑

可编辑：

- 预算默认值；
- 偏好默认值；
- 红旗阈值；
- 选项字典；
- 街道档案；
- 价格护栏；
- PPR 对照；
- 规划风险与来源。

### F10 数据导出 / 导入

- 导出完整 JSON；
- 导入替换或合并；
- 导出前显示记录数量；
- 导入前备份提醒；
- 最近备份时间提示。

---

## 12. 数据模型（TypeScript）

```ts
export type BudgetScenarioKey = 'conservative' | 'base' | 'stretch'

export interface BudgetScenario {
  key: BudgetScenarioKey
  name: string
  aipLoan: number
  savings: number
  maxLtv: number
  stampDutyRate: number
  legalAndClosingCost: number
  surveyCost: number
  movingCost: number
  furnitureBudget: number
  targetCashBuffer: number
  stretchAmount: number
  enabled: boolean
}

export interface ScorePreference {
  location: number      // 0..5
  garden: number        // 0..5
  ber: number           // 0..5
  planning: number      // 0..5
  commute: number       // 0..5
  layout: number        // 0..5
  parking: number       // 0..5
  resale: number        // 0..5
}

export interface HardRules {
  minBedrooms: 2 | 3 | 4 | 5
  minBer: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'
  minGarden: 'very_small' | 'small' | 'medium' | 'large' | 'very_large'
  maxCommuteMinutes: 10 | 15 | 20 | 25 | 30 | 999
  maxRenovation: 'minor_refresh' | 'moderate_renovation' | 'major_renovation'
  directPlanningAdjacent: 'reject' | 'warn' | 'allow'
  rejectOverAbsoluteBudget: boolean
  repairRedFlagThreshold: number
  minCashBuffer: number
}

export interface BuyerSetting {
  activeScenario: BudgetScenarioKey
  scenarios: BudgetScenario[]
  mainWorkplace: 'tus' | 'ida' | 'town_centre' | 'custom'
  preferences: ScorePreference
  hardRules: HardRules
}

export interface Listing {
  id: string
  streetKey: string
  visitDate: string
  address: string
  listingUrl?: string
  listingPrice: number
  bedrooms: 2 | 3 | 4 | 5 | 'unknown'
  bathrooms?: number
  propertyType: string
  sqm?: number
  ber: string
  description?: string
  heating: string
  renovation: string
  garden: string
  gardenOrientation: string
  parking: string
  light: string
  noise: string
  neighbourImpression: string
  layoutScore: 1 | 2 | 3 | 4 | 5 | 'unknown'
  resaleScore: 1 | 2 | 3 | 4 | 5 | 'unknown'
  planningRisk: string
  repairCost?: number
  daysOnMarket?: number
  viewingHeat: string
  offerStatus: string
  checklist: Record<string, string>
  personalNotes?: string
  starred: boolean
  rejectedReasons: string[]
  flagStatus: Record<string, 'unverified' | 'verified' | 'accepted' | 'abandoned'>
  createdAt: string
  updatedAt: string
}
```

计算结果不落库。任何预算、权重、街道或阈值修改后，所有历史 Listing 在打开时都按新参数重算。

---

## 13. Seed 默认配置（可直接用于 `seed.json`）

```json
{
  "buyerSetting": {
    "activeScenario": "conservative",
    "mainWorkplace": "tus",
    "scenarios": [
      {
        "key": "conservative",
        "name": "保守",
        "aipLoan": 270000,
        "savings": 40000,
        "maxLtv": 0.9,
        "stampDutyRate": 0.01,
        "legalAndClosingCost": 2500,
        "surveyCost": 700,
        "movingCost": 1500,
        "furnitureBudget": 4000,
        "targetCashBuffer": 5000,
        "stretchAmount": 0,
        "enabled": true
      },
      {
        "key": "base",
        "name": "基准",
        "aipLoan": 280000,
        "savings": 40000,
        "maxLtv": 0.9,
        "stampDutyRate": 0.01,
        "legalAndClosingCost": 2500,
        "surveyCost": 700,
        "movingCost": 1500,
        "furnitureBudget": 4000,
        "targetCashBuffer": 5000,
        "stretchAmount": 10000,
        "enabled": true
      },
      {
        "key": "stretch",
        "name": "拉伸",
        "aipLoan": 285000,
        "savings": 40000,
        "maxLtv": 0.9,
        "stampDutyRate": 0.01,
        "legalAndClosingCost": 2500,
        "surveyCost": 700,
        "movingCost": 1500,
        "furnitureBudget": 4000,
        "targetCashBuffer": 3000,
        "stretchAmount": 15000,
        "enabled": true
      }
    ],
    "preferences": {
      "location": 5,
      "garden": 5,
      "ber": 4,
      "planning": 4,
      "commute": 3,
      "layout": 2,
      "parking": 1,
      "resale": 1
    },
    "hardRules": {
      "minBedrooms": 3,
      "minBer": "D",
      "minGarden": "medium",
      "maxCommuteMinutes": 15,
      "maxRenovation": "minor_refresh",
      "directPlanningAdjacent": "reject",
      "rejectOverAbsoluteBudget": true,
      "repairRedFlagThreshold": 20000,
      "minCashBuffer": 5000
    }
  },
  "generalParams": {
    "sqmAdjustPerUnit": 1000,
    "sqmDiminishingFactor": 0.7,
    "probePriceDiscount": 7500,
    "maxPriceElasticity": 5000
  }
}
```

---

## 14. 验收标准

1. 首次启动可在 3 分钟内完成必填设置；其余参数均可跳过并采用默认值。
2. 所有预算参数可按情景独立修改，切换情景后首页、估价器与历史记录即时重算。
3. 用户在现场录入时，除地址、链接、面积、价格、日期、维修金额与备注外，绝大部分字段均为选择项。
4. 每个选择字段都提供 `Unknown / 未核实`，且纯函数计算不会抛错、不会显示 `NaN`。
5. 偏好滑块变化后，评分自动归一到 100，不要求用户手工加总权重。
6. 硬规则与红旗独立于评分显示，命中时有等级、人话说明和下一步行动。
7. 预算超过绝对上限、结构性疑虑、现金缓冲不足时，系统明确显示 Critical 或 High 红旗。
8. PPR 成交对照在模型价格护栏之前显示；少于 3 个可比成交时展示证据不足提醒。
9. 所有设置、基准、看房记录和个人笔记可导出为 JSON，并在清空后完整导入恢复。
10. 断网状态下可完成筛选、录入、计算、保存与查看历史记录。

---

## 15. 非目标与专业提示

本版明确不做：

- 自动抓取实时 Daft 房源；
- 机器学习定价；
- 自动判断犯罪、阶层或邻里质量；
- 取代 surveyor、valuer、solicitor 或 lender；
- 云端同步（多账号登录已于 2026-07 实现：邀请码注册，看房记录与预算设置每人私有，街道档案 / PPR / 行情全员共享，详见 docs/ARCHITECTURE.md）。

关键提示必须在产品内主动呈现：

- 发现结构、潮湿、屋顶、电气、排水等疑虑时：**建议请 surveyor**；
- 有产权、边界、规划许可、地役权、租赁权或合同问题时：**建议请 solicitor**；
- 有预算或贷款额度变化时：**以 lender 的书面 AIP 与贷款条件为准**。

---

## 16. 实现优先级

### P0：首个可用版本

- 预算情景 + 首页三条线；
- 街道筛选与档案；
- 选项化看房录入；
- 实时护栏、评分、红旗；
- JSON 导出/导入。

### P1：增强决策质量

- PPR 对照筛选；
- 红旗待办页；
- 放弃原因库；
- 街道用户备注与复核日期；
- 现场检查清单。

### P2：未来可选

- 规划 portal 的半自动导入；
- 多设备可选同步；
- PDF 看房报告导出；
- 家人/伴侣双偏好对比模式。

---

## 17. 结语

这个工具最终的价值不在于算出一个看似精确的价格，而在于让每次看房都用同一套规则留下证据：

- 为什么它进入 shortlist；
- 为什么它被放弃；
- 预算改变后它是否仍然合适；
- 哪些风险是可接受的，哪些不该被一时喜欢掩盖。

买房时最稀缺的不是信息，而是能在一堆信息、传闻和漂亮照片之间保持一致的判断标准。
