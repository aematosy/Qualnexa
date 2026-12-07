import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],

  server: {
    // Same address as FRONTEND_URL (links in emails, OAuth callbacks):
    // "localhost" alone may bind only to IPv6 (::1) on macOS.
    host: "127.0.0.1",
    port: 5173,

    proxy: {
      "/api": {
        target: "http://127.0.0.1:8080",
        changeOrigin: true,
      },
    },
  },
});

