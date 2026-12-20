# Security policy

Report suspected vulnerabilities privately to the maintainers. Do not include real credentials, raw vault exports, or live credential response bodies in a report; use fixtures.

The plugin brokers host-configured HTTPS actions. Tools use the agent identity supplied by Paseo. Requesting an action does not approve it; a separate plugin RPC records approval for that chat and exact action configuration. This is not independent proof of a human click: trust the Paseo clients and other callers authorized to invoke its plugin RPCs, as well as the daemon, its administrators, and same-user processes that can access daemon or credential-store state. Do not expose privileged RPCs to untrusted agents.

Every approval permits one outbound attempt. Revocation and expiry abort local processing where possible, but cannot undo a request the destination already accepted. An unconfirmed result does not mean the operation failed on the destination. Use only trusted destinations and a least-privilege Bitwarden Secrets Manager machine account. See [the README](README.md) for the full trust boundary.

Zapier MCP sign-in uses a private host-provisioned server token, which may allow action execution outside this plugin if compromised. The plugin keeps it out of chat and uses only app discovery, connection status and consent-link preparation. It does not grant chat access or import app credentials. Run actions only through a separately configured, scoped Zapier MCP connection. OneCLI consent and grants remain separate.


The Secrets spreadsheet browser sends a fixed, read-only Google Drive `files.list` request only after the client approves that page. It uses a named OneCLI agent and its existing grants, validates TLS, rejects remote plaintext proxies, never follows redirects or falls back to a direct Drive request, and discards raw errors. Names and IDs shown in the browser are not sent to the chat agent. An explicitly approved agent-tool request is separate and returns metadata to that agent. As with other plugin approvals, trust clients authorized to invoke plugin endpoints.


Standalone 1Password uses the official `op read` command with a dedicated read-only service account. Its token file and configuration are private daemon state, separate from Bitwarden. Approvals are single-use and bound to the chat and the host-configured field, HTTPS URL, and method. The destination receives the field as an authorization header; only its HTTP status is returned. Preserve the trusted-host and client/RPC boundaries above and follow the [1Password setup and limitations](README.md#standalone-1password).
