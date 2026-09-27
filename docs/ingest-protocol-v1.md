# BrickMirror 收录协议 v1

本协议分两层。第一章定义 provider 无关的「收录信封（ingest envelope）」数据契约：任何传输通道只要能递交这份文档，即可复用客户端同一套入库核心。第二章定义 HTTP/sync 传输绑定，规定客户端如何通过 HTTP 从一个远程采集 daemon 增量拉取条目。未来若增加 IPC、文件投放等通道，只需新增传输绑定章节，第一章原样复用。

本协议的功能范围是单向拉取：客户端（BrickMirror）作为消费者，从远程 daemon 拉取文献条目并入库。daemon 的实现不属于 BrickMirror 项目，本文档是双方共同遵循的契约。

---

## 第一章 收录信封（ingest envelope）

收录信封是一份 provider 无关的 JSON 文档。它不依赖任何特定传输通道，也不包含任何与 HTTP 相关的字段。

### 顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `protocol_version` | integer | 是 | 协议版本。本版本固定为 `1`。 |
| `provider` | string | 是 | 提供方标识，如 `arxiv`、`crossref`、`zotero-sync`。 |
| `items` | array\<object\> | 是 | 文献条目数组，可以为空数组（表示本次无条目）。 |

### 条目字段

`items` 数组中的每个元素是一个 JSON 对象。**只有 `external_id` 与 `title` 为必填**，其余字段全部可选。客户端必须容忍缺字段：未出现的字段按「本地为空」处理，而不是错误。条目对象中出现协议未定义的未知字段时，客户端忽略该字段，不得因此拒收整条。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `external_id` | string | 是 | 该条目在 provider 命名空间内**永久稳定**的唯一标识。它是客户端幂等键的一半（另一半是来源 `source`），二者共同构成唯一键 `(source, external_id)`。一旦发出，此值永不改变、永不复用。 |
| `title` | string | 是 | 标题。`trim` 后不得为空；为空则整条拒收。 |
| `authors` | string | 否 | 作者串。 |
| `editors` | string | 否 | 编者串。 |
| `year` | integer | 否 | 年份。 |
| `item_type` | string | 否 | 文献类型，取 CSL 风格类型名，默认 `journalArticle`。 |
| `container_title` | string | 否 | 期刊 / 会议 / 文集名。 |
| `volume` | string | 否 | 卷。 |
| `issue` | string | 否 | 期。 |
| `pages` | string | 否 | 页码，如 `1-15`。 |
| `doi` | string | 否 | DOI。 |
| `isbn` | string | 否 | ISBN。 |
| `url` | string | 否 | 链接。 |
| `abstract` | string | 否 | 摘要。注意 JSON 字段名就是 `abstract`。 |
| `publisher` | string | 否 | 出版方。 |
| `place` | string | 否 | 出版地。 |
| `edition` | string | 否 | 版次。 |
| `institution` | string | 否 | 机构。 |
| `notes` | string | 否 | 备注，Markdown 文本。 |
| `tags` | array | 否 | 标签，见下节。 |
| `lens` | array\<string\> | 否 | 透镜名称数组，见下节。 |

上表可选字段的语义与 BrickMirror 的文献元数据字段一致。

#### `tags`

`tags` 为可选数组，元素可以是以下两种形式之一，允许混用：

- 字符串：标签名。
- 对象：`{ "name": string, "color": string? }`，其中 `color` 为 `#RRGGBB` 形式的十六进制颜色。

客户端按名称匹配已有标签；名称不存在时自动创建该标签。

#### `lens`

`lens` 为可选字符串数组，元素为透镜名称。客户端按名称匹配已有透镜；名称不存在时自动创建该透镜。透镜是 BrickMirror 内部按研究方向过滤文献可见性的维度，与标签正交。

### 不在协议内的字段

`read_status`（阅读状态）**不属于本协议**，由客户端本地维护。provider 不得设置、也不应发送该字段。

### 填充式 upsert（fill-in upsert）

同一条目可以后到更完整的版本。典型情形：provider 先发 preprint 版本，之后补发正式出版版本。

客户端对收到的条目执行**填充式 upsert**：只补充本地仍然为空的字段，绝不覆盖用户已经编辑过的内容。因此 provider 可以安全地重复发送同一个 `external_id`，重复投递不会破坏用户数据，也不会造成数据丢失。

### 完整示例

```json
{
  "protocol_version": 1,
  "provider": "arxiv",
  "items": [
    {
      "external_id": "arXiv:2401.01234v2",
      "title": "Attention Revisited: A Survey of Efficient Sequence Models",
      "authors": "Vaswani, Ashish; Shazeer, Noam; Parmar, Niki",
      "editors": "Doe, Jane",
      "year": 2024,
      "item_type": "journalArticle",
      "container_title": "Journal of Efficient Machine Learning",
      "volume": "12",
      "issue": "3",
      "pages": "1-15",
      "doi": "10.1000/xyz123",
      "isbn": "978-3-16-148410-0",
      "url": "https://arxiv.org/abs/2401.01234",
      "abstract": "We revisit the transformer architecture and survey efficient alternatives.",
      "publisher": "Example Press",
      "place": "Zurich",
      "edition": "2",
      "institution": "Example Institute",
      "notes": "## 要点\n\n- 复现实验待办\n- 关注第 4 节的复杂度分析",
      "tags": [
        "transformer",
        { "name": "survey", "color": "#4C9AFF" }
      ],
      "lens": ["序列建模", "效率优化"]
    },
    {
      "external_id": "arXiv:2401.09999",
      "title": "A Minimal Entry"
    }
  ]
}
```

上例中第一条包含完整的可选字段、标签与透镜；第二条只有 `external_id` 与 `title` 两个必填字段，客户端同样必须正常接收。

---

## 第二章 HTTP/sync 传输绑定

本章定义收录信封如何通过 HTTP 递交。基址为源配置中的 `base_url`。

### 端点 1：连通性与版本协商

```http
GET {base_url}/v1/meta
```

用于连通性检查与协议版本协商。响应为 JSON：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `protocol_version` | integer | 是 | 服务端实现的协议版本。 |
| `provider` | string | 是 | 提供方标识。 |
| `name` | string | 是 | 人类可读的源名称。 |
| `server_time` | string | 否 | 服务端时间，RFC 3339 格式。 |

### 端点 2：增量拉取

```http
GET {base_url}/v1/items?after={cursor}&limit={n}
```

用于增量拉取条目。响应是第一章定义的收录信封，再增加一个顶层字段：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `protocol_version` | integer | 是 | 同第一章。 |
| `provider` | string | 是 | 同第一章。 |
| `items` | array\<object\> | 是 | 同第一章，可以为空数组。 |
| `next_cursor` | string | 是 | 字符串形式的非负整数，表示本响应中最后一条的序列号；无新条目时允许等于请求中的 `after`。 |

请求参数语义：

- `after`：游标。**缺省视为 `0`**，即从头开始。
- `limit`：客户端请求的条目数上限。服务端可自行设定更低的实际上限（建议 ≤ 500）。

### 鉴权

鉴权为可选的静态 Bearer token：客户端在源配置了 token 时发送

```http
Authorization: Bearer {token}
```

未配置 token 时，客户端不发送该请求头。token 为空的源适用于可信局域网场景。公网部署应由服务端自行置于 TLS 反向代理之后；协议本身不强制客户端做 TLS 校验。

### 游标语义

游标是**整数序列号（seq）**，必须永久单调递增：新的条目拥有更大的 seq，服务端重启后不得回退或复用。

客户端按源持久化游标，并且**只在数据提交入库时才推进游标**。未确认的条目在下次拉取时会被重新拉取。

### 投递语义

本协议为 **at-least-once** 投递。

协议没有 ack 端点，客户端不向服务端回报已消费位置。幂等性由客户端的 `(source, external_id)` 唯一键保证：重复投递的条目只会被填充式 upsert，不会产生重复文献。

### 无删除传播

条目一旦发出，客户端的删除操作不会反馈给服务端。文献入库即归客户端所有，服务端不参与其后续生命周期。

### 服务端（daemon）规范性要求

服务端实现必须满足以下要求：

1. seq 永久单调递增，跨重启不回退、不复用。
2. 条目保留期至少 90 天，或至少保留最近 1000 条——以满足客户端可能离线较久后重新拉取的需要。
3. 同一 `external_id` 的内容必须稳定：允许追加更完整的字段，但不得改变其身份含义。
4. 必须遵循 `limit` 参数（可设定更低的实际上限），不得在一次响应中返回超过请求 `limit` 的条目数。
5. 响应必须是第一章定义的合法 envelope。
