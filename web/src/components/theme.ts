import { defaultThemeId, themes } from "../themes";
import type { ThemeDef } from "../themes";
import { asAlpine } from "../stores/list-store";

export interface ThemeState {
  isDark: boolean;
  themeId: string;
  themes: ThemeDef[];
  loadTheme(): void;
  toggleTheme(): void;
  setTheme(id: string): void;
  applyTheme(): void;
}

export function themeState() {
  return asAlpine({
    isDark: false,
    themeId: defaultThemeId,
    themes,

    loadTheme() {
      const savedTheme = localStorage.getItem("brickmirror-theme");
      const savedMode = localStorage.getItem("brickmirror-theme-mode");

      if (savedTheme === "light" || savedTheme === "dark") {
        // 迁移旧版语义：brickmirror-theme 曾存 "light" | "dark"
        this.isDark = savedTheme === "dark";
        this.themeId = defaultThemeId;
        localStorage.setItem("brickmirror-theme-mode", savedTheme);
        localStorage.setItem("brickmirror-theme", defaultThemeId);
      } else {
        this.themeId =
          savedTheme && this.themes.some((t: ThemeDef) => t.id === savedTheme)
            ? savedTheme
            : defaultThemeId;
        this.isDark =
          savedMode === "dark" ||
          (!savedMode &&
            window.matchMedia("(prefers-color-scheme: dark)").matches);
      }

      this.applyTheme();
    },

    toggleTheme() {
      this.isDark = !this.isDark;
      localStorage.setItem(
        "brickmirror-theme-mode",
        this.isDark ? "dark" : "light"
      );
      this.applyTheme();
    },

    setTheme(id: string) {
      if (!this.themes.some((t: ThemeDef) => t.id === id)) return;
      this.themeId = id;
      localStorage.setItem("brickmirror-theme", id);
      this.applyTheme();
    },

    applyTheme() {
      const theme: ThemeDef =
        this.themes.find((t: ThemeDef) => t.id === this.themeId) ??
        this.themes[0];
      const palette: Record<string, string> = this.isDark
        ? theme.dark
        : theme.light;
      const root = document.documentElement;

      for (const [key, value] of Object.entries(palette)) {
        root.style.setProperty(`--brickmirror-${key}`, value);
      }
      root.classList.toggle("dark", this.isDark);
      root.dataset.theme = theme.id;
    },
  });
}
