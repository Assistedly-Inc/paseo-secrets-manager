# Passwords & Secrets Vault

Use Bitwarden credentials in Paseo agent actions without putting passwords or API keys in chat. Each use is approved in the chat before it runs. The agent receives the permitted result, not the credential value.

When an agent requests a configured action, open **Secrets · Approval needed** in the composer. Review the request, including the credential reference, HTTP method, destination, and search query if applicable. Select **Approve once** to run that request, or **Deny** to send nothing. For example, ask the agent to search with Firecrawl, review the query and destination, and approve the search without pasting the API key into chat. This example requires a Firecrawl action configured on the host.

In **Secrets & sign-in**, you can search Bitwarden records by name or ID. Selecting a record adds only its ID to your draft. It does not send the message or approve a request.

You can also sign in to supported apps such as Gmail, Google Sheets, and Outlook through your browser. This is separate from Bitwarden and requires an app connection configured through OneCLI or Zapier MCP. Signing in does not grant agents access to the app.

## Setup

- **Paseo:** 0.19.1 or later. Desktop, web, iOS, and Android clients are supported.
- **Daemon host:** macOS or Linux, with the Bitwarden Secrets Manager CLI (`bws`) installed. The host administrator configures each action in `actions.json` with a fixed HTTPS destination, method, and secret ID.
- **Bitwarden:** a machine account token with read access only to the smallest project needed. The plugin does not support personal vaults.

Setup details, action examples, and the full security model are in the [README](README.md).

## Data and permissions

- **Stored on the daemon host:** the Bitwarden token is held in memory and cleared when the last subscribed client disconnects or the plugin stops. The action configuration lives in the plugin's state directory.
- **Sent to the destination:** after you approve an action, the configured credential is sent to that HTTPS endpoint only, and redirects fail. The endpoint must be one you trust, because it receives the credential.
- **Visible to the agent and its provider:** the chat messages you send, any record ID you include, and the permitted action result, such as an HTTP status or bounded search results. The credential value is not returned.
- **Limits:** each approval permits one outbound attempt. Changing the request, destination, or credential requires a new approval. The plugin does not change a configured action from chat.
- **Trust boundary:** the daemon, its administrators, and processes running as the same user are trusted. Keep untrusted agents away from daemon state and Paseo RPCs.
