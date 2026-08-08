import { spawn } from "node:child_process";
import type { Config } from "../config.js";

const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/(authorization\s*[:=]\s*bearer\s+)[^\s,;"']+/gi, "$1<redacted>"],
  [/(bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1<redacted>"],
  [/(\b(?:api[-_ ]?key|token|secret|password)\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1<redacted>"],
  [/(api[-_ ]?key|token|secret|password)(\s*[:=]\s*)["']?[^\s,;"'}]+/gi, "$1$2<redacted>"],
  [/("(?:api[-_]?key|token|secret|password)"\s*:\s*")[^"]+/gi, "$1<redacted>"],
];

export function redactSecrets(value: string): string {
  return SECRET_PATTERNS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

export async function captureLogs(config: Config, requestedSeconds = 5): Promise<{
  seconds: number;
  output: string;
  truncated: boolean;
}> {
  const seconds = Math.min(Math.max(Math.trunc(requestedSeconds), 1), config.logCaptureMaxSeconds);
  const maxBytes = 256 * 1024;
  let output = "";
  let truncated = false;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(config.lmsPath, ["log", "stream"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let settled = false;
    const append = (chunk: Buffer): void => {
      if (output.length >= maxBytes) {
        truncated = true;
        return;
      }
      output += chunk.toString("utf8", 0, Math.max(0, maxBytes - output.length));
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.once("close", () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve();
      }
    });
    const timer = setTimeout(() => {
      if (settled) return;
      child.kill("SIGTERM");
      const killTimer = setTimeout(() => child.kill("SIGKILL"), 1_000);
      killTimer.unref();
      setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve();
        }
      }, 1_200).unref();
    }, seconds * 1_000);
  });

  return { seconds, output: redactSecrets(output), truncated };
}
