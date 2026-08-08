import { createHash } from "node:crypto";
import type { Config } from "../config.js";
import { SERVER_NAME, SERVER_VERSION } from "../version.js";
import { capabilitySummary } from "./capabilities.js";
import { status } from "./diagnostics.js";
import { securityAudit } from "./securityAudit.js";

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, child]) => child !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalize(child)}`).join(",")}}`;
}

export function canonicalJson(value: unknown): string {
  return canonicalize(value);
}

export async function exportCapabilitySnapshot(config: Config, model?: string) {
  const [health, capabilities, security] = await Promise.all([
    status(config),
    capabilitySummary(config, model),
    securityAudit(config),
  ]);
  const healthRecord = health as Record<string, unknown>;
  const snapshot = {
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    server: { name: SERVER_NAME, version: SERVER_VERSION },
    runtime: { node: process.versions.node, platform: process.platform, architecture: process.arch },
    lmStudio: {
      version: healthRecord.lmStudioVersion ?? "unknown",
      cliVersion: healthRecord.lmsVersion ?? "unavailable",
      serverRunning: healthRecord.serverRunning === true,
      endpoint: `${config.baseUrl.protocol}//${config.baseUrl.hostname}:${config.baseUrl.port || "80"}`,
      authenticationRequired: healthRecord.authenticationRequired === true,
      downloadedModelCount: healthRecord.downloadedModelCount ?? 0,
      loadedModelCount: healthRecord.loadedModelCount ?? 0,
    },
    model: typeof capabilities === "object" && capabilities !== null && "model" in capabilities
      ? { identifier: (capabilities as { model: unknown }).model }
      : { identifier: model ?? "unknown" },
    capabilities,
    security: {
      localhostOnly: security.localhostOnly,
      lanExposureDetected: security.lanExposureDetected,
      corsEnabled: security.corsEnabled,
      authenticationRequired: security.authenticationRequired,
      sensitiveLoggingEnabled: security.sensitiveLoggingEnabled,
      remoteDestinationConfigured: security.remoteDestinationConfigured,
      readOnlyAudit: security.readOnly,
    },
    policy: { mutationsEnabled: config.allowMutations, localOnlyEndpointRequired: true, telemetry: false },
    warnings: [
      ...(Array.isArray(healthRecord.warnings) ? healthRecord.warnings as string[] : []),
      ...(!healthRecord.lmStudioVersion || healthRecord.lmStudioVersion === "unknown" ? ["LM Studio application version was not discoverable on this platform"] : []),
    ],
    unknowns: [
      ...(!healthRecord.lmStudioVersion || healthRecord.lmStudioVersion === "unknown" ? ["lmStudio.applicationVersion"] : []),
      ...(typeof capabilities === "object" && capabilities !== null && "success" in capabilities && !(capabilities as { success: unknown }).success ? ["model.capabilities"] : []),
    ],
  };
  const canonical = canonicalJson(snapshot);
  return {
    success: true,
    snapshot,
    canonicalJson: canonical,
    sha256: createHash("sha256").update(canonical, "utf8").digest("hex"),
    hashScope: "UTF-8 bytes of canonicalJson (snapshot only; integrity fields excluded)",
  };
}
