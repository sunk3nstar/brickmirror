import Alpine from "alpinejs";
import { asAlpine } from "../stores/list-store";

interface ToastItem {
  id: number;
  message: string;
  type: string;
  visible: boolean;
}

interface ToastsState {
  items: ToastItem[];
  add(event: CustomEvent): void;
}

Alpine.data("toasts", function (): AlpineData<ToastsState> {
  return asAlpine({
    items: [] as ToastItem[],

    add(event: CustomEvent) {
      const detail = event.detail;
      const id = Date.now() + Math.random();
      const toast = {
        id,
        message: detail.message,
        type: detail.type || "info",
        visible: true,
      };
      this.items.push(toast);
      setTimeout(() => {
        toast.visible = false;
        setTimeout(() => {
          this.items = this.items.filter((t: ToastItem) => t.id !== id);
        }, 300);
      }, 3000);
    },
  });
});
