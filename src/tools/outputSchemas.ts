import { z } from "zod/v4";

const errorSchema = z.object({ code: z.string(), message: z.string() }).loose();
const modelSchema = z.object({
  id: z.string(),
  path: z.string().optional(),
  architecture: z.string().optional(),
  format: z.string().optional(),
  quantization: z.string().optional(),
  loaded: z.boolean(),
  maxContext: z.number().optional(),
  raw: z.unknown().optional(),
}).loose();

export const statusOutputSchema = z.object({
  serverRunning: z.boolean(),
  host: z.string(),
  port: z.number(),
  localhostOnly: z.boolean(),
  lmStudioVersion: z.string(),
  lmsVersion: z.string(),
  authenticationRequired: z.boolean(),
  apiReachability: z.record(z.string(), z.unknown()),
  downloadedModelCount: z.number(),
  loadedModelCount: z.number(),
  modelSource: z.string(),
  cliStatus: z.unknown(),
  warnings: z.array(z.string()),
}).loose();

export const modelsOutputSchema = z.object({ models: z.array(modelSchema), source: z.string(), warnings: z.array(z.string()) }).loose();
export const loadedModelsOutputSchema = z.object({ models: z.array(z.unknown()), source: z.string(), error: z.string().optional() }).loose();
export const inspectModelOutputSchema = z.object({ model: z.string(), found: z.boolean(), capability: z.array(modelSchema), runtimeConfiguration: z.array(z.unknown()), distinction: z.string(), warnings: z.array(z.string()) }).loose();

export const inferenceOutputSchema = z.object({
  success: z.boolean(),
  transportSuccess: z.boolean().optional(),
  generationSuccess: z.boolean().optional(),
  reasoningOnly: z.boolean().optional(),
  visibleAnswerSuccess: z.boolean().optional(),
  exactSentinelSuccess: z.boolean().optional(),
  endpoint: z.enum(["native", "chat_completions", "responses"]),
  model: z.string().optional(),
  response: z.string().optional(),
  reasoning: z.string().optional(),
  latencyMs: z.number(),
  error: errorSchema.optional(),
}).loose();

export const endpointsOutputSchema = z.object({
  model: z.string(),
  results: z.array(z.object({ endpoint: z.string(), status: z.string(), latencyMs: z.number() }).loose()),
}).loose();

export const toolCallingOutputSchema = z.object({
  success: z.boolean(),
  model: z.string(),
  selectedEndpoint: z.string(),
  roundTripVerified: z.boolean(),
  results: z.array(z.object({
    endpoint: z.string(), classification: z.string(), capabilityPassed: z.boolean(), toolCallObserved: z.boolean(), argumentsValid: z.boolean(), toolExecuted: z.boolean(), toolResultDelivered: z.boolean(), continuationObserved: z.boolean(), finalAnswerCorrect: z.boolean(), latencyMs: z.number(), steps: z.array(z.unknown()), warnings: z.array(z.string()), errors: z.array(z.unknown()),
  }).loose()),
}).loose();

export const streamingToolCallingOutputSchema = z.object({
  success: z.boolean(),
  model: z.string(),
  endpoint: z.literal("chat_completions"),
  classification: z.string(),
  streamCompleted: z.boolean(),
  fragmentedToolCallReassembled: z.boolean(),
  toolCallCount: z.number(),
  argumentsValid: z.boolean(),
  toolExecuted: z.boolean(),
  toolResultDelivered: z.boolean(),
  continuationObserved: z.boolean(),
  finalAnswerCorrect: z.boolean(),
  latencyMs: z.number(),
  steps: z.array(z.unknown()),
  warnings: z.array(z.string()),
  errors: z.array(z.unknown()),
}).loose();

export const capabilitySnapshotOutputSchema = z.object({
  success: z.boolean(),
  snapshot: z.record(z.string(), z.unknown()),
  canonicalJson: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  hashScope: z.string(),
}).loose();

export const structuredOutputSchema = z.object({
  success: z.boolean(),
  model: z.string(),
  selectedEndpoint: z.string(),
  schemaEnforcedVerified: z.boolean(),
  results: z.array(z.object({ endpoint: z.string(), mode: z.string(), capabilityPassed: z.boolean(), validJson: z.boolean(), schemaValid: z.boolean(), expectedContentCorrect: z.boolean(), latencyMs: z.number(), warnings: z.array(z.string()), errors: z.array(z.unknown()) }).loose()),
}).loose();

export const diagnoseOutputSchema = z.object({ overallStatus: z.string(), health: z.record(z.string(), z.unknown()), checks: z.array(z.unknown()), warnings: z.array(z.string()), failures: z.array(z.string()), probableCauses: z.array(z.string()), suggestedActions: z.array(z.string()) }).loose();
export const capabilitiesOutputSchema = z.object({ success: z.boolean(), model: z.string(), declared: z.record(z.string(), z.unknown()), detected: z.record(z.string(), z.unknown()), verified: z.record(z.string(), z.unknown()), separation: z.string() }).loose();
export const securityAuditOutputSchema = z.object({ success: z.boolean(), readOnly: z.boolean(), localhostOnly: z.boolean(), lanExposureDetected: z.boolean(), corsEnabled: z.boolean(), authenticationRequired: z.boolean(), sensitiveLoggingEnabled: z.boolean(), remoteDestinationConfigured: z.boolean(), findings: z.array(z.unknown()), changedSettings: z.boolean() }).loose();
