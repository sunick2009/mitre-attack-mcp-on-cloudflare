#!/usr/bin/env node
import fs from "node:fs/promises";

async function main() {
  const env = {
    ...process.env,
    ...(await readDotEnv(".env")),
  };
  const workerUrl = env.WORKER_URL ? stripTrailingSlash(env.WORKER_URL) : null;
  const authToken = env.AUTH_TOKEN;

  if (!workerUrl) {
    throw new Error("WORKER_URL is required in .env or process environment");
  }
  if (!authToken) {
    throw new Error("AUTH_TOKEN is required in .env or process environment");
  }

  await assertUnauthorized(`${workerUrl}/mcp`);
  await assertUnauthorized(`${workerUrl}/snapshots/enterprise`);
  await assertToolsList(workerUrl, authToken);
  await assertToolCall(workerUrl, authToken);
  await assertSnapshot(workerUrl, authToken);

  console.log(`remote-worker-smoke: ok ${workerUrl}`);
}

async function readDotEnv(path) {
  try {
    const content = await fs.readFile(path, "utf8");
    const values = {};
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index === -1) continue;
      const key = trimmed.slice(0, index).trim();
      const rawValue = trimmed.slice(index + 1).trim();
      values[key] = unquote(rawValue);
    }
    return values;
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, "");
}

async function assertUnauthorized(url) {
  const response = await fetch(url, {
    method: url.endsWith("/mcp") ? "POST" : "GET",
    headers: url.endsWith("/mcp")
      ? {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
        }
      : {},
    body: url.endsWith("/mcp")
      ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
      : undefined,
  });
  if (response.status !== 401) {
    throw new Error(`Expected 401 for unauthorized ${url}, got ${response.status}`);
  }
}

async function assertToolsList(workerUrl, authToken) {
  const body = await mcp(workerUrl, authToken, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  const tools = body?.result?.tools ?? [];
  if (tools.length !== 15) {
    throw new Error(`Expected 15 tools, got ${tools.length}`);
  }
}

async function assertToolCall(workerUrl, authToken) {
  const body = await mcp(workerUrl, authToken, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "get_object_by_attack_id",
      arguments: {
        attack_id: "T1059.001",
        stix_type: "attack-pattern",
      },
    },
  });
  const text = body?.result?.content?.[0]?.text;
  if (!text?.includes("Name: PowerShell") || !text.includes("ID: T1059.001")) {
    throw new Error(`Expected PowerShell lookup, got ${JSON.stringify(body)}`);
  }
}

async function assertSnapshot(workerUrl, authToken) {
  const response = await fetch(`${workerUrl}/snapshots/enterprise`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (response.status !== 200) {
    throw new Error(`Expected enterprise snapshot 200, got ${response.status}`);
  }
  const text = await response.text();
  if (!text.includes("Enterprise ATT&CK")) {
    throw new Error("Enterprise snapshot response did not contain expected marker");
  }
}

async function mcp(workerUrl, authToken, payload) {
  const response = await fetch(`${workerUrl}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${authToken}`,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  if (response.status !== 200) {
    throw new Error(`MCP request failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return body;
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
