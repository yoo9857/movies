// One way to ask a model from a script, with fallbacks across accounts.
//
//   CINEPIXO_MODELS="codex@/home/u/.codex-us,claude@/home/u/.claude-us,codex"
//
// Each entry is `codex` or `claude`, optionally `@<config dir>` (CODEX_HOME /
// CLAUDE_CONFIG_DIR). They are tried in order; the first that answers wins.
// Unset means plain `codex` with its default home — what write-posts used.
//
// Why this exists: the news lane wrote nothing from mid-September to
// 2026-11-30 because its one codex account was rate-limited and the error was
// swallowed (`stdio: "ignore"`), so the log only ever said "Command failed".
// Here every failed attempt keeps the last lines of its stderr in the error.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

interface Engine {
  kind: "codex" | "claude";
  home: string | null;
}

export function parseEngines(spec: string | undefined): Engine[] {
  const list = (spec ?? "codex").split(",").map((s) => s.trim()).filter(Boolean);
  return list.map((entry) => {
    const [kind, home] = entry.split("@");
    if (kind !== "codex" && kind !== "claude") throw new Error(`unknown model engine "${kind}"`);
    return { kind, home: home || null };
  });
}

const tail = (s: string) => s.trim().split("\n").slice(-3).join(" | ").slice(0, 300);

/**
 * Why a spawn produced no exit code. `status` is null when the process never
 * started (ENOENT: the binary is not on PATH) or was killed (timeout), and
 * "exit null" told nobody which — it hid a cron PATH problem on 2026-11-30.
 */
function failure(r: ReturnType<typeof spawnSync>): string {
  if (r.error) return `${(r.error as NodeJS.ErrnoException).code ?? "error"}: ${r.error.message}`;
  if (r.signal) return `killed by ${r.signal}`;
  return tail(`${r.stderr ?? ""}\n${r.stdout ?? ""}`) || `exit ${r.status}`;
}

function runOnce(engine: Engine, prompt: string, timeoutMs: number, search: boolean): string {
  if (engine.kind === "codex") {
    const dir = mkdtempSync(path.join(tmpdir(), "model-"));
    const out = path.join(dir, "answer.txt");
    try {
      const r = spawnSync(
        "codex",
        [...(search ? ["--search"] : []), "exec", "--skip-git-repo-check", "--output-last-message", out, "-"],
        {
          input: prompt,
          timeout: timeoutMs,
          maxBuffer: 16 * 1024 * 1024,
          cwd: dir,
          env: engine.home ? { ...process.env, CODEX_HOME: engine.home } : process.env,
          encoding: "utf8",
        },
      );
      if (r.status !== 0) throw new Error(failure(r));
      return readFileSync(out, "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const r = spawnSync("claude", ["-p", "--output-format", "text", ...(search ? ["--allowedTools", "WebSearch,WebFetch"] : [])], {
    input: prompt,
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    cwd: tmpdir(),
    env: engine.home ? { ...process.env, CLAUDE_CONFIG_DIR: engine.home } : process.env,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(failure(r));
  return r.stdout;
}

/** `search: true` gives the model live web search (codex `--search`). */
export function askModel(prompt: string, timeoutMs = 600_000, opts: { search?: boolean } = {}): string {
  const failures: string[] = [];
  for (const engine of parseEngines(process.env.CINEPIXO_MODELS)) {
    const label = `${engine.kind}${engine.home ? `@${path.basename(engine.home)}` : ""}`;
    try {
      return runOnce(engine, prompt, timeoutMs, opts.search ?? false);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message}`);
    }
  }
  throw new Error(`no model answered — ${failures.join(" ;; ")}`);
}
