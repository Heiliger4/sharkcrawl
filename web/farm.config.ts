import { defineConfig } from "@farmfe/core";

// Builds the web app into dist/, which the Node server (src/server.js) serves.
// `npm run dev` proxies /api and /v1 to the server on port 4100.
export default defineConfig({
  plugins: ["@farmfe/plugin-react"],
  compilation: {
    output: { path: "dist", publicPath: "/" },
  },
  server: {
    port: 9000,
    proxy: {
      "/api": { target: "http://127.0.0.1:4100", changeOrigin: true },
      "/v1": { target: "http://127.0.0.1:4100", changeOrigin: true },
    },
  },
});
