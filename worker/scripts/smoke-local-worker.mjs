#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const rootDir = new URL("../..", import.meta.url).pathname;
const workerDir = path.join(rootDir, "worker");
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mitre-attack-smoke-"));
const seedPath = path.join(tmpDir, "enterprise-fixture-seed.sql");
const wranglerEnv = {
  ...process.env,
  WRANGLER_SEND_METRICS: "false",
  XDG_CONFIG_HOME: "/tmp/mitre-attack-wrangler-config",
};

async function main() {
  await run("node", [
    "worker/scripts/import-stix.mjs",
    "enterprise",
    "tests/fixtures/enterprise-attack.json",
    seedPath,
  ]);
  await run("npx", [
    "wrangler",
    "d1",
    "execute",
    "mitre-attack-mcp",
    "--local",
    "--file",
    "schema.sql",
  ], { cwd: workerDir });
  await run("npx", [
    "wrangler",
    "d1",
    "execute",
    "mitre-attack-mcp",
    "--local",
    "--file",
    seedPath,
  ], { cwd: workerDir });

  const dev = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      "8787",
      "--var",
      "AUTH_TOKEN:local-smoke-token",
    ],
    { cwd: workerDir, env: wranglerEnv, stdio: ["ignore", "pipe", "pipe"] },
  );

  try {
    await waitForReady(dev);
    const response = await fetch("http://127.0.0.1:8787/mcp", {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        Authorization: "Bearer local-smoke-token",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "get_name",
          arguments: { stix_id: "attack-pattern--powershell" },
        },
      }),
    });
    const body = await response.json();
    const text = body?.result?.content?.[0]?.text;
    if (response.status !== 200 || text !== "Name: PowerShell") {
      throw new Error(`Unexpected smoke response: ${response.status} ${JSON.stringify(body)}`);
    }
    console.log("local-worker-smoke: ok");
  } finally {
    dev.kill("SIGTERM");
    await waitForExit(dev);
  }
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? rootDir,
      env: wranglerEnv,
      stdio: "pipe",
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${command} ${args.join(" ")} failed with ${code}\n${stdout}\n${stderr}`));
      }
    });
  });
}

function waitForReady(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("wrangler dev did not become ready")), 20_000);
    const onData = (chunk) => {
      const text = chunk.toString();
      if (text.includes("Ready on http://127.0.0.1:8787")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      if (code !== 0) {
        clearTimeout(timer);
        reject(new Error(`wrangler dev exited before ready: ${code}`));
      }
    });
  });
}

function waitForExit(child) {
  return new Promise((resolve) => {
    child.on("close", resolve);
    setTimeout(resolve, 2_000);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
