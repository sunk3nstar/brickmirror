declare module "alpinejs" {
  interface Alpine {
    start(): void;
    data<T>(name: string, callback: () => T): void;
    store<T = any>(name: string, value: T): void;
    store<T = any>(name: string): T;
  }

  const Alpine: Alpine;
  export default Alpine;
}

// Magic properties available inside Alpine component data callbacks
interface AlpineMagic {
  $el: HTMLElement;
  $root: HTMLElement & Record<string, any>;
  $refs: Record<string, HTMLElement>;
  $watch: (key: string, callback: (value: any, oldValue: any) => void) => void;
  $nextTick: (callback: () => void) => void;
  $dispatch: (name: string, detail?: any) => void;
  $store: Record<string, any>;
}

type AlpineData<T> = T & AlpineMagic;
