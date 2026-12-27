/**
 * Where to go after signing in: the `next` query parameter if it is a page of this
 * dashboard, otherwise the home page. Anyone can write that link, so it must never lead to
 * another site.
 */
export function nextPath(search: string): string {
  const next = new URLSearchParams(search).get("next") ?? "/";
  const base = "http://dashboard.invalid";
  if (!next.startsWith("/") || !URL.canParse(next, base)) return "/";
  const url = new URL(next, base);
  if (url.origin !== base || url.pathname.startsWith("//")) return "/";
  if (/^\/(login|api)(\/|$)/.test(url.pathname)) return "/";
  return url.pathname + url.search;
}
