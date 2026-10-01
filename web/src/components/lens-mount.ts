import Alpine from "alpinejs";
import { asAlpine } from "../stores/list-store";
import { lensInitial } from "../utils";

// 标题栏“透镜挂载”：pill + 透镜托盘（dropdown）。
// 透镜数据与切换逻辑在 app 父作用域（lenses / activeLensId / setActiveLens /
// activeLensName / activeLensColor），这里只管理托盘开合与展示辅助。
interface LensMountState {
  open: boolean;
  toggle(): void;
  close(): void;
  lensInitial(name: string): string;
}

Alpine.data("lensMount", function (): AlpineData<LensMountState> {
  return asAlpine({
    open: false,

    toggle() {
      this.open = !this.open;
    },

    close() {
      this.open = false;
    },

    // 模板入口（index.html x-text 直接调用）：委托给共享的 lensInitial
    lensInitial(name: string): string {
      return lensInitial(name);
    },
  });
});
