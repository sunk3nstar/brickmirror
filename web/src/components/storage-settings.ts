import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import type { DataDirCheck, StorageInfo } from "../api";
import { asAlpine } from "../stores/list-store";

export interface StorageSettingsState {
  storageInfo: StorageInfo | null;
  migrateOnSwitch: boolean;
  storageWarning: string | null;
  storageWarningOpen: boolean;
  loadStorageInfo(): Promise<void>;
  pickDataDir(): Promise<void>;
  resetDataDir(): Promise<void>;
  openDataDir(): Promise<void>;
  dismissStorageWarning(): void;
  goStorageSettings(): void;
  // 宿主组件（app.ts）提供的成员
  settingsTab: string;
  settingsTabs: { id: string }[];
  openModal(name: string): void;
  toast(message: string, type?: "info" | "error"): void;
}

// 切换确认文案决策：目标已有合法库 → 直接使用；迁移开关开 → 迁移；否则 → 新建空库
function confirmDataDirSwitch(
  check: DataDirCheck,
  selected: string,
  migrateOnSwitch: boolean
): boolean {
  if (check.has_db && check.db_valid) {
    return confirm(
      "目标位置已存在数据库，切换后将直接使用它（不会覆盖任何文件）。\n\n" +
        selected +
        "\n\n重启应用后生效。确认更改？"
    );
  }
  if (migrateOnSwitch) {
    return confirm(
      "将把现有数据迁移到新目录（原目录文件保留）。\n\n" +
        selected +
        "\n\n重启应用后生效。确认更改？"
    );
  }
  return confirm(
    "将在新目录创建空数据库（不迁移现有数据）。\n\n" +
      selected +
      "\n\n重启应用后生效。确认更改？"
  );
}

export function storageSettingsState() {
  return asAlpine({
    storageInfo: null as StorageInfo | null,
    migrateOnSwitch: true,
    storageWarning: null as string | null,
    storageWarningOpen: false,

    async loadStorageInfo() {
      try {
        this.storageInfo = await api.getStorageInfo();
      } catch {}
    },

    async pickDataDir() {
      try {
        const selected = await open({
          directory: true,
          title: "选择数据目录",
          multiple: false,
        });
        if (!selected || typeof selected !== "string") return;

        const check = await api.checkDataDir(selected);
        if (check.same_as_current) {
          this.toast("新目录与当前数据目录相同，无需更改", "error");
          return;
        }
        if (!check.creatable) {
          this.toast("目录不可创建或不可写", "error");
          return;
        }

        if (!confirmDataDirSwitch(check, selected, this.migrateOnSwitch)) {
          return;
        }

        await api.setDataDir(selected, this.migrateOnSwitch && !check.has_db);
        this.toast("数据目录已更新，重启应用后生效", "info");
        await this.loadStorageInfo();
      } catch (e) {
        this.toast("更改数据目录失败：" + e, "error");
      }
    },

    async resetDataDir() {
      try {
        await api.setDataDir(null, false);
        this.toast("已恢复默认数据目录，重启应用后生效", "info");
        await this.loadStorageInfo();
      } catch (e) {
        this.toast("恢复默认失败：" + e, "error");
      }
    },

    async openDataDir() {
      try {
        await api.openDataDir();
      } catch (e) {
        this.toast("打开数据目录失败：" + e, "error");
      }
    },

    dismissStorageWarning() {
      this.storageWarningOpen = false;
    },

    goStorageSettings() {
      this.storageWarningOpen = false;
      this.openModal("settings");
      const storageTab = this.settingsTabs.find(
        (t: { id: string }) => t.id === "storage"
      );
      this.settingsTab =
        storageTab?.id ?? this.settingsTabs[0]?.id ?? "appearance";
      void this.loadStorageInfo();
    },
  });
}
