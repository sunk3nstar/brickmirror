// 内置示例数据集：对应协议文档「完整示例」一节的两条条目——
// 第一条含全部可选字段、标签（字符串与对象混用）与透镜；第二条只有必填字段。

import type { EnvelopeItem } from "./protocol.js";

export const SAMPLE_PROVIDER = "arxiv";

export const SAMPLE_ITEMS: EnvelopeItem[] = [
  {
    external_id: "arXiv:2401.01234v2",
    title: "Attention Revisited: A Survey of Efficient Sequence Models",
    authors: "Vaswani, Ashish; Shazeer, Noam; Parmar, Niki",
    editors: "Doe, Jane",
    year: 2024,
    item_type: "journalArticle",
    container_title: "Journal of Efficient Machine Learning",
    volume: "12",
    issue: "3",
    pages: "1-15",
    doi: "10.1000/xyz123",
    isbn: "978-3-16-148410-0",
    url: "https://arxiv.org/abs/2401.01234",
    abstract: "We revisit the transformer architecture and survey efficient alternatives.",
    publisher: "Example Press",
    place: "Zurich",
    edition: "2",
    institution: "Example Institute",
    notes: "## 要点\n\n- 复现实验待办\n- 关注第 4 节的复杂度分析",
    tags: ["transformer", { name: "survey", color: "#4C99AF" }],
    lens: ["序列建模", "效率优化"],
  },
  {
    external_id: "arXiv:2401.09999",
    title: "A Minimal Entry",
  },
];
