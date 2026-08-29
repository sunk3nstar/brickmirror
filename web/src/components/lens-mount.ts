import Alpine from "alpinejs";
import { asAlpine } from "../stores/list-store";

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

    // 圆形镜片上的首字符（CJK 取首字，拉丁取首字母大写）
    lensInitial(name: string): string {
      const first = Array.from(name.trim())[0] ?? "?";
      return first.toUpperCase();
    },
  });
});
