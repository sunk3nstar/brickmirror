// 内存条目流：seq 单调递增的条目存储，实现协议第二章的游标语义。
// 示例进程重启后 seq 会重置——真实 daemon 必须把 seq 持久化（见 README）。

import type { EnvelopeItem } from "./protocol.js";

/** 缺省页大小：客户端未指定 limit（或指定非正数）时每页返回的条目数。 */
const DEFAULT_PAGE_SIZE = 100;
/** 服务端自身上限：单次响应最多返回的条目数（协议建议 ≤ 500）。 */
const HARD_LIMIT = 500;

export interface FeedEntry {
  /** 整数序列号，永久单调递增，从 1 开始。 */
  seq: number;
  item: EnvelopeItem;
}

export interface FeedPage {
  entries: FeedEntry[];
  /** 本响应最后一条的 seq；无新条目时等于请求中的 after。 */
  next_cursor: number;
}

export interface Feed {
  readonly provider: string;
  readonly name: string;
  append(item: EnvelopeItem): FeedEntry;
  scan(after: number, limit: number): FeedPage;
}

/** 请求 limit 非正数（含未指定）时取缺省页大小；绝不超过服务端硬上限。 */
function clampLimit(requested: number): number {
  if (requested <= 0) return DEFAULT_PAGE_SIZE;
  return Math.min(requested, HARD_LIMIT);
}

export function createFeed(provider: string, name: string, initial: EnvelopeItem[]): Feed {
  const entries: FeedEntry[] = initial.map((item, index) => ({ seq: index + 1, item }));
  let nextSeq = entries.length + 1;

  return {
    provider,
    name,
    append(item) {
      const entry: FeedEntry = { seq: nextSeq, item };
      nextSeq += 1;
      entries.push(entry);
      return entry;
    },
    scan(after, limit) {
      const page = entries.filter((entry) => entry.seq > after).slice(0, clampLimit(limit));
      const last = page[page.length - 1];
      return { entries: page, next_cursor: last ? last.seq : after };
    },
  };
}
