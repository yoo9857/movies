// Preload: the fill scripts sign their requests with a contact address. An
// unattended job sends the site's name and URL instead, never the address.
const send = globalThis.fetch;
globalThis.fetch = (url, init = {}) => {
  const headers = new Headers(init.headers);
  if (/@/.test(headers.get("user-agent") || "")) {
    headers.set("User-Agent", "CinePixo/0.1 (https://cinepixo.com) node-fetch");
  }
  return send(url, { ...init, headers });
};
