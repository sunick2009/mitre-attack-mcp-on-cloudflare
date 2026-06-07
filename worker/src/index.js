import { D1AttackStore } from "./store.js";
import { normalizeDomain } from "./stix.js";
import { handleMcpSdk } from "./mcp-server.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isAuthorized(request, env)) {
      return json({ error: "Unauthorized" }, 401);
    }

    if (url.pathname === "/mcp" && request.method === "POST") {
      return handleMcp(request, new D1AttackStore(env.ATTACK_DB));
    }

    if (url.pathname.startsWith("/snapshots/") && request.method === "GET") {
      const domain = normalizeDomain(url.pathname.split("/").pop());
      const object = await env.STIX_SNAPSHOTS?.get(`${domain}-attack.json`);
      if (!object) {
        return json({ error: "Snapshot not found", domain }, 404);
      }
      return new Response(object.body, {
        headers: { "content-type": "application/json" },
      });
    }

    return json({ error: "Not found" }, 404);
  },
};

export function isAuthorized(request, env) {
  if (!env.AUTH_TOKEN) {
    return env.ALLOW_UNAUTHENTICATED === "true";
  }
  return request.headers.get("authorization") === `Bearer ${env.AUTH_TOKEN}`;
}

export async function handleMcp(request, store) {
  return handleMcpSdk(request, store);
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
