import one from "./one.json";
import solarized from "./solarized.json";
import modus from "./modus.json";

export interface ThemeDef {
  id: string;
  name: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

export const themes: ThemeDef[] = [one, solarized, modus] as ThemeDef[];

export const defaultThemeId = "one";
