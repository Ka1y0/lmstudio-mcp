import type { EndpointName } from "./types.js";

export type CapabilityLevel = "DECLARED" | "DETECTED" | "VERIFIED";

export interface EndpointEvidence {
  endpoint: EndpointName;
  status: string;
  passed: boolean;
  observedAt: string;
}

const toolCallingEvidence = new Map<string, EndpointEvidence[]>();
const structuredOutputEvidence = new Map<string, EndpointEvidence[]>();
const streamingToolCallingEvidence = new Map<string, EndpointEvidence[]>();

export function recordToolCallingEvidence(model: string, evidence: EndpointEvidence[]): void {
  toolCallingEvidence.set(model, evidence);
}

export function recordStructuredOutputEvidence(model: string, evidence: EndpointEvidence[]): void {
  structuredOutputEvidence.set(model, evidence);
}

export function recordStreamingToolCallingEvidence(model: string, evidence: EndpointEvidence[]): void {
  streamingToolCallingEvidence.set(model, evidence);
}

export function getCapabilityEvidence(model: string): { toolCalling: EndpointEvidence[]; streamingToolCalling: EndpointEvidence[]; structuredOutput: EndpointEvidence[] } {
  return {
    toolCalling: toolCallingEvidence.get(model) ?? [],
    streamingToolCalling: streamingToolCallingEvidence.get(model) ?? [],
    structuredOutput: structuredOutputEvidence.get(model) ?? [],
  };
}

export function resetCapabilityEvidenceForTests(): void {
  toolCallingEvidence.clear();
  structuredOutputEvidence.clear();
  streamingToolCallingEvidence.clear();
}
