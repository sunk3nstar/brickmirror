import Alpine from "alpinejs";
import { Paper } from "../api";
import { asAlpine, listStore } from "../stores/list-store";

interface StatusBarState {
  // 来自 app 父作用域（组件嵌套于 body 的 app 数据内，经 Alpine 作用域链解析），
  // 故此处声明为可选，不在组件字面量中初始化
  selectedPaperId?: number | null;
  totalCount: number;
  selectedTitle: string | null;
}

// 底栏状态栏：图标按钮与明暗切换在 HTML 中直接调用 app 作用域方法，
// 这里仅提供中间区域的派生数据（选中标题 / 文献总数）。
Alpine.data("statusBar", function (): AlpineData<StatusBarState> {
  return asAlpine<StatusBarState>({
    get totalCount(): number {
      return listStore().papers.length;
    },

    get selectedTitle(): string | null {
      if (!this.selectedPaperId) return null;
      return (
        listStore().papers.find((p: Paper) => p.id === this.selectedPaperId)
          ?.title ?? null
      );
    },
  });
});
