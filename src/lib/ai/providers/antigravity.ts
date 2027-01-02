import "server-only";

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { AiError } from "../errors";
import { BaseProvider, withJsonSchema, type ChatAnswer, type ChatCall } from "../provider";

const FALLBACK_AGY_MODELS = [
  "gemini-2.5-pro",
  "gemini-2.5-flash",
  "claude-sonnet-4-5",
] as const;

/** Resolves the `agy` CLI executable path from custom override, PATH, or default Windows install location. */
export function resolveAgyBinary(customPath?: string | null): string {
  const trimmed = customPath?.trim();
  if (trimmed) return trimmed;

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    const candidate = path.join(localAppData, "agy", "bin", "agy.exe");
    if (existsSync(candidate)) return candidate;
    return "agy.exe";
  }

  const unixCandidate = path.join(os.homedir(), ".local", "bin", "agy");
  if (existsSync(unixCandidate)) return unixCandidate;
  return "agy";
}

/** Extracts text from `agy -p --output-format json` stdout (handling both JSON envelopes and plain text). */
export function extractAgyOutputText(stdout: string): string {
  const raw = stdout.trim();
  if (!raw) return "";

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") return parsed.trim();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      // Unwrap standard CLI `--output-format json` envelopes (`result` / `response`),
      // while preserving direct structured JSON schema payloads (e.g. `{ outcome, text }`).
      for (const key of ["result", "response"]) {
        const val = obj[key];
        if (typeof val === "string" && val.trim()) return val.trim();
        if (val && typeof val === "object") return JSON.stringify(val);
      }
      return raw;
    }
  } catch {
    // Plain text fallback
  }
  return raw;
}

/** Parses model identifiers from `agy models` stdout. */
export function parseAgyModelsOutput(stdout: string): string[] {
  const models: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^fetching|^available|^model\b|^[-=]+$|^error:/i.test(trimmed)) continue;
    const token = trimmed.replace(/^[*•-]\s*/, "").split(/\s+/)[0]?.trim();
    if (token && /^[a-z0-9][a-z0-9._:/-]{1,80}$/i.test(token)) {
      models.push(token);
    }
  }
  return [...new Set(models)];
}

/**
 * Runs headless `agy -p` using the user's signed-in local Antigravity CLI account.
 * Safe & clean: uses `--sandbox`, `--disable-slash-commands`, stdin prompt delivery
 * (no shell, no Windows arg-length limits), and optional `--json-schema` for structured output.
 */
export class AntigravityCliProvider extends BaseProvider {
  readonly kind = "ANTIGRAVITY" as const;
  private readonly cliPath: string;

  constructor(cliPath: string, model: string | null, timeoutMs: number) {
    super(model, timeoutMs);
    this.cliPath = cliPath.trim();
  }

  protected override acceptsTemperature(): boolean {
    return false;
  }

  protected override async fetchModels(signal: AbortSignal): Promise<string[]> {
    const binary = resolveAgyBinary(this.cliPath);
    try {
      const { stdout, stderr, code } = await runAgyProcess(binary, ["models"], null, signal);
      const combined = `${stderr}\n${stdout}`;
      if (/please sign in|not logged in|unauthorized|login/i.test(combined)) {
        return [...FALLBACK_AGY_MODELS];
      }
      if (code === 0) {
        const parsed = parseAgyModelsOutput(stdout);
        if (parsed.length > 0) return parsed;
      }
    } catch {
      // Return fallback list if binary is missing or offline so Settings UI stays usable.
    }
    return [...FALLBACK_AGY_MODELS];
  }

  protected override async chat(call: ChatCall): Promise<ChatAnswer> {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "almanac-agy-"));
    const binary = resolveAgyBinary(this.cliPath);

    try {
      const system = call.json ? withJsonSchema(call.system, call.json.schema) : call.system;
      const transcript = call.messages
        .map((m) => `${m.role === "user" ? "User" : "Assistant"}:\n${m.content}`)
        .join("\n\n");

      const prompt = [
        "You are answering a single direct completion request for a local desktop app. Do not run shell commands or inspect files. Respond with ONLY the requested answer.",
        "",
        "System instructions:",
        system,
        "",
        transcript,
      ].join("\n");

      const args = ["--output-format", "json", "--sandbox", "--disable-slash-commands"];

      if (call.model.trim()) {
        args.push("--model", call.model.trim());
      }
      if (call.effort) {
        args.push("--effort", call.effort);
      }
      if (call.json) {
        const schemaPath = path.join(tmpDir, "schema.json");
        await writeFile(schemaPath, JSON.stringify(call.json.schema), "utf8");
        args.push("--json-schema", schemaPath);
      }

      // `agy`'s `-p`/`--print` flag takes the prompt as its argument (`--print=<prompt>`).
      // Passing `--print=...` with `shell: false` avoids flag-value ambiguity (`-p --output-format`)
      // and stays well within Windows' 32,767-char CreateProcess limit; oversized prompts go via stdin.
      let stdinPayload: string | null = null;
      if (prompt.length <= 24_000) {
        args.push(`--print=${prompt}`);
      } else {
        args.push("--print=Follow the full prompt provided on standard input.");
        stdinPayload = prompt;
      }

      const { stdout, stderr, code } = await runAgyProcess(binary, args, stdinPayload, call.signal);
      const combined = `${stderr}\n${stdout}`.trim();

      if (/authentication required|please sign in|not logged in|unauthorized|run `agy login`/i.test(combined)) {
        throw AiError.config("Antigravity CLI (`agy`) is not signed in. Run `agy login` in your terminal first.");
      }

      const text = extractAgyOutputText(stdout);

      if (code !== 0 && !text) {
        const detail = combined.slice(0, 500);
        if (/ENOENT|not recognized/i.test(detail)) {
          throw new AiError("unreachable", "Antigravity CLI (`agy`) was not found. Install it or set its path in Settings → AI provider.", detail);
        }
        throw new AiError("provider", detail || `Antigravity CLI exited with code ${code}.`, detail);
      }

      if (!text) {
        throw new AiError("provider", "Antigravity CLI returned an empty response.", stderr.slice(0, 300));
      }

      return { text, cutOff: false };
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function runAgyProcess(
  binary: string,
  args: string[],
  stdinText: string | null,
  signal: AbortSignal,
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(/*turbopackIgnore: true*/ binary, args, {
      cwd: os.tmpdir(),
      env: {
        ...process.env,
        NO_COLOR: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (err: Error | null, result?: { stdout: string; stderr: string; code: number | null }) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(result!);
    };

    const onAbort = () => {
      try {
        child.kill();
      } catch {
        // Ignore
      }
      finish(new Error("Antigravity CLI aborted"));
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (stdout.length < 512_000) stdout += chunk;
      if (/authentication required\./i.test(stdout)) {
        try {
          child.kill();
        } catch {
          // Ignore
        }
      }
    });
    child.stderr.on("data", (chunk: string) => {
      if (stderr.length < 128_000) stderr += chunk;
      if (/authentication required\./i.test(stderr)) {
        try {
          child.kill();
        } catch {
          // Ignore
        }
      }
    });

    child.on("error", (err) => {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        finish(
          new AiError(
            "unreachable",
            "Antigravity CLI (`agy`) was not found. Install it or set its executable path in Settings → AI provider.",
            err.message,
          ),
        );
        return;
      }
      finish(err);
    });

    child.on("close", (code) => {
      finish(null, { stdout, stderr, code });
    });

    if (stdinText !== null) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}
