// The second game this server can front under /dh, kept pure so the proxy,
// the capabilities endpoint and the tests read the same rules.

export const DH_ROOT = "/dh";

// The origin of the second game's server: only plain http/https URLs without
// credentials, so a malformed ODM_DH_URL leaves this server exactly as it was.
export function dhOrigin(value?: string): string | null {
  const raw = (value ?? "").trim();
  if (!raw) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }
  if (url.username || url.password) {
    return null;
  }
  return url.origin;
}

// /dh itself or anything under it; /dhx belongs to this app.
export function isDhPath(pathname: string): boolean {
  return pathname === DH_ROOT || pathname.startsWith(`${DH_ROOT}/`);
}

// DH serves its own pages under /dh, so the path and query pass through whole.
export function dhTargetUrl(origin: string, pathname: string, search: string): string {
  return `${origin}${pathname}${search}`;
}
