import Alpine from "alpinejs";
import { select, Selection } from "d3-selection";
import { drag, D3DragEvent } from "d3-drag";
import { zoom, zoomIdentity, ZoomBehavior, ZoomTransform } from "d3-zoom";
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  Simulation,
  SimulationLinkDatum,
  SimulationNodeDatum,
} from "d3-force";
import { api, Paper, PaperRelation } from "../api";
import { asAlpine, listStore, toast } from "../stores/list-store";

interface GraphViewState {
  // 来自 app 父作用域（组件嵌套于 body 的 app 数据内，经 Alpine 作用域链解析）
  mainView?: "list" | "graph";
  init(): void;
  enterGraph(): void;
  leaveGraph(): void;
  rebuild(): Promise<void>;
}

interface GraphNode extends SimulationNodeDatum {
  id: number;
  title: string;
  read_status: number;
}

interface GraphEdge extends SimulationLinkDatum<GraphNode> {
  id: number;
  label: string;
  directed: boolean;
}

const NODE_R = 10;
// 单击/双击区分（同 paper-list）：浏览器双击会先触发两次 click
const CLICK_DELAY = 250;

// d3 simulation / zoom / 选择集实例不得进入 Alpine 响应式代理（同 CodeMirror 先例），
// 图谱全局只有一个，放模块级变量管理生命周期。
let simulation: Simulation<GraphNode, GraphEdge> | null = null;
let zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> | null = null;
let resizeObserver: ResizeObserver | null = null;
let svgSel: Selection<SVGSVGElement, unknown, null, undefined> | null = null;
let viewportSel: Selection<SVGGElement, unknown, null, undefined> | null = null;
let edgeSel: Selection<SVGLineElement, GraphEdge, SVGGElement, unknown> | null =
  null;
let nodeSel: Selection<SVGGElement, GraphNode, SVGGElement, unknown> | null =
  null;
let currentTransform: ZoomTransform = zoomIdentity;
let selectedId: number | null = null;
let hoverId: number | null = null;
let clickTimer: ReturnType<typeof setTimeout> | null = null;
let dragMoved = false;
// 是否处于图谱视图：rebuild 含 await，期间视图可能已切走，用此标志丢弃过期结果
let graphActive = false;

// 阅读状态配色与卡片左缘边注语义一致：未读=muted 淡点 / 在读=accent / 已读=success
function nodeFill(status: number): string {
  return (
    [
      "var(--brickmirror-muted)",
      "var(--brickmirror-accent)",
      "var(--brickmirror-success)",
    ][status] ?? "var(--brickmirror-muted)"
  );
}

function nodeFillOpacity(status: number): number {
  return status === 0 ? 0.45 : 1;
}

function edgeLabel(rel: PaperRelation): string {
  if (rel.relation_type === "cites") return "引用";
  return rel.display_name ?? "相关";
}

// SVG 结构只建一次：defs(箭头 marker) + viewport(平移缩放层) + 边层 + 节点层
function ensureSvg(host: HTMLElement) {
  if (svgSel) return;

  svgSel = select(host)
    .append("svg")
    .attr("width", "100%")
    .attr("height", "100%")
    .style("display", "block")
    .style("cursor", "grab");

  const marker = svgSel
    .append("defs")
    .append("marker")
    .attr("id", "brickmirror-graph-arrow")
    .attr("viewBox", "0 -5 10 10")
    .attr("refX", 10)
    .attr("refY", 0)
    .attr("markerWidth", 7)
    .attr("markerHeight", 7)
    .attr("orient", "auto");
  marker
    .append("path")
    .attr("d", "M0,-5L10,0L0,5")
    .attr("fill", "var(--brickmirror-muted)");

  viewportSel = svgSel.append("g").attr("class", "viewport");
  viewportSel.append("g").attr("class", "edges");
  viewportSel.append("g").attr("class", "nodes");

  zoomBehavior = zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.2, 4])
    .on("zoom", (event) => {
      currentTransform = event.transform as ZoomTransform;
      viewportSel?.attr("transform", String(event.transform));
    });
  svgSel.call(zoomBehavior);
  // 节点的双击用于打开编辑弹窗，禁用 d3-zoom 默认的双击放大
  svgSel.on("dblclick.zoom", null);
}

// 主栏尺寸变化（侧栏折叠 / 右栏拖拽 / 窗口 resize）：保持缩放比例，重居中
function recenter(host: HTMLElement) {
  if (!svgSel || !zoomBehavior) return;
  const rect = host.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  svgSel.call(
    zoomBehavior.transform,
    zoomIdentity
      .translate(rect.width / 2, rect.height / 2)
      .scale(currentTransform.k)
  );
}

function applyEmphasis() {
  if (!nodeSel || !edgeSel) return;
  const neighbors = new Set<number>();
  if (hoverId !== null) {
    neighbors.add(hoverId);
    edgeSel.each((d) => {
      const s = (d.source as GraphNode).id;
      const t = (d.target as GraphNode).id;
      if (s === hoverId) neighbors.add(t);
      if (t === hoverId) neighbors.add(s);
    });
  }
  nodeSel.attr("opacity", (d) =>
    hoverId === null || neighbors.has(d.id) ? 1 : 0.15
  );
  nodeSel
    .select("circle")
    .attr("stroke", (d) =>
      d.id === selectedId ? "var(--brickmirror-accent)" : "none"
    )
    .attr("stroke-width", 2.5);
  edgeSel
    .attr("opacity", (d) => {
      if (hoverId === null) return 1;
      const s = (d.source as GraphNode).id;
      const t = (d.target as GraphNode).id;
      return s === hoverId || t === hoverId ? 1 : 0.08;
    })
    .attr("stroke", (d) => {
      if (hoverId === null) return "var(--brickmirror-muted)";
      const s = (d.source as GraphNode).id;
      const t = (d.target as GraphNode).id;
      return s === hoverId || t === hoverId
        ? "var(--brickmirror-accent)"
        : "var(--brickmirror-muted)";
    });
}

function ticked() {
  if (!edgeSel || !nodeSel) return;
  edgeSel
    .attr("x1", (d) => (d.source as GraphNode).x ?? 0)
    .attr("y1", (d) => (d.source as GraphNode).y ?? 0)
    .attr("x2", (d) => {
      const s = d.source as GraphNode;
      const t = d.target as GraphNode;
      if (!d.directed) return t.x ?? 0;
      // 有向边在目标端留出节点半径，避免箭头压住节点
      const dx = (t.x ?? 0) - (s.x ?? 0);
      const dy = (t.y ?? 0) - (s.y ?? 0);
      const len = Math.hypot(dx, dy) || 1;
      return (t.x ?? 0) - (dx / len) * (NODE_R + 2);
    })
    .attr("y2", (d) => {
      const s = d.source as GraphNode;
      const t = d.target as GraphNode;
      if (!d.directed) return t.y ?? 0;
      const dx = (t.x ?? 0) - (s.x ?? 0);
      const dy = (t.y ?? 0) - (s.y ?? 0);
      const len = Math.hypot(dx, dy) || 1;
      return (t.y ?? 0) - (dy / len) * (NODE_R + 2);
    });
  nodeSel.attr(
    "transform",
    (d) => `translate(${d.x ?? 0},${d.y ?? 0})`
  );
}

Alpine.data("graphView", function (): AlpineData<GraphViewState> {
  return asAlpine({
    init() {
      // 进入 / 离开图谱视图（mainView 来自 app 父作用域）
      this.$watch(
        () => this.mainView,
        (value: string) => {
          if (value === "graph") {
            this.$nextTick(() => this.enterGraph());
          } else {
            this.leaveGraph();
          }
        }
      );
      // 搜索 / 筛选 / 导入 / 保存后列表数据变化：图谱视图内重建
      this.$watch(
        () => listStore().papers,
        () => {
          if (this.mainView === "graph") void this.rebuild();
        }
      );
      // 外部选中（列表卡片、删除后清空等）同步图谱内选中高亮
      window.addEventListener("brickmirror:paper-selected", (e: Event) => {
        selectedId = (e as CustomEvent).detail as number | null;
        applyEmphasis();
      });
    },

    enterGraph() {
      const host = this.$refs.graphHost as HTMLElement | undefined;
      if (!host) return;
      graphActive = true;
      ensureSvg(host);
      recenter(host);
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(() => recenter(host));
      resizeObserver.observe(host);
      void this.rebuild();
    },

    leaveGraph() {
      graphActive = false;
      simulation?.stop();
      resizeObserver?.disconnect();
      resizeObserver = null;
      hoverId = null;
      if (clickTimer !== null) {
        clearTimeout(clickTimer);
        clickTimer = null;
      }
    },

    async rebuild() {
      if (!viewportSel) return;
      // 节点 = 当前筛选结果；固定种子初始布局：按 id 排序等距圆周
      const papers = [...listStore().papers].sort(
        (a: Paper, b: Paper) => a.id - b.id
      );
      const nodeIds = new Set(papers.map((p) => p.id));
      const n = papers.length;
      const ringRadius = Math.max(90, n * 16);
      const nodes: GraphNode[] = papers.map((p, i) => {
        const angle = (2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2;
        return {
          id: p.id,
          title: p.title,
          read_status: p.read_status,
          x: Math.cos(angle) * ringRadius,
          y: Math.sin(angle) * ringRadius,
        };
      });

      let edges: GraphEdge[] = [];
      try {
        const relations = await api.listAllRelations();
        edges = relations
          .filter(
            (r) => nodeIds.has(r.source_paper_id) && nodeIds.has(r.target_paper_id)
          )
          .map((r) => ({
            id: r.id,
            source: r.source_paper_id,
            target: r.target_paper_id,
            label: edgeLabel(r),
            directed: r.is_directed,
          }));
      } catch (e) {
        toast("加载文献关系失败：" + e, "error");
      }

      // await 期间已切回列表：丢弃本次重建，不重启模拟
      if (!graphActive) return;

      simulation?.stop();

      edgeSel = viewportSel
        .select<SVGGElement>("g.edges")
        .selectAll<SVGLineElement, GraphEdge>("line")
        .data(edges, (d) => d.id)
        .join("line")
        .attr("stroke", "var(--brickmirror-muted)")
        .attr("stroke-opacity", 0.4)
        .attr("stroke-width", 1)
        .attr("marker-end", (d) =>
          d.directed ? "url(#brickmirror-graph-arrow)" : null
        );
      edgeSel.select("title").remove();
      edgeSel.append("title").text((d) => d.label);

      const dragBehavior = drag<SVGGElement, GraphNode>()
        .on(
          "start",
          (event: D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
            dragMoved = false;
            if (!event.active) simulation?.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          }
        )
        .on(
          "drag",
          (event: D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
            dragMoved = true;
            d.fx = event.x;
            d.fy = event.y;
          }
        )
        .on(
          "end",
          (event: D3DragEvent<SVGGElement, GraphNode, GraphNode>, d) => {
            if (!event.active) simulation?.alphaTarget(0);
            // 保留 fx/fy：节点钉住，力导向仍作用于其他节点（不持久化）
            d.fx = d.x;
            d.fy = d.y;
          }
        );

      nodeSel = viewportSel
        .select<SVGGElement>("g.nodes")
        .selectAll<SVGGElement, GraphNode>("g.node")
        .data(nodes, (d) => d.id)
        .join("g")
        .attr("class", "node")
        .style("cursor", "pointer");
      nodeSel.select("circle").remove();
      nodeSel.select("title").remove();
      nodeSel
        .append("circle")
        .attr("r", NODE_R)
        .attr("fill", (d) => nodeFill(d.read_status))
        .attr("fill-opacity", (d) => nodeFillOpacity(d.read_status));
      nodeSel.append("title").text((d) => d.title);

      nodeSel
        .call(dragBehavior)
        .on("click", (event: MouseEvent, d) => {
          if (dragMoved) {
            dragMoved = false;
            return;
          }
          event.stopPropagation();
          if (clickTimer !== null) {
            // 双击的第二次 click：取消待执行的单击选中
            clearTimeout(clickTimer);
            clickTimer = null;
            return;
          }
          clickTimer = setTimeout(() => {
            clickTimer = null;
            window.dispatchEvent(
              new CustomEvent("brickmirror:select-paper", { detail: d.id })
            );
          }, CLICK_DELAY);
        })
        .on("dblclick", (event: MouseEvent, d) => {
          event.stopPropagation();
          if (clickTimer !== null) {
            clearTimeout(clickTimer);
            clickTimer = null;
          }
          window.dispatchEvent(
            new CustomEvent("brickmirror:graph-open-paper", { detail: d.id })
          );
        })
        .on("mouseenter", (_event: MouseEvent, d) => {
          hoverId = d.id;
          applyEmphasis();
        })
        .on("mouseleave", () => {
          hoverId = null;
          applyEmphasis();
        });

      applyEmphasis();

      // 力导向参数固定一套默认值，不提供调节面板
      simulation = forceSimulation<GraphNode>(nodes)
        .force(
          "link",
          forceLink<GraphNode, GraphEdge>(edges)
            .id((d) => d.id)
            .distance(110)
        )
        .force("charge", forceManyBody().strength(-260))
        .force("x", forceX(0).strength(0.06))
        .force("y", forceY(0).strength(0.06))
        .force("collide", forceCollide(NODE_R + 6))
        .on("tick", ticked);
    },
  });
});
