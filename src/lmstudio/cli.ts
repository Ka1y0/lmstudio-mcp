import { spawn } from "node:child_process";
import type { Config } from "../config.js";
import { redactSecrets } from "./logs.js";
import type { CliResult } from "./types.js";

export function buildLmsArgs(operation: "status" | "list" | "loaded" | "load" | "unload", values: {
  model?: string;
  identifier?: string;
  contextLength?: number;
  estimateOnly?: boolean;
} = {}): string[] {
  switch (operation) {
    case "status": return ["server", "status", "--json", "--quiet"];
    case "list": return ["ls", "--json"];
    case "loaded": return ["ps", "--json"];
    case "load": {
      if (!values.model) throw new Error("A model key is required for load");
      const args = ["load", values.model];
      if (values.contextLength !== undefined) args.push("--context-length", String(values.contextLength));
      if (values.identifier) args.push("--identifier", values.identifier);
      if (values.estimateOnly) args.push("--estimate-only");
      args.push("--yes");
      return args;
    }
    case "unload": {
      if (!values.identifier) throw new Error("An explicit identifier is required for unload");
      return ["unload", values.identifier];
    }
  }
}

export async function runLms(config: Config, args: readonly string[], timeoutMs = config.requestTimeoutMs): Promise<CliResult> {
  return await new Promise<CliResult>((resolve, reject) => {
    const child = spawn(config.lmsPath, [...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const maxBytes = 2 * 1024 * 1024;
    child.stdout.on("data", (chunk: Buffer) => { if (stdout.length < maxBytes) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < maxBytes) stderr += chunk.toString("utf8"); });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1_000).unref();
    }, timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      resolve({
        command: config.lmsPath,
        args: [...args],
        exitCode,
        stdout: redactSecrets(stdout.trim()),
        stderr: redactSecrets(stderr.trim()),
        timedOut,
      });
    });
  });
}

export function parseJsonOutput<T>(result: CliResult): T {
  if (result.timedOut) throw new Error(`lms command timed out: ${result.args.join(" ")}`);
  if (result.exitCode !== 0) throw new Error(result.stderr || `lms exited with code ${result.exitCode}`);
  return JSON.parse(result.stdout) as T;
}
