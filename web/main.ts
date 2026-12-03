import Alpine from "alpinejs";

import "./src/stores/list-store";
import "./src/components/app";
import "./src/components/paper-list";
import "./src/components/paper-form";
import "./src/components/paper-relations";
import "./src/components/filter-status";
import "./src/components/filter-tags";
import "./src/components/tag-manager";
import "./src/components/lens-mount";
import "./src/components/lens-manager";
import "./src/components/export-panel";
import "./src/components/import-panel";
import "./src/components/zotero-import";
import "./src/components/ingest-center";
import "./src/components/note-panel";
import "./src/components/term-library";
import "./src/components/term-editor";
import "./src/components/term-picker";
import "./src/components/graph-view";
import "./src/components/status-bar";
import "./src/components/custom-select";
import "./src/components/toasts";

declare global {
  interface Window {
    Alpine: typeof Alpine;
  }
}

window.Alpine = Alpine;
Alpine.start();
