import { defineConfig } from "vite";

// 静的な index.html を Vite の入口に並べる。スタンザはブラウザで描かれるので、ビルド時の評価はない
const examples = ["sidebar", "keyed-list", "split-panes", "settings-dialog", "file-tree", "mixed-tabs", "split-editor", "doc-library", "rich-text", "panels", "animations", "tasks"];

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: Object.fromEntries([["index", "index.html"], ...examples.map(name => [name, `examples/${name}/index.html`])]),
    },
  },
});
