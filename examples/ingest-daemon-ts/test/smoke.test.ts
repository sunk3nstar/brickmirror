// 冒烟测试：启动真实 daemon 进程内实例，验证协议契约（docs/ingest-protocol-v1.md 第二章）。

import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { createFeed } from "../src/data.js";
import type { ItemsEnvelope, MetaResponse } from "../src/protocol.js";
import { createDaemon } from "../src/server.js";
import { SAMPLE_ITEMS, SAMPLE_PROVIDER } from "../src/sample-data.js";

interface RunningDaemon {
  server: Server;
  baseUrl: string;
}

async function startDaemon(token?: string): Promise<RunningDaemon> {
  const feed = createFeed(SAMPLE_PROVIDER, "smoke-test feed", SAMPLE_ITEMS);
  const server = createDaemon({ feed, token });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function stopDaemon(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function getJson(
  baseUrl: string,
  path: string,
  token?: string,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { headers });
  return { status: res.status, body: (await res.json()) as unknown };
}

describe("ingest daemon (no token)", () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    ({ server, baseUrl } = await startDaemon());
  });

  after(async () => {
    await stopDaemon(server);
  });

  test("GET /v1/meta returns protocol negotiation fields", async () => {
    const { status, body } = await getJson(baseUrl, "/v1/meta");
    assert.equal(status, 200);
    const meta = body as MetaResponse;
    assert.equal(meta.protocol_version, 1);
    assert.equal(meta.provider, SAMPLE_PROVIDER);
    assert.equal(typeof meta.name, "string");
    assert.ok(meta.name.length > 0);
    assert.ok(
      typeof meta.server_time === "string" && !Number.isNaN(Date.parse(meta.server_time)),
      "server_time must be an RFC 3339 date",
    );
  });

  test("GET /v1/items without params returns the whole sample feed", async () => {
    const { status, body } = await getJson(baseUrl, "/v1/items");
    assert.equal(status, 200);
    const env = body as ItemsEnvelope;
    assert.equal(env.protocol_version, 1);
    assert.equal(env.provider, SAMPLE_PROVIDER);
    assert.deepEqual(env.items, SAMPLE_ITEMS);
    assert.equal(env.next_cursor, String(SAMPLE_ITEMS.length));
  });

  test("limit is honored; cursor pages have no gaps or overlaps", async () => {
    const first = (await getJson(baseUrl, "/v1/items?limit=1")).body as ItemsEnvelope;
    assert.equal(first.items.length, 1);
    assert.equal(first.next_cursor, "1");
    assert.deepEqual(first.items[0], SAMPLE_ITEMS[0]);

    const second = (await getJson(baseUrl, `/v1/items?after=${first.next_cursor}&limit=1`))
      .body as ItemsEnvelope;
    assert.equal(second.items.length, 1);
    assert.equal(second.next_cursor, "2");
    assert.deepEqual(second.items[0], SAMPLE_ITEMS[1]);

    const tail = (await getJson(baseUrl, `/v1/items?after=${second.next_cursor}`)).body as ItemsEnvelope;
    assert.deepEqual(tail.items, []);
    assert.equal(tail.next_cursor, "2");
  });

  test("limit larger than the feed returns everything, never more", async () => {
    const env = (await getJson(baseUrl, "/v1/items?limit=500")).body as ItemsEnvelope;
    assert.equal(env.items.length, SAMPLE_ITEMS.length);
    assert.ok(env.items.length <= 500);
  });

  test("rejects malformed after/limit with 400", async () => {
    for (const path of [
      "/v1/items?after=abc",
      "/v1/items?after=-1",
      "/v1/items?after=1.5",
      "/v1/items?limit=x",
      "/v1/items?limit=2.5",
    ]) {
      const { status } = await getJson(baseUrl, path);
      assert.equal(status, 400, path);
    }
  });

  test("unknown paths return 404", async () => {
    const { status } = await getJson(baseUrl, "/v0/items");
    assert.equal(status, 404);
  });
});

describe("ingest daemon (bearer token)", () => {
  const TOKEN = "smoke-secret";
  let server: Server;
  let baseUrl: string;

  before(async () => {
    ({ server, baseUrl } = await startDaemon(TOKEN));
  });

  after(async () => {
    await stopDaemon(server);
  });

  test("rejects missing or wrong token, accepts the configured one", async () => {
    assert.equal((await getJson(baseUrl, "/v1/meta")).status, 401);
    assert.equal((await getJson(baseUrl, "/v1/meta", "wrong")).status, 401);
    const ok = await getJson(baseUrl, "/v1/items", TOKEN);
    assert.equal(ok.status, 200);
    assert.equal((ok.body as ItemsEnvelope).items.length, SAMPLE_ITEMS.length);
  });
});
