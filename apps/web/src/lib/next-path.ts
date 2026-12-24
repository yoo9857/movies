/**
 * Where to go after signing in, from a `?next=` anybody can put in a link.
 *
 * Only a path on this site: `//evil.example` and `/\\evil.example` are other
 * hosts to a browser, and a sign-in page that forwards to one is a phishing tool.
 */
export function safeNext(value: string | string[] | undefined | null): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  if (!/^\/(?![/\\])/.test(value) || /[\u0000-\u001f\\]/.test(value)) return null;
  return value;
}
