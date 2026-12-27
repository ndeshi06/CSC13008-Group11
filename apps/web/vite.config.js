import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:3000";
const openapiPath = fileURLToPath(
  new URL("../../docs/api/openapi.json", import.meta.url),
);

const proxy = {
  "/api/v1": {
    target: apiProxyTarget,
    changeOrigin: true,
  },
};

function openapiDocs() {
  const serve = (req, res, next) => {
    if (req.url?.split("?")[0] !== "/docs/openapi.json") return next();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(readFileSync(openapiPath));
  };
  return {
    name: "cinema-openapi-docs",
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "docs/openapi.json",
        source: readFileSync(openapiPath),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), openapiDocs()],
  server: { proxy, strictPort: true },
  preview: { proxy, strictPort: true },
});
