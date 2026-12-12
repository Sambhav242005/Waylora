import { execFile } from "node:child_process";
import { resolve } from "node:path";
import type { Connect, Plugin } from "vite";

/** Run fixed Waylore operations on the local workstation. */
export function waylorePlayer(): Plugin {
  const project = resolve(process.cwd(), "../..");
  const python = resolve(
    project,
    process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python",
  );
  let foregroundBusy = false;
  let forecasting: AbortController | undefined;
  const routes = ["/waylore/atlas", "/waylore/guide", "/waylore/continuous", "/waylore/world",
    "/waylore/world-audit", "/waylore/forecast"];
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const route = req.url?.split("?")[0];
    if (!route || !routes.includes(route)) return next();
    const op = route.slice("/waylore/".length);
    const guide = op === "guide";
    const world = op === "world";
    const forecast = op === "forecast";
    const foreground = guide || world;
    const post = foreground || forecast || op === "world-audit";
    const send = (status: number, data: string) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(data);
    };
    const fail = (status: number, error: string) => send(status, JSON.stringify({ error }));
    if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ||
      (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)
    ) {
      return fail(403, "The field guide runs locally.");
    }
    if (req.method !== (post ? "POST" : "GET")) return fail(405, "Unsupported method.");
    if (post && !req.headers["content-type"]?.startsWith("application/json"))
      return fail(415, "Expected JSON.");
    let body = "";
    if (post) {
      try {
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 16384) return fail(413, "Request is too long.");
        }
        const data = JSON.parse(body);
        if (guide && (typeof data?.question !== "string" || !data.question.trim() || data.question.length > 600))
          return fail(400, "Ask a question of up to 600 characters.");
        if (world && (typeof data?.description !== "string" || !data.description.trim() || data.description.length > 1800
          || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 999999999))
          return fail(400, "Enter a description and a whole-number seed from 0 to 999999999.");
        if (op === "world-audit" && (typeof data?.run !== "string" || !/^[0-9a-f]{32}$/.test(data.run)
          || typeof data.hash !== "string" || !/^[0-9a-f]{64}$/.test(data.hash)))
          return fail(400, "Invalid world receipt.");
      } catch {
        return fail(400, "Invalid question.");
      }
      if (((foreground || forecast) && foregroundBusy) || (forecast && forecasting))
        return fail(429, "The local model is working on another request.");
      if (foreground) {
        foregroundBusy = true;
        forecasting?.abort();
      }
      if (forecast) {
        const controller = new AbortController();
        forecasting = controller;
        res.once("close", () => {
          if (!res.writableEnded) controller.abort();
        });
      }
    }
    const worker = execFile(
      python,
      [resolve(project, "tools/player.py"), op],
      {
        cwd: project, timeout: forecast ? 18000 : 135000, signal: forecast ? forecasting?.signal : undefined,
        maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: "utf8",
      },
      (error, stdout, stderr) => {
        if (foreground) foregroundBusy = false;
        if (forecast) forecasting = undefined;
        if (res.destroyed) return;
        if (error && forecast) {
          return error.code === 2
            ? fail(400, "Invalid world conditions.")
            : fail(503, "The local forecast is unavailable. Seasonal simulation continues.");
        }
        if (error) {
          console.error("Waylore player:", stderr || error.message);
          return fail(
            503,
            guide
              ? "The local guide is unavailable. You can still follow the journal and visit towns."
              : world
                ? "The local model could not design a world. Check that Ollama is running with lfm3-vl:latest."
                : op === "world-audit"
                  ? "Could not record the generated world."
              : "Could not load the story. Check the novel, generated run and Python environment.",
          );
        }
        send(200, stdout);
      },
    );
    worker.stdin?.on("error", () => {});
    worker.stdin?.end(body);
  };
  return {
    name: "waylore-player",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
