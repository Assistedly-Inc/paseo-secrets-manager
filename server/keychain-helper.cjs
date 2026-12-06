// Run with standalone Node: macOS library validation prevents Paseo's signed
// Electron helper from loading the third-party native Keychain binding.
const { AsyncEntry } = require("@napi-rs/keyring");

async function main() {
  const [, , operation, account] = process.argv;
  if (!/^[a-f0-9]{64}$/.test(account)) throw new Error();
  const entry = new AsyncEntry("sh.paseo.bitwarden", account);
  if (operation === "read") {
    const value = await entry.getPassword();
    if (value !== null) process.stdout.write(value);
  } else if (operation === "save") {
    let token = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      token += chunk;
      if (token.length > 4096) throw new Error();
    }
    if (!/^[\x21-\x7e]{1,4096}$/.test(token) || token.endsWith("\n")) throw new Error();
    await entry.setPassword(token);
  } else if (operation === "delete") {
    await entry.deletePassword();
  } else {
    throw new Error();
  }
}

void main().catch(() => {
  process.exitCode = 1;
});
