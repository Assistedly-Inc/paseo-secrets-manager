# Security policy

Report suspected vulnerabilities privately to the maintainers. Do not include real credentials, raw vault exports, or live credential response bodies in a report; use fixtures.

The plugin brokers host-configured HTTPS actions. Tools use the agent identity supplied by Paseo. Requesting an action does not approve it; a separate plugin RPC records approval for that chat and exact action configuration. This is not independent proof of a human click: trust the Paseo clients and other callers authorized to invoke its plugin RPCs, as well as the daemon, its administrators, and same-user processes that can access daemon or credential-store state. Do not expose privileged RPCs to untrusted agents.

Every approval permits one outbound attempt. Revocation and expiry abort local processing where possible, but cannot undo a request the destination already accepted. An unconfirmed result does not mean the operation failed on the destination. Use only trusted destinations and a least-privilege Bitwarden Secrets Manager machine account. See [the README](README.md) for the full trust boundary.

## Approval provenance on Paseo 0.19.1

The supported `PluginHandlerContext` for the approval RPC supplies `paseo`, not a caller identity, UI gesture attestation, or trusted permission decision. The authenticated agent identity in `AgentToolContext` identifies who requested an action; it does not identify who approved it. Request IDs bind decisions to a particular waiting call and prevent stale decisions from being applied to a later call. They are not evidence of a human click.

The plugin therefore does not advertise human-only authorization. A setup that requires it needs Paseo to provide a server-verifiable decision through its supported plugin API. Until then, limit access to the daemon and its plugin RPCs to trusted callers.

Fixture tests cover isolation between chats, cancellation and expiry, stale decision rejection, and at-most-once attempts when the response is lost. They do not exercise a live credential or certify approval provenance.
