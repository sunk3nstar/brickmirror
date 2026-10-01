// BrickMirror 收录协议 v1（HTTP/sync 绑定）的参考 daemon。
// 仅依赖 Node 内置 http 模块；提供 createDaemon() 供测试以随机端口启动。

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { createFeed, type Feed } from "./data.js";
import { PROTOCOL_VERSION, type ItemsEnvelope, type MetaResponse } from "./protocol.js";
import { SAMPLE_ITEMS, SAMPLE_PROVIDER } from "./sample-data.js";

export interface DaemonConfig {
  feed: Feed;
  /** 可选静态 Bearer token；未配置则不做鉴权（可信局域网场景）。 */
  token?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function isAuthorized(req: IncomingMessage, token: string | undefined): boolean {
  if (!token) return true;
  return req.headers.authorization === `Bearer ${token}`;
}

/** 解析非负整数查询参数；返回 fallback 表示「未提供」，返回 null 表示「非法」交由调用方回 400。 */
function parseNonNegativeInt(raw: string | null, fallback: number): number | null {
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) ? value : null;
}

function handleMeta(feed: Feed, res: ServerResponse): void {
  const body: MetaResponse = {
    protocol_version: PROTOCOL_VERSION,
    provider: feed.provider,
    name: feed.name,
    server_time: new Date().toISOString(),
  };
  sendJson(res, 200, body);
}

function handleItems(feed: Feed, url: URL, res: ServerResponse): void {
  // after 缺省视为 0（从头开始）；limit 缺省传 0，由 feed 决定缺省页大小。
  const after = parseNonNegativeInt(url.searchParams.get("after"), 0);
  const limit = parseNonNegativeInt(url.searchParams.get("limit"), 0);
  if (after === null || limit === null) {
    sendJson(res, 400, { error: "after and limit must be non-negative integers" });
    return;
  }
  const page = feed.scan(after, limit);
  const body: ItemsEnvelope = {
    protocol_version: PROTOCOL_VERSION,
    provider: feed.provider,
    items: page.entries.map((entry) => entry.item),
    next_cursor: String(page.next_cursor),
  };
  sendJson(res, 200, body);
}

export function createDaemon(config: DaemonConfig): Server {
  const { feed, token } = config;
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "method not allowed" });
      return;
    }
    if (!isAuthorized(req, token)) {
      sendJson(res, 401, { error: "unauthorized" });
      return;
    }
    if (url.pathname === "/v1/meta") {
      handleMeta(feed, res);
      return;
    }
    if (url.pathname === "/v1/items") {
      handleItems(feed, url, res);
      return;
    }
    sendJson(res, 404, { error: "not found" });
  });
}

function main(): void {
  const port = Number.parseInt(process.env.PORT ?? "8787", 10);
  const token = process.env.INGEST_DAEMON_TOKEN || undefined;
  const feed = createFeed(SAMPLE_PROVIDER, "Example arXiv mirror daemon", SAMPLE_ITEMS);
  const server = createDaemon({ feed, token });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address !== null ? address.port : port;
    console.log(`ingest daemon listening on http://127.0.0.1:${actualPort}`);
    if (token) {
      console.log("bearer token required (INGEST_DAEMON_TOKEN is set)");
    } else {
      console.log("no bearer token configured; set INGEST_DAEMON_TOKEN to require auth");
    }
  });
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main();
}
