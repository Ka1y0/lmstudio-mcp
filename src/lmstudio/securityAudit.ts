import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Config } from "../config.js";
import { isLoopbackHostname } from "../config.js";
import { LmStudioApi } from "./api.js";

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export async function securityAudit(config: Config) {
  const findings: Array<{ severity: "info" | "warning" | "high"; check: string; observed: unknown; recommendation: string }> = [];
  let localConfig: Record<string, unknown> = {};
  if (process.platform === "darwin") {
    try {
      const raw = await readFile(join(homedir(), ".lmstudio", ".internal", "http-server-config.json"), "utf8");
      localConfig = object(JSON.parse(raw)) ?? {};
    } catch { /* settings file is optional */ }
  }
  const host = typeof localConfig.networkInterface === "string" ? localConfig.networkInterface : config.baseUrl.hostname;
  const cors = localConfig.cors === true;
  const sensitiveLogging = localConfig.logSensitiveData === true;
  const api = new LmStudioApi(config);
  const probe = await api.probe("/api/v1/models");
  findings.push({ severity: isLoopbackHostname(host) ? "info" : "high", check: "bind_address", observed: host, recommendation: isLoopbackHostname(host) ? "Keep LM Studio bound to loopback" : "Bind LM Studio to 127.0.0.1 unless remote access is explicitly required" });
  findings.push({ severity: cors ? "warning" : "info", check: "cors", observed: cors, recommendation: cors ? "Disable CORS unless a local browser application explicitly requires it" : "Keep CORS disabled" });
  findings.push({ severity: sensitiveLogging ? "warning" : "info", check: "sensitive_logging", observed: sensitiveLogging, recommendation: sensitiveLogging ? "Consider disabling LM Studio sensitive-data logging after reviewing diagnostic needs" : "Keep sensitive-data logging disabled" });
  findings.push({ severity: "info", check: "authentication_required", observed: probe.authenticationRequired, recommendation: "For localhost-only use this is a user policy choice; require a token before any future remote exposure" });
  return {
    success: true,
    readOnly: true,
    localhostOnly: isLoopbackHostname(host),
    lanExposureDetected: !isLoopbackHostname(host),
    corsEnabled: cors,
    authenticationRequired: probe.authenticationRequired,
    sensitiveLoggingEnabled: sensitiveLogging,
    remoteDestinationConfigured: !isLoopbackHostname(config.baseUrl.hostname),
    findings,
    changedSettings: false,
  };
}
