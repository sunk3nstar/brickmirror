// 收录协议 v1 的信封类型（docs/ingest-protocol-v1.md 第一章）。
// 只声明协议定义的字段；条目上未出现的可选字段按「本地为空」处理。

export const PROTOCOL_VERSION = 1;

export interface EnvelopeTagObject {
  name: string;
  /** `#RRGGBB` 形式的十六进制颜色，可选。 */
  color?: string;
}

/** 标签元素：字符串（仅名称）或对象（名称 + 可选颜色），允许混用。 */
export type EnvelopeTag = string | EnvelopeTagObject;

/** 信封条目。只有 external_id 与 title 必填，其余全部可选。 */
export interface EnvelopeItem {
  external_id: string;
  title: string;
  authors?: string;
  editors?: string;
  year?: number;
  /** CSL 风格类型名，客户端缺省按 journalArticle 处理。 */
  item_type?: string;
  container_title?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  isbn?: string;
  url?: string;
  /** 注意 JSON 字段名就是 abstract。 */
  abstract?: string;
  publisher?: string;
  place?: string;
  edition?: string;
  institution?: string;
  notes?: string;
  tags?: EnvelopeTag[];
  lens?: string[];
}

/** 第一章收录信封：provider 无关，不含任何 HTTP 相关字段。 */
export interface Envelope {
  protocol_version: number;
  provider: string;
  items: EnvelopeItem[];
}

/** 第二章 /v1/items 响应 = 信封 + next_cursor（最后一条的 seq，字符串形式）。 */
export interface ItemsEnvelope extends Envelope {
  next_cursor: string;
}

/** 第二章 /v1/meta 响应。 */
export interface MetaResponse {
  protocol_version: number;
  provider: string;
  name: string;
  /** RFC 3339 服务端时间，可选。 */
  server_time?: string;
}
