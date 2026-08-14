import one from "./one.json";
import everforest from "./everforest.json";
import modus from "./modus.json";

export interface ThemeDef {
  id: string;
  name: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

export const themes: ThemeDef[] = [one, everforest, modus] as ThemeDef[];

export const defaultThemeId = "one";
