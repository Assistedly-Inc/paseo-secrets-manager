# Security policy

Report suspected vulnerabilities privately to the maintainers. Do not include real credentials, raw vault exports, or live credential response bodies in a report; use fixtures.

The plugin brokers host-configured HTTPS actions. Tools use the agent identity supplied by Paseo. Requesting an action does not approve it; a separate plugin RPC records approval for that chat and exact action configuration. This is not independent proof of a human click: trust the Paseo clients and other callers authorized to invoke its plugin RPCs, as well as the daemon, its administrators, and same-user processes that can access daemon or credential-store state. Do not expose privileged RPCs to untrusted agents.

Every approval permits one outbound attempt. Revocation and expiry abort local processing where possible, but cannot undo a request the destination already accepted. An unconfirmed result does not mean the operation failed on the destination. Use only trusted destinations and a least-privilege Bitwarden Secrets Manager machine account. See [the README](README.md) for the full trust boundary.

Zapier MCP sign-in uses a private host-provisioned server token, which may allow action execution outside this plugin if compromised. The plugin keeps it out of chat and uses only app discovery, connection status and consent-link preparation. It does not grant chat access or import app credentials. Run actions only through a separately configured, scoped Zapier MCP connection. OneCLI consent and grants remain separate.
