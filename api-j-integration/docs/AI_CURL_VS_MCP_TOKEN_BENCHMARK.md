# AI curl vs MCP token benchmark

## Scenario

One endpoint, `GET /api/users/2/snapshot`, is added to an already synchronized Spring project. Both paths execute against the same deterministic local HTTP server and verify status, schema, required fields, and `id == 2`.

## Result after compact generation and approval removal

| Measurement | Traditional AI + curl | api-J MCP |
| --- | ---: | ---: |
| Test passed | Yes | Yes |
| Generation estimate | 338 tokens | 300 tokens |
| Execution and feedback estimate | 20 tokens | 160 tokens |
| Incremental end-to-end estimate | 358 tokens | 460 tokens |
| One-time MCP 7-tool schema | — | 2,006 tokens |
| End-to-end including one-time schema | 358 tokens | 2,466 tokens |
| Model-authored script/tool arguments | 177 tokens | 189 tokens |

These are deterministic estimates, not provider billing usage. The estimator counts non-CJK UTF-8 data at four bytes per token and Han/kana characters at one token each. Exact tokenizer behavior, cached-input discounts, shared system prompts, and final prose are excluded.

## Interpretation

The optimized MCP generation path is about 11% smaller than asking the model to author the curl test (`300` versus `338`). The complete MCP execution is about 28% larger (`460` versus `358`) because the tool call includes the collection path, test ID, run ID, structured statistics, and report path.

Unlike the curl output, those 300 generation tokens also update a persistent OpenCollection workspace and generate the request YAML, contract assertions, metadata, and runnable test locally. A separate draft-list/approval round trip is no longer present.

The 2,006-token discovery schema is normally paid once per MCP session and amortized across operations. It should not be charged to every changed endpoint.

## Incremental MCP calls

| MCP call | Estimated tokens |
| --- | ---: |
| `plan_api_workspace_sync` | 163 |
| `apply_api_workspace_sync` including contract-test generation | 137 |
| `run_api_tests` including compact final result | 160 |

The locally generated artifacts do not consume model-output tokens. In this run they were the synchronized request YAML, the runnable contract-test YAML, and the JSON report.

## Reproduce

```powershell
node api-j-integration\e2e\benchmark-ai-curl-vs-mcp-tokens.js
```

The machine-readable result is written to `api-j-integration/packaging/ai-curl-vs-mcp-token-report.json`.
