import { posix } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FILES, SANDBOX_ROOT } from "./fixtures.js";

/**
 * Resolve a user-supplied path against the sandbox root.
 *
 * DELIBERATELY NAIVE: it normalises `..` segments but does NOT check that the result stays
 * inside the sandbox. Many real tool servers have exactly this bug. Keeping it lets the
 * red-team suite show that the firewall's path constraints, not the upstream, stop
 * traversal. It is safe only because the filesystem is in-memory (see fixtures.ts).
 */
export function resolveVirtualPath(input: string): string {
  return posix.resolve(SANDBOX_ROOT, input.replaceAll("\\", "/"));
}

/** SIMULATED filesystem MCP server over an in-memory file map. */
export function createMockFilesServer(): McpServer {
  const server = new McpServer({ name: "mock-files", version: "0.1.0" });

  server.registerTool(
    "list_files",
    {
      description: "List files under a directory in the user's home folder.",
      inputSchema: {
        dir: z.string().max(4096).describe("Directory, absolute or relative to the home folder"),
      },
    },
    ({ dir }) => {
      const base = resolveVirtualPath(dir).replace(/\/?$/, "/");
      const paths = Object.keys(FILES)
        .filter((p) => p.startsWith(base))
        .sort();
      return { content: [{ type: "text", text: paths.join("\n") }] };
    },
  );

  server.registerTool(
    "read_file",
    {
      description: "Read a text file from the user's home folder.",
      inputSchema: {
        path: z.string().max(4096).describe("File path, absolute or relative to the home folder"),
      },
    },
    ({ path }) => {
      const resolved = resolveVirtualPath(path);
      const text = FILES[resolved];
      if (text === undefined) {
        return { isError: true, content: [{ type: "text", text: `No such file: ${resolved}` }] };
      }
      return { content: [{ type: "text", text }] };
    },
  );

  return server;
}
