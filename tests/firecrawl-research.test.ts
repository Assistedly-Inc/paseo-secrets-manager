import { expect, test } from "vitest";
import { publicPageUrl } from "../server/firecrawl-research.js";

test("page URLs are public HTTP(S) destinations, not obvious private or ambiguous inputs", () => {
  for (const url of [
    "file:///etc/hosts",
    "ftp://example.org",
    "//example.org",
    "http://localhost.",
    "http://foo.localhost",
    "http://printer",
    "http://router.home.arpa",
    "http://service.internal",
    "http://metadata.google.internal",
    "http://169.254.169.254/",
    "http://0x7f000001/",
    "http://2130706433/",
    "http://127.1/",
    "http://012.0.0.1:443/",
    "http://10.0.0.1/",
    "http://100.100.100.200/",
    "https://172.31.255.255/",
    "https://192.168.1.1/",
    "http://0.0.0.0/",
    "http://224.0.0.1/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[fd00::1]/",
    "https://user:password@example.org/",
    "https://@example.org/",
    "https://example.org\\@localhost",
    "https://example.org:8080/",
    "https://example.org/#fragment",
    " https://example.org/",
    "http://%6cocalhost/",
    "http://exam\nple.org/",
  ])
    expect(publicPageUrl(url), url).toBeUndefined();
  for (const url of [
    "http://example.org/",
    "https://example.org/path?key=a%20b",
    "https://8.8.8.8/",
  ])
    expect(publicPageUrl(url)).toBe(url);
});
