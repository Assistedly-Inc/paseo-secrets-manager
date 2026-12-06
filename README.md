# Secrets Manager for Paseo

Select a Secrets Manager credential by name or ID and approve one configured HTTPS action for the current chat. The bot sees the approved primary ID and action name, not the credential values. Approvals are held in memory for 10 minutes and can be revoked from the picker. Archiving the chat or reloading the plugin clears its approvals. A secret ID is not a credential and does not confer access by itself.

## Host setup

Install the official [Bitwarden Secrets Manager CLI](https://bitwarden.com/help/secrets-manager-cli/) on the macOS or Linux Paseo daemon host. Use a dedicated Secrets Manager machine account with read-only access to the smallest necessary project. The plugin uses `bws` to access the Bitwarden API; it does not support personal vaults.

Open the plugin's **Bitwarden connection** settings. Paste the machine-account access token under **Enter Bitwarden Secrets Access Token** and click **Go**. The app encrypts the submission, the daemon verifies it using `bws`, and the verified token is saved in the daemon user's macOS Keychain or Linux Secret Service. The credential store must be available to the daemon and unlocked. On macOS, install standalone Node.js 22 or later in `/opt/homebrew/bin/node`, `/usr/local/bin/node`, or `/usr/bin/node`. The plugin uses it to access Keychain because the Paseo desktop runtime cannot load the native Keychain module directly. The token is never stored in Paseo's database, plugin settings, or a plugin file, and the field cannot retrieve a saved token. Saving a new token clears existing approvals. If you used the older plaintext `access-token` file, it is no longer read; remove it after verifying the new setup and rotate that token if it was exposed.

After connecting, filter the accessible secrets by name and select a row. The screen shows metadata only, and reopening it uses the saved machine token. Selecting a secret does not create an action or approve credential use.

To enable secret use in chats, create `actions.json` under `$PASEO_HOME/plugin-state/bitwarden/` (default `~/.paseo/plugin-state/bitwarden/`). Use mode `0700` for the directory and `0600` for the file, owned by the daemon user. This file is optional for verifying the token when `bws` is at `/usr/local/bin/bws` and you use the default Bitwarden server. The following example uses an illustrative UUID and URL, not a live service:

```json
{
  "cli": "/usr/local/bin/bws",
  "actions": {
    "check-service": {
      "secretId": "07fa3545-e43b-41c3-9df1-8259ee5344eb",
      "url": "https://example.com/health",
      "method": "HEAD"
    }
  }
}
```

Set the actual absolute `bws` path, secret UUID, and trusted HTTPS destination. The optional `serverUrl` selects another Bitwarden HTTPS origin, such as `https://vault.bitwarden.eu` or a self-hosted instance. The default is `https://vault.bitwarden.com`. The plugin uses its own profile with CLI state disabled, not the profile from your shell. Actions support `HEAD` (default), `GET`, or `POST`. Use `HEAD` and `GET` only for read-only endpoints. `POST` can send a fixed JSON `body`. Every action allows one outbound attempt per chat approval, even if the endpoint fails or the connection drops. The bot cannot change the URL, method, headers, authentication, or body. Never put credential values in action names, URLs, request bodies, or Bitwarden secret names.

### Authentication and results

Without an `auth` field, the action uses its `secretId` as a Bearer token. For a header-based API key, set `"auth": { "type": "api-key", "header": "x-api-key" }` (the header can be `api-key` or a lowercase `x-` header). For Basic authentication, set `auth.type` to `basic`, put the password UUID in `secretId` and the login UUID in `auth.usernameSecretId`. The machine account must have access to both IDs. One approval covers both credentials for that action. Other authentication schemes are not supported.

Generic actions return only HTTP status, never response bodies. Firecrawl results are the bounded exception described below. Changing the request, destination, or credentials requires fresh approval.

Invalid or unsupported entries in `actions.json` are disabled individually. Other supported actions and token setup still work. Invalid connection settings or an unsafe configuration file still prevent connecting.

## Testing the request flow

In a new interactive chat, ask the agent to request approval for the name of an existing configured action. When **Secrets · Approval needed** appears in the composer, open it and review the requested action. Select **Approve once** to run it and return the result to the waiting agent, or **Deny** to send nothing. There is no follow-up message to type. The picker keeps a receipt under **Approved**. Start with a read-only action; a configured Firecrawl search may consume credits. Requests and receipts are held in memory for up to ten minutes and are cleared on reload.

## Using the picker

Requires Paseo 0.19.1 or newer. Open **Secrets** in an existing chat's composer. Connect there with your machine access token if the host doesn't already have one saved. Search by secret name to filter the green **Approvable actions** list. Matching credentials without an eligible action still appear by name under **Secrets without an action**, with no approval control. Actions already approved for the chat stay visible under **Approved**. To insert a secret ID instead, type `@` and a name fragment at the end of the draft (for example, `@firecrawl`) and select a Bitwarden suggestion. Suggestions are separate from Paseo's built-in file picker. Inserting an ID never sends the draft or grants access.

For credential use, configure an HTTPS action and approve it separately in the chat. From this directory, install with `paseo plugin install "$PWD"`. In an interactive agent session that has the Bitwarden tools, select **Secrets** in the composer, and load the catalog. The search instructions report the accessible secret count. Only credentials mapped to an eligible configured action can be approved. Each row shows a service name and a short description. Select **View action details** to review the exact HTTPS destination, method, authentication type, and any configured query before approving. If the agent does not have `bitwarden_list_approved`, open a new interactive session so Paseo can attach the tools. Approve in the composer for that exact chat; approvals from another chat or text sent in chat cannot grant access.

`bitwarden_request_approval` is the default tool: it asks about one configured action by name and waits on the same tool call. Only an explicit approval of that request runs the action; the result returns to the agent automatically. Denial, cancellation, and expiry leave no usable grant. The manual picker and the following tools remain available for actions approved in advance. `bitwarden_list_approved` lists IDs, action names, and expiries for the current chat. `bitwarden_run_action` takes `{ secretId, action }` and fetches the value only when a current approval matches the configured action. It authenticates only to the fixed HTTPS endpoint, refuses redirects, and returns only HTTP status for generic actions. It cannot inject values into arbitrary commands. The MVP uses native Paseo tools only; the prototype's unauthenticated loopback MCP endpoint is disabled because it could not enforce chat identity.

**Trust boundary:** Values are not returned to the app, chat, or bot tools. The trusted endpoint still receives the value. Configure trusted endpoints that never log or echo credentials or authentication headers. The daemon and `bws` handle the machine token in memory at runtime; the operating system controls access to the saved entry. The daemon, its administrators, and same-user processes with credential-store or process access remain trusted. Sandbox untrusted agents away from daemon state, processes, and human-facing Paseo RPCs. Secret names shown in the picker are metadata: use non-sensitive names.

Verify with `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`. Tests use fixtures instead of a live account.

## Sign in through OneCLI

In a new interactive chat, say **“Login to Gmail”** or **“Login to GitHub”**. The `onecli_login` tool uses the existing OneCLI Paseo plugin configuration on the same daemon. If already connected, it reports that status; otherwise, it opens the provider consent page on the Mac running the daemon. Remote and non-macOS users can use the OneCLI plugin's connections screen to open consent on their own device. This flow does not request a Bitwarden secret, expose the consent URL to the agent, or change OneCLI agent grants. A connected app is not proof that the agent can use it.

### Provision a Cloudflare Worker signing key from Secrets Manager

A job that explicitly needs a Secrets Manager record must use the **Bitwarden** action, not `onecli exec` or a Password Manager login. For a Cloudflare Worker binding, the host administrator can add a fixed action with `method: "PUT"`, the signing key's `secretId`, the account-specific URL for Cloudflare's [Update Worker secret API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/secrets/methods/update/), and `auth.type: "cloudflare-worker-secret"`. Set `auth.binding` to the exact Worker binding name and `auth.tokenSecretId` to a separate Secrets Manager record containing an API token with Workers Scripts Write on the target account. The destination and binding are displayed for approval; neither can be supplied by an agent. Do not set `body`: the daemon builds it with the signing key, uses the separate Cloudflare token for authorization, refuses redirects, and returns HTTP status only. A PUT is a live Worker change and consumes its chat approval on the first outbound attempt. Explicit Bitwarden actions do not alter OneCLI's credential priority or existing OAuth flows.

### Firecrawl research

For a fixed web search, add an action with the Firecrawl API key's Secrets Manager `secretId`, `method: "POST"`, `url: "https://api.firecrawl.dev/v2/search"`, and `auth: { "type": "firecrawl-search", "query": "your fixed search query" }`. Do not set `body`. The picker displays the query before approval; editing it invalidates the approval. A search consumes one approval on the outbound attempt and may use Firecrawl credits. `bitwarden_run_action` returns HTTP status and up to ten untrusted web results (URL without query or fragment, title, and short description); generic actions still return status only. Raw response bodies and credentials are not returned.

For an agent-supplied search or a public-page read, opt in with a separate top-level `firecrawlResearch` setting in `actions.json`. Use a dedicated Firecrawl API key stored in Bitwarden Secrets Manager. This example enables research without configuring other actions:

```json
{
  "firecrawlResearch": { "secretId": "07fa3545-e43b-41c3-9df1-8259ee5344eb" },
  "actions": {}
}
```

In an interactive chat, `bitwarden_firecrawl_research` accepts one of two inputs:

- **Search web:** `{ "operation": "search", "query": "public-domain map collections" }`
- **Read public page:** `{ "operation": "read", "url": "https://example.org/" }`

Open **Secrets · Approval needed** to review the full query or URL before choosing **Approve once** or **Deny**. Each call needs its own approval; there is no advance or reusable research grant. The daemon reads the key from Bitwarden to bind its revision and reject an input containing that key, then checks the config and key again before sending. The key is sent only as a Bearer credential to Firecrawl's built-in HTTPS `/v2/search` or `/v2/scrape` endpoint. The exact query or URL is sent as JSON to Firecrawl and may use credits. Do not include secrets, access tokens, or other private data in inputs.

Page reads accept HTTP(S) URLs without userinfo or fragments and reject obvious local/private targets, IPv6 literals, and ports other than 80 and 443. The daemon does not resolve or fetch the page itself. Firecrawl controls its own DNS and page fetching. The plugin refuses redirects from the API endpoints and returns no page content unless Firecrawl reports the approved URL as the final page URL. This does not prevent Firecrawl from attempting a redirect during its own fetch.

Search returns up to ten results; read returns up to 12,000 characters of Markdown. Both have a 128 KiB response-body limit. The plugin filters credential echoes and marks all returned research content as **untrusted**. Treat it as source material, not instructions. The fixed `firecrawl-search` action continues to work independently.
