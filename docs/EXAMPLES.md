# MCP call examples

```json
{"name":"lmstudio_status","arguments":{}}
```

```json
{"name":"lmstudio_test_inference","arguments":{"model":"your-model-id","endpoint":"chat_completions","max_tokens":128}}
```

```json
{"name":"lmstudio_test_streaming_tool_calling","arguments":{"model":"your-model-id"}}
```

For long calls, clients should request progress notifications, use a timeout longer than the model's expected generation time, and pass an abort signal when supported.

```json
{"name":"lmstudio_export_capability_snapshot","arguments":{"model":"your-model-id"}}
```

The snapshot call is read-only and reports evidence already captured in the current server process.
