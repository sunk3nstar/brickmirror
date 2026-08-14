import Alpine from "alpinejs";
import { asAlpine } from "../stores/list-store";

interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectState {
  open: boolean;
  value: string;
  options: CustomSelectOption[];
  toggle(): void;
  close(): void;
  select(value: string): void;
  label(): string;
}

/**
 * 自绘下拉（M5）：替代原生 <select>，展开浮层可完全主题化。
 * 用法：
 *   <div x-data="customSelect({ options: [...] })"
 *        x-model="目标模型" x-modelable="value">…模板…</div>
 * x-modelable 实现与外部模型的双向绑定（Alpine v3.9+）。
 */
Alpine.data(
  "customSelect",
  function (
    props: { options?: CustomSelectOption[] } = {}
  ): AlpineData<CustomSelectState> {
    return asAlpine({
      open: false,
      value: "",
      options: props.options ?? [],

      toggle() {
        this.open = !this.open;
      },

      close() {
        this.open = false;
      },

      select(value: string) {
        this.value = value;
        this.open = false;
      },

      label(): string {
        const opt = this.options.find(
          (o: CustomSelectOption) => o.value === this.value
        );
        return opt ? opt.label : "";
      },
    });
  }
);
