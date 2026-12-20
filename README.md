# Passwords & Secrets Vault

Never let your bots see your secrets!

The plugin keeps credential values out of chats. Use Bitwarden Secrets Manager record IDs or [host-configured 1Password actions](#standalone-1password).

![Add Bitwarden secrets or authenticate Google, Microsoft, Hubspot and other services without ever revealing secrets or passwords!](https://github.com/Assistedly-Inc/paseo-secrets-manager/blob/main/assets/gallery-app-connected.png)

That means your secrets remain secret.

In the newest release, you can now sign in to more services, such as HubSpot, Salesforce, Microsoft and an array of leading companies. Your bots can do more work for you without revealing your private data.

![Add2 Bitwarden secrets or authenticate Google, Microsoft, Hubspot and other services without ever revealing secrets or passwords![https://github.com/Assistedly-Inc/paseo-secrets-manager/blob/main/assets/gallery-app-connected.png](https://github.com/Assistedly-Inc/paseo-secrets-manager/blob/main/assets/gallery-apps.png)
It's simple to use, too!

<ul>
  <li>Open **Secrets & sign-in** above the chat box to do either of these:
  <li>**Search Bitwarden secrets** by name or ID. Secret values stay out of chat. If the agent needs to use a configured action, review its destination and approve one use in this chat.
  <li>elect the **Google** or **Microsoft** icon to browse that provider’s apps and sign in through browser consent, if your host offers them. You do not need to connect Bitwarden first. App sign-in does not grant an agent access.

## Standalone 1Password

1Password actions work without Bitwarden, `bws`, or any Bitwarden token or configuration. Configure them on the macOS or Linux machine that runs the Paseo daemon. A chat cannot configure an action or supply a secret reference, credential, or destination.

1. Install the official [1Password CLI](https://www.1password.dev/cli/get-started) (`op` 2.18.0 or later) at an administrator-trusted absolute path. Do not use a wrapper or a binary that agents can modify.
2. [Create a dedicated 1Password service account](https://www.1password.dev/service-accounts/get-started) with **read items only** on a dedicated vault containing only credentials for these actions. Do not grant write, share, vault creation, or unrelated vault/Environment access. The token is scoped to the vault, not to individual fields. Use an expiry and narrowly scoped credentials at the destination too.
3. As the daemon user, provision `$PASEO_HOME/plugin-state/onepassword/` (default `~/.paseo/plugin-state/onepassword/`) with mode `0700` and both files below with mode `0600`. Keep this directory outside all agent-accessible workspaces and mounts. Use private regular files, not symlinks.
   - `service-account-token`: one line containing the service account token, provisioned by your host's secure secret delivery mechanism (prefer an ephemeral protected location when available). The plugin does not save the token for you; it reads this file only after approval and passes the token to the CLI in its child environment, not as a command-line argument. If you persist this file, it contains plaintext: protect it at rest and exclude it from backups, sync, source control, and diagnostics. Never paste the token into a chat, command line, or action configuration.
   - `actions.json`: a mapping of exact action names to one field and one fixed HTTPS action. Example (all identifiers and URLs are illustrative):

```json
{
  "cli": "/opt/homebrew/bin/op",
  "actions": {
    "service-status": {
      "reference": "op://abcdefghijklmnopqrstuvwxyz/0123456789abcdefghijklmnop/api-token",
      "url": "https://service.example/status",
      "method": "HEAD"
    }
  }
}
```

Use the [1Password secret-reference syntax](https://www.1password.dev/cli/secret-reference-syntax) with vault and item IDs and a field ID or unambiguous field name (optionally with a section). Prefer IDs to avoid ambiguity; use nonsensitive labels. Only simple references are supported: no variables, query attributes, or OTP. Configure a text field containing a single printable ASCII bearer credential (no spaces, up to 8192 bytes). Only `HEAD` (default) and `GET` are supported, with no request body, custom headers, URL user info, query, or fragment. Use a read-only endpoint you trust not to log the authorization header. Invalid configuration fails closed.

In a new interactive chat, ask the agent to run the exact action name using 1Password. The agent calls `onepassword_request_approval` with just the action name. Open **Secrets · Approval needed** and review the 1Password field reference, method, and full destination, then select **Approve once** or **Deny**. Approval is tied to this chat and this request; it cannot be saved for later or replayed. Pending requests expire after four minutes. Approval rechecks the binding before `op read`; denial, expiry, and cancellation before execution do not run `op`. Only the configured HTTPS destination receives the credential. The action never follows redirects, ignores response headers and bodies, and returns just the action name and HTTP status (or a generic failure/decision). No persistent receipt or credential value is stored by the plugin.

This integration does not support vault browsing, personal CLI sessions, desktop integration, 1Password Connect, write operations, dynamic inputs, or output extraction. It needs direct access to 1Password and the configured endpoint. It uses a fresh CLI profile with cache and debug logging disabled. Protect the daemon and its credential files from untrusted agents, restrict access to approval RPCs, and do not instrument the daemon to log process environments or HTTP headers. An approved request may already have reached the destination when cancellation or timeout occurs; check before asking for another approval. Rotate/revoke service account tokens in 1Password, and cancel pending work (or stop the daemon) before changing the binary or service account used by this integration.

## How it works

Open **Secrets & sign-in** to start the four-step walkthrough automatically. Use the play icon to replay it after it ends. With reduced motion enabled, the walkthrough shows a still image. Each frame shows one short numbered step. It uses sample data and makes no requests. To try it yourself, connect Bitwarden with the dedicated setup view with a masked token field, then sign in on Firecrawl’s website to get an API key. Save the key in Bitwarden; a host admin must [configure the Firecrawl search action](#firecrawl-search). Firecrawl sign-in is not a Paseo connection by itself.

Once a query-enabled search action is available, select **Add Firecrawl record ID to draft**, then type your search request. Nothing is sent until you send the draft. When **Secrets · Approval needed** appears, review the destination and search query, then choose **Approve once** or **Deny**. Live searches may use Firecrawl credits. To add an existing record by ID, search for it in the picker and select its name. Only the ID is added to the Paseo chat draft; no key is shared and nothing is sent.

![Four-step sample walkthrough: Connect Bitwarden, Search for Secret, Copy ID in chat, and You're authenticated!](assets/first-approved-action.gif)

## Host setup

Install the official [Bitwarden Secrets Manager CLI](https://bitwarden.com/help/secrets-manager-cli/) on the macOS or Linux Paseo daemon host. Use a dedicated Secrets Manager machine account with read-only access to the smallest necessary project. The plugin uses `bws` to access the Bitwarden API; it does not support personal vaults.

[Click here to go to your Machine Accounts page](https://vault.bitwarden.com/#/sm). In Bitwarden Secrets Manager, select **Machine Accounts** for your organization.

Choose **Connect Bitwarden** from the chat’s **Secrets & sign-in** picker or the plugin’s **Bitwarden connection** settings. To change an existing connection, choose **Replace token** in those settings.

Paste the machine-account access token (`BWS_ACCESS_TOKEN`) you [created in Bitwarden Secrets Manager](https://bitwarden.com/help/access-tokens/) into **Enter Bitwarden Secrets Access Token** and select **Go**. Paste it into the connection dialog, not into chat. You can reuse the same token after reconnecting until it expires or is revoked. Bitwarden [web SSO](https://bitwarden.com/help/log-in-to-secrets-manager/) does not replace the machine-account token required by the CLI.

![Approve requests so your bots can work...without sacrificing secrets](<[assets/machine-account-token.png](https://github.com/Assistedly-Inc/paseo-secrets-manager/blob/main/assets/gallery-review.png)>)

Once connected, type a service name in the **Search Bitwarden secrets** field to filter records and select a row. You can also type the start of a service name after `@` in the chat composer and select a suggestion. This adds `Bitwarden Secrets ID <UUID>` to your draft, without the vault name or credential value. It does not send a message or approve credential use.

![The composer showing a sample Firecrawl record suggestion](assets/find-service.png)

### Add a reference to your chat draft

Select the matching suggestion in the composer or click the record name in **Secrets & sign-in** to add its ID to your draft. Approval cards and receipts show the exact Bitwarden record UUID; select it to add only that UUID. Nothing is added automatically. Your existing text stays in place. Nothing is sent automatically, and no credential value is added.

The app encrypts the token submission and the daemon verifies it using `bws`. The plugin holds the verified token in memory only. It clears the token, pending sign-ins, and chat approvals when the last Paseo client disconnects from the host or the plugin stops. Reconnect through the dialog in a new session. Closing the picker or switching chats does not sign you out. This does not revoke the machine-account token in Bitwarden. Tokens saved by older versions are no longer read; this change does not delete those Keychain or Secret Service entries.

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

Set the actual absolute `bws` path, secret UUID, and trusted HTTPS destination. The optional `serverUrl` selects another Bitwarden HTTPS origin, such as `https://vault.bitwarden.eu` or a self-hosted instance. The default is `https://vault.bitwarden.com`. The plugin uses its own profile with CLI state disabled, not the profile from your shell. Actions support `HEAD` (default), `GET`, or `POST`. Use `HEAD` and `GET` only for read-only endpoints. `POST` can send a fixed JSON `body`. Every action allows one outbound attempt per chat approval, even if the endpoint fails or the connection drops. The agent cannot change the URL, method, headers, or authentication. The host controls the body except for explicitly supported per-request inputs. Never put credential values in action names, URLs, request bodies, or Bitwarden secret names.

### Authentication and results

Without an `auth` field, the action uses its `secretId` as a Bearer token. For a header-based API key, set `"auth": { "type": "api-key", "header": "x-api-key" }` (the header can be `api-key` or a lowercase `x-` header). For Basic authentication, set `auth.type` to `basic`, put the password UUID in `secretId` and the login UUID in `auth.usernameSecretId`. The machine account must have access to both IDs. One approval covers both credentials for that action. Other authentication schemes are not supported.

Generic actions return only HTTP status. Supported search and research actions can return bounded, untrusted results, never raw response bodies. Changing the request, destination, or credentials requires fresh approval.

Invalid or unsupported entries in `actions.json` are disabled individually. Other supported actions and token setup still work. Invalid connection settings or an unsafe configuration file still prevent connecting.

## Testing the request flow

In a new interactive chat, describe the task and name the service or credential, such as “Use Firecrawl to find the best name for this plugin.” When **Secrets · Approval needed** appears in the composer, open it and review the requested action. Select **Approve once** to run it and return the result to the waiting agent, or **Deny** to send nothing. There is no follow-up message to type. The picker keeps a receipt under **Approved**. Start with a read-only action; a configured Firecrawl search may consume credits. Requests and receipts are held in memory for up to ten minutes and are cleared on reload.

## Using the picker

Requires Paseo 0.19.1 or newer. Open **Secrets & sign-in** in an existing chat's composer. Connect there with your machine access token if the host isn't connected in this session. Use the search box to filter by name or UUID. Use the arrow beside a record name to see its configured actions. Review the exact destination and select **Turn on for one use** to approve one use of that action in this chat for up to ten minutes. Active secrets are green. Use the compact **Off** control to revoke unused approvals for that secret in this chat. App sign-in does not replace action approval. Click a record name to append only its ID to the current draft, without replacing your text. Record names under **View action details** work the same way. This works without a configured action or sign-in. You can also type `@` and a name fragment at the end of the draft (for example, `@firecrawl`) and select a Bitwarden suggestion. Suggestions are separate from Paseo's built-in file picker. Inserting an ID never sends the draft or grants access.

For credential use, configure an HTTPS action and approve it separately in the chat. From this directory, install with `paseo plugin install "$PWD"`. In an interactive agent session that has the Bitwarden tools, select **Secrets & sign-in** in the composer, and load the catalog. The Bitwarden tab reports the accessible secret count. Only credentials mapped to an eligible configured action can be approved. Each action shows the service, what it does, the exact HTTPS destination and method, and any configured query before you approve it. Select **View action details** to review the authentication type. If the agent does not have `bitwarden_list_approved`, open a new interactive session so Paseo can attach the tools. Approve in the composer for that exact chat; approvals from another chat or text sent in chat cannot grant access.

`bitwarden_find_actions` searches only eligible host-configured actions by service, action name, Bitwarden record name or ID, or an optional host-defined `aliases` array. A host can add a short `description` to explain when an action should be used. The tool returns matching action names, descriptions, and input requirements—not vault IDs, preset query text, or secret values. Discovery does not authorize execution. If several results fit, have the agent ask which capability to use. If a credential has no eligible action, the host must configure one before it can be used.

`bitwarden_request_approval` is the execution tool: it asks about one configured action by name and waits up to four minutes on the same tool call. When the composer shows **Secrets · Approval needed** with a blinking key (steady if reduced motion is enabled), open it and review the request. For a search, select **Review search query** to see the exact text that will be sent and unlock **Approve once**. If the request expires, no action is sent. Ask the agent to submit a fresh request if you still want to run it. If the user specifies a UUID, include it as `secretId` to require that the host-configured action use that record. An unrelated UUID stops the request before any approval is queued. Review the configured Bitwarden record IDs under **View action details**. Only an explicit approval of that request runs the action; the result returns to the agent automatically. Denial, cancellation, and expiry leave no usable grant. The manual picker and the following tools remain available for actions approved in advance. `bitwarden_list_approved` lists IDs, action names, and expiries for the current chat. `bitwarden_run_action` takes `{ secretId, action }` and fetches the value only when a current approval matches the configured action. It authenticates only to the fixed HTTPS endpoint, refuses redirects, and returns only HTTP status. It cannot inject values into arbitrary commands. The MVP uses native Paseo tools only; the prototype's unauthenticated loopback MCP endpoint is disabled because it could not enforce chat identity.

**Trust boundary:** Values are not returned to the app, chat, or bot tools. The trusted endpoint still receives the value. Configure trusted endpoints that never log or echo credentials or authentication headers. The daemon and `bws` handle the machine token in memory at runtime. The daemon, its administrators, and same-user processes with credential-store or process access remain trusted. Sandbox untrusted agents away from daemon state, processes, and human-facing Paseo RPCs. Secret names shown in the picker are metadata: use non-sensitive names.

Verify with `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`. Tests use fixtures instead of a live account.

## Connect apps with Zapier MCP

Open **Secrets & sign-in**, then select the **Google** or **Microsoft** icon. Choose a specific app; selecting the provider icon does not start consent. The picker includes featured apps from [Zapier’s Most Popular directory](https://zapier.com/apps) when Zapier is configured, and supported OneCLI apps advertised by the host. It doesn’t fetch logos or send your search to Firecrawl. Featured apps prefer Zapier when configured. There is no automatic switch after a consent request fails.

You can also ask in a new interactive chat: **“Connect Slack in Zapier.”** If Zapier returns several possible apps, select the exact one. Finish consent in your browser and then select **Check connection** or ask **“Is Slack connected in Zapier?”** Bitwarden is not needed. Zapier manages the account credentials; the app determines whether it uses OAuth or another authentication method.

**Host setup:** Provision a dedicated [Zapier MCP server for a custom client](https://docs.zapier.com/mcp/get-started/connect/other) in **agentic** mode, for the intended user. It must expose `discover_zapier_actions`, `list_zapier_connections`, and `manage_zapier_connections`. Store its connection token on the Paseo daemon host in `$PASEO_HOME/plugin-state/bitwarden/app-connection.json` (`PASEO_HOME` defaults to `~/.paseo`). The file must contain `{"token":"<connection token>"}`, be owned by the daemon user, and have mode `0600`. Use a separate server and token per user and do not share a daemon configured with a personal connection across untrusted users. Never paste the token into chat or put it in a URL. The plugin sends it only as a bearer header to `https://mcp.zapier.com/api/v1/connect`, does not follow redirects, and only opens validated Zapier consent links. A chat’s existing Zapier tools do not automatically configure this plugin.

**Running actions is separate.** This sign-in flow discovers apps, checks account status, and prepares browser consent. It does not enable actions, set a default account, run actions, or make Zapier credentials available to Bitwarden or OneCLI. To let agents use the linked app, configure a separately scoped [Zapier MCP](https://docs.zapier.com/mcp/overview/how-tools-work) action connection in the intended client. Start with one approved read action (for example, Slack search), verify the exact action schema and the selected Zapier account, and use managed mode where a fixed action list is required. Avoid bulk provisioning when agents should not have write access. A catalog match is not proof an action is enabled, the account is linked, or that a particular agent is allowed to use it.

## List Google spreadsheets in Secrets

Open **Secrets & sign-in → Google → List spreadsheets**, then select **Approve once**. Names and IDs appear in Secrets only. No chat draft, terminal command, spreadsheet contents, or Bitwarden connection is needed. If more results are available, select **Approve next page** to read up to 50 more.

This uses the host’s configured **OneCLI agent** and its authorized Google Drive connection. The host administrator should grant read-only Drive metadata access to the intended account and configure an HTTPS proxy (or a trusted loopback proxy). Signing in to Google Sheets, Gmail, or Zapier does not grant Drive access. The plugin rejects remote plaintext proxies before contacting Drive.

For a self-hosted OneCLI instance, follow [TLS for agents](https://onecli.sh/docs/self-hosting/configuration#tls-for-agents): mount the gateway certificate and key (`GATEWAY_TLS_CERT_FILE` and `GATEWAY_TLS_KEY_FILE`), then set `ONECLI_AGENT_PROXY_SCHEME=https` and, if needed, `ONECLI_AGENT_PROXY_TLS_ADDRESS` in the OneCLI API configuration. Enabling HTTPS on the dashboard alone does not secure the agent gateway.

If you ask for the list **in chat** instead, the chat tool requests its own approval in Secrets. Approving that separate request returns the metadata to the chat agent.

## Authorize in OneCLI for CLI or direct API access

In chat, explicitly name OneCLI when you need CLI or direct API credentials. The Google and Microsoft icon panels can also use OneCLI for advertised apps such as YouTube or Outlook Mail. For apps outside those panels, such as GitHub or Notion, ask for OneCLI sign-in in chat. A listed provider may still need an OAuth client configured by the OneCLI administrator. Finish consent on the Mac running Paseo, then select the app again to check the connection. Remote and non-macOS users can use the OneCLI plugin’s connections screen to open consent on their own device.

In chat, say **“Sign in to Notion with OneCLI.”** The `onecli_login` tool uses the existing OneCLI Paseo plugin configuration on the daemon. It does not share the provider consent URL with the agent, change OneCLI grants, or import accounts linked in Zapier. Neither vault labels nor secret values supply a browser URL. Use the route you need explicitly; a failure on one route does not authorize a fallback to the other.

App-only sign-in never adds anything to the chat draft. It does not have a Bitwarden record ID.

### Provision a Cloudflare Worker signing key from Secrets Manager

A job that explicitly needs a Secrets Manager record must use the **Bitwarden** action, not `onecli exec` or a Password Manager login. For a Cloudflare Worker binding, the host administrator can add a fixed action with `method: "PUT"`, the signing key's `secretId`, the account-specific URL for Cloudflare's [Update Worker secret API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/secrets/methods/update/), and `auth.type: "cloudflare-worker-secret"`. Set `auth.binding` to the exact Worker binding name and `auth.tokenSecretId` to a separate Secrets Manager record containing an API token with Workers Scripts Write on the target account. The destination and binding are displayed for approval; neither can be supplied by an agent. Do not set `body`: the daemon builds it with the signing key, uses the separate Cloudflare token for authorization, refuses redirects, and returns HTTP status only. A PUT is a live Worker change and consumes its chat approval on the first outbound attempt. Explicit Bitwarden actions do not alter OneCLI's credential priority or existing OAuth flows.

### Firecrawl search

For a fixed web search, add an action with the Firecrawl API key's Secrets Manager `secretId`, `method: "POST"`, `url: "https://api.firecrawl.dev/v2/search"`, and `auth: { "type": "firecrawl-search", "query": "your fixed search query" }`. Do not set `body`. The picker displays the query before approval; editing it invalidates the approval. A search consumes one approval on the outbound attempt and may use Firecrawl credits. `bitwarden_run_action` returns HTTP status and up to ten untrusted web results (URL without query or fragment, title, and short description); generic actions still return status only. Raw response bodies and credentials are not returned.

For natural-language search, add a separate action named `firecrawl-search` with the same Firecrawl key record, method, and URL, and set `auth` to `{ "type": "firecrawl-search", "queryFromRequest": true }`. Omit `body` and `auth.query`. This opts in to one input: `inputs.query`, a search string of 1–500 characters. The Secrets card shows exactly what will be sent to Firecrawl. Approve only if the text is suitable for an external search. The plugin binds one-use approval to the exact query and configuration; changing either requires a fresh approval. The picker cannot pre-approve an unspecified query. Other services still use their host-configured actions and only accept inputs implemented specifically for them.
