import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The console reuses the backend's pure domain code (types, rule engine,
// validation) so business rules are defined once.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@domain": fileURLToPath(new URL("../backend/functions/src/domain", import.meta.url)) },
  },
  server: { port: 5173 },
  build: { outDir: "dist", sourcemap: false },
});
