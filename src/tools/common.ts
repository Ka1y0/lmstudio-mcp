import { normalizeError } from "../lmstudio/api.js";

export function jsonToolResult(value: unknown, isError = false) {
  const structured = value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    ...(!isError && structured ? { structuredContent: structured } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

export async function safeTool<T>(operation: () => Promise<T>) {
  try {
    return jsonToolResult(await operation());
  } catch (error) {
    return jsonToolResult({ success: false, error: normalizeError(error) }, true);
  }
}
