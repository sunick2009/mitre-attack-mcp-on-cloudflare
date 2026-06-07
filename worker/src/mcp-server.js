import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { callTool, listTools } from "./tools.js";

const domain = z.enum(["enterprise", "mobile", "ics"]).optional();
const includeDescription = z.boolean().optional();

const schemas = {
  get_object_by_attack_id: {
    attack_id: z.string(),
    stix_type: z.string().optional(),
    domain,
    include_description: includeDescription,
  },
  get_object_by_stix_id: {
    stix_id: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_objects_by_name: {
    name: z.string(),
    stix_type: z.string().optional(),
    domain,
    include_description: includeDescription,
  },
  get_objects_by_content: {
    content: z.string(),
    object_type: z.string().optional(),
    domain,
    include_description: includeDescription,
  },
  get_stix_type: { stix_id: z.string(), domain },
  get_attack_id: { stix_id: z.string(), domain },
  get_name: { stix_id: z.string(), domain },
  get_groups_by_alias: {
    alias: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_techniques_used_by_group: {
    group_stix_id: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_software_used_by_group: {
    group_stix_id: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_groups_using_technique: {
    technique_stix_id: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_software_using_technique: {
    technique_stix_id: z.string(),
    domain,
    include_description: includeDescription,
  },
  get_all_techniques: { domain, include_description: includeDescription },
  get_all_groups: { domain, include_description: includeDescription },
  generate_layer: {
    attack_id: z.string(),
    score: z.number().int().optional(),
    domain,
  },
};

export function createAttackMcpServer(store) {
  const server = new McpServer({
    name: "mitre-attack-cloudflare",
    version: "0.1.0",
  });

  for (const tool of listTools()) {
    server.registerTool(
      tool.name,
      {
        title: tool.name,
        description: tool.description,
        inputSchema: schemas[tool.name] ?? { domain },
      },
      async (args) => {
        const text = await callTool(store, tool.name, args ?? {});
        return { content: [{ type: "text", text }] };
      },
    );
  }

  return server;
}

export async function handleMcpSdk(request, store) {
  const server = createAttackMcpServer(store);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  response.headers.set("x-mcp-transport", "sdk-streamable-http");
  return response;
}
