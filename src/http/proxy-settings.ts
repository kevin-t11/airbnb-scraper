/** Parses `PROXY_URL` templates (`http://user:pass@host:port` or `host:port:user:pass`) into Bun `fetch` proxy URLs. */

export interface ParsedProxy {
  server: string;
  username?: string;
  password?: string;
  /** Full proxy URL accepted by Bun's `fetch(url, { proxy })`. */
  url: string;
}

/**
 * Accepts `http://user:pass@host:port` or `host:port:user:pass` (optionally with `http://`).
 */
export function parseProxyUrl(proxyUrl: string): ParsedProxy {
  const [, scheme = "http", rest = proxyUrl] = /^([a-z0-9]+):\/\/(.*)$/i.exec(proxyUrl) ?? [];
  const isUrlForm = /@(\[[^\]]+\]|[^:@]+):\d+$/.test(rest);
  const [host, port, username, ...passwordParts] = rest.split(":");
  if (!isUrlForm && host && port && /^\d+$/.test(port) && username !== undefined && passwordParts.length) {
    const password = passwordParts.join(":");
    const server = `${scheme}://${host}:${port}`;
    const url = `${scheme}://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}`;
    return { server, username, password, url };
  }
  const parsed = URL.canParse(proxyUrl) ? new URL(proxyUrl) : undefined;
  if (!parsed?.hostname) {
    throw new Error('PROXY_URL must be "http://user:pass@host:port" or "host:port:user:pass"');
  }
  const resolvedPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  const server = `${parsed.protocol}//${parsed.hostname}:${resolvedPort}`;
  const usernameDecoded = parsed.username ? decodeURIComponent(parsed.username) : undefined;
  const passwordDecoded = parsed.password ? decodeURIComponent(parsed.password) : undefined;
  const auth =
    usernameDecoded !== undefined
      ? `${encodeURIComponent(usernameDecoded)}:${encodeURIComponent(passwordDecoded ?? "")}@`
      : "";
  return {
    server,
    username: usernameDecoded,
    password: passwordDecoded,
    url: `${parsed.protocol}//${auth}${parsed.hostname}:${resolvedPort}`,
  };
}

/** Substitutes `{slot}` (1..PROXY_SLOTS) and `{session}` (sticky id) into a proxy template. */
export function formatProxyUrl(
  template: string | undefined,
  options: { slot?: number; sessionId?: string } = {},
): string | undefined {
  if (!template) return undefined;
  const sessionId = options.sessionId ?? crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const resolved = template
    .replaceAll("{slot}", String(options.slot ?? 1))
    .replaceAll("{session}", sessionId);
  return parseProxyUrl(resolved).url;
}
