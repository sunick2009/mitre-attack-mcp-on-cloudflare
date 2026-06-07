import assert from "node:assert/strict";
import test from "node:test";
import worker, { handleMcp, isAuthorized } from "../worker/src/index.js";
import { loadStore } from "./helpers.mjs";

function mcpRequest(body, init = {}) {
  return new Request("https://example.test/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    body: JSON.stringify(body),
  });
}

test("bearer token auth rejects missing and invalid credentials", () => {
  const env = { AUTH_TOKEN: "secret" };
  assert.equal(isAuthorized(new Request("https://example.test/mcp"), env), false);
  assert.equal(
    isAuthorized(
      new Request("https://example.test/mcp", {
        headers: { authorization: "Bearer wrong" },
      }),
      env,
    ),
    false,
  );
  assert.equal(
    isAuthorized(
      new Request("https://example.test/mcp", {
        headers: { authorization: "Bearer secret" },
      }),
      env,
    ),
    true,
  );
});

test("bearer token auth fails closed unless unauthenticated mode is explicit", () => {
  assert.equal(isAuthorized(new Request("https://example.test/mcp"), {}), false);
  assert.equal(
    isAuthorized(new Request("https://example.test/mcp"), {
      ALLOW_UNAUTHENTICATED: "true",
    }),
    true,
  );
});

test("MCP SDK Streamable HTTP endpoint lists and calls tools", async () => {
  const { store } = await loadStore();
  const listResponse = await handleMcp(
    mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    store,
  );
  const listed = await listResponse.json();
  assert.equal(listResponse.headers.get("x-mcp-transport"), "sdk-streamable-http");
  assert.equal(listed.result.tools.length, 15);

  const callResponse = await handleMcp(
    mcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "get_name",
        arguments: { stix_id: "attack-pattern--powershell" },
      },
    }),
    store,
  );
  const called = await callResponse.json();
  assert.equal(called.result.content[0].text, "Name: PowerShell");
});

test("worker fetch protects /mcp with bearer token", async () => {
  const response = await worker.fetch(
    mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    { AUTH_TOKEN: "secret" },
  );
  assert.equal(response.status, 401);
});

test("worker fetch returns R2 STIX snapshots by domain", async () => {
  const env = {
    AUTH_TOKEN: "secret",
    STIX_SNAPSHOTS: {
      async get(key) {
        assert.equal(key, "enterprise-attack.json");
        return { body: JSON.stringify({ type: "bundle" }) };
      },
    },
  };
  const response = await worker.fetch(
    new Request("https://example.test/snapshots/enterprise", {
      headers: { authorization: "Bearer secret" },
    }),
    env,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { type: "bundle" });
});
