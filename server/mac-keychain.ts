import { homedir } from "node:os";
import path from "node:path";

// Only this child and bws handle the password. It never goes through the plugin RPC,
// to the daemon's environment, into argv, or to the child's stdout.
const script = `
set +x
set -eu
keychain=$1
shift
BWS_ACCESS_TOKEN=$(/usr/bin/security find-generic-password -s paseo-bitwarden-machine-token -a paseo-bitwarden -w "$keychain" 2>/dev/null) || exit 1
[ -n "$BWS_ACCESS_TOKEN" ] || exit 1
export BWS_ACCESS_TOKEN
exec "$@"
`;

export function macKeychainPath() {
  return path.join(homedir(), "Library/Keychains/login.keychain-db");
}

export function macKeychainCommand(cli: string, args: string[]) {
  return {
    file: "/bin/sh",
    args: ["-c", script, "paseo-bitwarden", macKeychainPath(), cli, ...args],
  };
}
