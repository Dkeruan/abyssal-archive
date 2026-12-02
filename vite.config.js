import { defineConfig } from "vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    assetsInlineLimit: 4096,
    rollupOptions: {
      input: {
        main: resolve(projectRoot, "index.html"),
        projects: resolve(projectRoot, "projects/index.html"),
        blogs: resolve(projectRoot, "blogs/index.html"),
        flightTrackerArticle: resolve(projectRoot, "blogs/flight-path-tracking/index.html"),
        fringeAtlasArticle: resolve(projectRoot, "blogs/fringe-atlas/index.html"),
        flightTrackerDemo: resolve(projectRoot, "blogs/flight-path-tracking/dashboard/index.html"),
      },
    },
  },
});
