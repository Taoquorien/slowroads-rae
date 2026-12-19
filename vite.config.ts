import type { Connect, Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * `/privacy` is the privacy page's directory. A static host answers that
 * address with the directory's index; the dev and preview servers would
 * otherwise fall back to the game page, so they redirect to `/privacy/` as a
 * static host does.
 */
const privacyRedirect: Connect.NextHandleFunction = (req, res, next) => {
  // The project does not install Node's type definitions, so the request's
  // address is read through a local type.
  const url = (req as unknown as { url?: string }).url;
  if (url === "/privacy") {
    res.writeHead(301, { Location: "/privacy/" });
    res.end();
  } else {
    next();
  }
};

function privacyDirectory(): Plugin {
  return {
    name: "privacy-directory",
    configureServer(server) {
      server.middlewares.use(privacyRedirect);
    },
    configurePreviewServer(server) {
      server.middlewares.use(privacyRedirect);
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [privacyDirectory()],
  server: { host: "127.0.0.1", port: 5173 },
  test: { setupFiles: ["./tests/setup.ts"] },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      // Two pages: the game and the privacy page (`/privacy`).
      input: { main: "index.html", privacy: "privacy/index.html" },
      output: {
        manualChunks: { three: ["three"] },
      },
    },
  },
});
