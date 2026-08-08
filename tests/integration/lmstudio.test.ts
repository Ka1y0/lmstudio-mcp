import { expect, test } from "vitest";
import { parseConfig } from "../../src/config.js";
import { LmStudioApi } from "../../src/lmstudio/api.js";

test("lists models from a running local LM Studio", async ({ skip }) => {
  const config = parseConfig({ LMSTUDIO_REQUEST_TIMEOUT_MS: "2000" });
  const api = new LmStudioApi(config);
  const probe = await api.probe("/api/v1/models");
  if (!probe.reachable || probe.authenticationRequired) skip("Local LM Studio native models API is unavailable or requires an unconfigured token");
  const models = await api.listNativeModels();
  expect(models).toBeDefined();
});
