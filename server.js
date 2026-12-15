import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const PORT = Number(process.env.PORT) || 8000;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function serveStatic(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    res.end("Invalid URL");
    return;
  }
  if (pathname === "/") pathname = "/index.html";

  const filename = resolve(ROOT, `.${pathname}`);
  if (!filename.startsWith(`${ROOT}${sep}`) || !existsSync(filename)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const contentType = MIME_TYPES[extname(filename)];
  if (!contentType) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  res.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filename)
    .on("error", (error) => {
      console.error(`Could not serve ${filename}: ${error.message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    })
    .pipe(res);
}

const server = createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end();
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Deck browser running on http://localhost:${PORT}`);
});
