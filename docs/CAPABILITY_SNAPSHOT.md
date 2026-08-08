# Capability snapshot contract

`lmstudio_export_capability_snapshot` returns an object with:

- `success`: export status.
- `snapshot`: the versioned evidence document.
- `canonicalJson`: a compact JSON serialization with object keys sorted recursively; array order is preserved and undefined fields are omitted.
- `sha256`: lowercase SHA-256 of the UTF-8 bytes of `canonicalJson`.
- `hashScope`: an explicit description of what was hashed.

Snapshot schema version `1.0.0` contains server/runtime identity, sanitized LM Studio health, the selected model identifier, declared/detected/verified capability evidence, security results, effective safety policy, warnings, and explicit unknowns.

The exporter does not rerun inference tests. Verified evidence is process-local and appears only after the corresponding live tool completes. This prevents old observations from silently becoming current facts.

The snapshot deliberately excludes bearer tokens, full environment variables, home directories, executable paths, model filesystem paths, raw model/API payloads, and arbitrary log text. It is suitable for issue attachments after the user reviews the selected model identifier and generated warnings.

Verification example:

```js
import { createHash } from "node:crypto";

const digest = createHash("sha256").update(result.canonicalJson, "utf8").digest("hex");
if (digest !== result.sha256) throw new Error("snapshot integrity check failed");
```
