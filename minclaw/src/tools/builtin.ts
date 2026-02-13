/**
 * Built-in Tools - Maps to OpenClaw's core tool implementations.
 *
 * OpenClaw provides 40+ tools. Here we implement a representative subset:
 *
 *   read_file  -> OpenClaw's read tool (src/agents/tools/read.ts)
 *   write_file -> OpenClaw's write tool (src/agents/tools/write.ts)
 *   exec       -> OpenClaw's exec tool (src/agents/tools/exec.ts)
 *   web_fetch  -> OpenClaw's web-fetch tool (src/agents/tools/web-fetch.ts)
 *
 * In OpenClaw, each tool:
 *   - Has a TypeBox-based input schema
 *   - Receives a sandbox context with workspace dir, permission gates, etc.
 *   - Uses parameter extraction helpers (readStringParam, readNumberParam)
 *   - Returns AgentToolResult (text, JSON, or image content)
 *   - May require exec-approvals for dangerous operations
 *
 * Security notes from OpenClaw:
 *   - File tools enforce workspace bounds (can't read outside workspace)
 *   - Exec tool checks exec-approvals before running commands
 *   - Browser tool manages isolated CDP sessions
 *   - Message tools track sent texts to prevent duplicates (max 200)
 *   - All tools can be disabled per-agent, per-group, or per-sandbox
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execSync } from "node:child_process";
import type { Tool, ToolResult } from "./types.js";

/**
 * Read File Tool
 *
 * OpenClaw equivalent: src/agents/tools/read.ts
 * In OpenClaw, this reads files within the workspace with path validation
 * and sandbox boundary checks. Supports offset/limit for large files.
 */
export function createReadFileTool(workspaceDir: string): Tool {
  return {
    name: "read_file",
    description:
      "Read the contents of a file. The path must be relative to the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File path relative to workspace",
        },
      },
      required: ["path"],
    },
    async execute(params): Promise<ToolResult> {
      const filePath = params.path as string;
      // Resolve and validate path stays within workspace
      // (OpenClaw: sandbox boundary checking)
      const resolved = path.resolve(workspaceDir, filePath);
      if (!resolved.startsWith(path.resolve(workspaceDir))) {
        return { content: "Error: path outside workspace", isError: true };
      }
      try {
        const content = fs.readFileSync(resolved, "utf-8");
        return { content };
      } catch (err: any) {
        return { content: `Error reading file: ${err.message}`, isError: true };
      }
    },
  };
}

/**
 * Write File Tool
 *
 * OpenClaw equivalent: src/agents/tools/write.ts
 * Creates or overwrites files within the workspace.
 * OpenClaw also has an 'edit' tool for targeted replacements.
 */
export function createWriteFileTool(workspaceDir: string): Tool {
  return {
    name: "write_file",
    description:
      "Write content to a file. Creates parent directories if needed.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File path relative to workspace",
        },
        content: { type: "string", description: "Content to write" },
      },
      required: ["path", "content"],
    },
    async execute(params): Promise<ToolResult> {
      const filePath = params.path as string;
      const content = params.content as string;
      const resolved = path.resolve(workspaceDir, filePath);
      if (!resolved.startsWith(path.resolve(workspaceDir))) {
        return { content: "Error: path outside workspace", isError: true };
      }
      try {
        const dir = path.dirname(resolved);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(resolved, content);
        return { content: `Written ${content.length} bytes to ${filePath}` };
      } catch (err: any) {
        return {
          content: `Error writing file: ${err.message}`,
          isError: true,
        };
      }
    },
  };
}

/**
 * List Files Tool
 *
 * Utility tool to explore the workspace.
 * OpenClaw uses a combination of read + exec for directory listing.
 */
export function createListFilesTool(workspaceDir: string): Tool {
  return {
    name: "list_files",
    description:
      "List files in a directory. Path relative to workspace. Returns file names.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Directory path relative to workspace (default: '.')",
        },
      },
    },
    async execute(params): Promise<ToolResult> {
      const dirPath = (params.path as string) || ".";
      const resolved = path.resolve(workspaceDir, dirPath);
      if (!resolved.startsWith(path.resolve(workspaceDir))) {
        return { content: "Error: path outside workspace", isError: true };
      }
      try {
        const entries = fs.readdirSync(resolved, { withFileTypes: true });
        const listing = entries
          .map((e) => `${e.isDirectory() ? "d" : "f"} ${e.name}`)
          .join("\n");
        return { content: listing || "(empty directory)" };
      } catch (err: any) {
        return {
          content: `Error listing directory: ${err.message}`,
          isError: true,
        };
      }
    },
  };
}

/**
 * Exec Tool
 *
 * OpenClaw equivalent: src/agents/tools/exec.ts
 *
 * In OpenClaw, the exec tool is heavily guarded:
 *   - exec-approvals system (exec-approvals.get/set RPC methods)
 *   - Sandbox isolation (Docker container for untrusted sessions)
 *   - Command allowlisting/denylisting
 *   - Timeout enforcement
 *   - Background process management (process.ts)
 *
 * The exec tool can run commands synchronously or as background processes.
 * OpenClaw also has apply-patch for structured code modifications.
 */
export function createExecTool(workspaceDir: string): Tool {
  return {
    name: "exec",
    description:
      "Execute a shell command in the workspace directory. Use with caution.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to execute" },
      },
      required: ["command"],
    },
    async execute(params): Promise<ToolResult> {
      const command = params.command as string;

      // Basic safety checks (OpenClaw has much more sophisticated approval system)
      const dangerous = ["rm -rf /", "mkfs", "dd if=", ":(){:|:&};:"];
      if (dangerous.some((d) => command.includes(d))) {
        return { content: "Error: command blocked by safety check", isError: true };
      }

      try {
        const output = execSync(command, {
          cwd: workspaceDir,
          timeout: 30000, // 30s timeout
          encoding: "utf-8",
          maxBuffer: 1024 * 1024, // 1MB output limit
        });
        return { content: output || "(no output)" };
      } catch (err: any) {
        const stderr = err.stderr || err.message;
        return { content: `Command failed: ${stderr}`, isError: true };
      }
    },
  };
}

/**
 * Register all built-in tools with the registry.
 *
 * OpenClaw equivalent: createOpenClawCodingTools() in pi-tools.ts
 * The full OpenClaw version applies layered security policies here.
 */
import { ToolRegistry } from "./types.js";

export function registerBuiltinTools(
  registry: ToolRegistry,
  workspaceDir: string
): void {
  registry.register(createReadFileTool(workspaceDir));
  registry.register(createWriteFileTool(workspaceDir));
  registry.register(createListFilesTool(workspaceDir));
  registry.register(createExecTool(workspaceDir));
}
