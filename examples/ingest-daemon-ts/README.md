# BrickMirror 收录协议 v1 — TypeScript 参考 daemon

`docs/ingest-protocol-v1.md` 第二章（HTTP/sync 传输绑定）的最小参考实现，供采集 daemon 作者对照编写自己的服务端。运行时零第三方依赖，仅使用 Node.js 内置 `http` 模块；`typescript` 与 `@types/node` 仅为开发依赖。

## 快速开始

```bash
cd examples/ingest-daemon-ts
npm install
npm start          # 默认监听 127.0.0.1:8787
```

另开一个终端：

```bash
curl -s http://127.0.0.1:8787/v1/meta
curl -s http://127.0.0.1:8787/v1/items
curl -s 'http://127.0.0.1:8787/v1/items?after=1&limit=1'
```

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `INGEST_DAEMON_TOKEN` | 未设置 | 设置后要求 `Authorization: Bearer <token>`；未设置则不鉴权（可信局域网场景） |

## 测试

```bash
npm test   # 先 tsc 编译，再跑 node:test 冒烟测试（真实起服务、按协议断言）
```

## 目录结构

```
src/protocol.ts    信封与响应的类型定义（协议第一章 + 第二章 /v1/meta、/v1/items）
src/data.ts        内存条目流：seq 单调递增、游标扫描、limit 上限
src/sample-data.ts 协议文档「完整示例」的两条条目（完整字段 + 仅必填字段）
src/server.ts      HTTP 路由、Bearer 鉴权、主入口（node dist/src/server.js）
test/smoke.test.ts 冒烟测试：端口 0 起服务，fetch 断言协议行为
```

## 与协议服务端规范性要求的对应

1. **seq 单调递增**：`data.ts` 中 seq 从 1 开始只增不减；但示例是**内存**实现，进程重启后 seq 重置。真实 daemon 必须把 seq 持久化，跨重启不回退、不复用。
2. **条目保留 ≥90 天 / 最近 1000 条**：示例不做淘汰，真实 daemon 需自行实现保留策略。
3. **同一 `external_id` 内容稳定**：示例数据集为静态；真实 daemon 更新条目时只能追加更完整的字段，不得改变身份含义。
4. **遵循 `limit`**：`data.ts` 单次响应取 `min(limit, 500)`，绝不超过请求上限（服务端自身上限 500，符合协议建议）。
5. **合法 envelope**：响应由 `protocol.ts` 的类型约束，`npm test` 冒烟断言字段结构。

## 生产部署提醒

- 公网部署请置于 TLS 反向代理之后；协议本身不强制客户端做 TLS 校验。
- 鉴权 token 通过环境变量注入，不要写入代码或随仓库分发。
