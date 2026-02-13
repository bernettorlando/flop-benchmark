/**
 * Tool System Types - Maps to OpenClaw's agent tool framework.
 *
 * In OpenClaw, the tool system (src/agents/tools/) provides 40+ tools
 * across 62 files, organized by category:
 *
 *   File Operations:    read, write, edit (with sandbox variants)
 *   Execution:          exec, process, apply-patch
 *   Browser:            browser-tool (CDP-based web interaction)
 *   Web:                web-fetch, web-search
 *   Communication:      message-tool, discord/slack/telegram/whatsapp-actions
 *   Sessions:           sessions-list, sessions-send, sessions-history, sessions-spawn
 *   Media:              image-tool, canvas-tool, tts-tool
 *   Infrastructure:     gateway-tool, memory-tool, cron-tool
 *   Agent:              agent-step, agents-list, session-status, nodes-tool
 *
 * Tool creation (pi-tools.ts) applies layered security policies:
 *   Global Policy -> Agent Policy -> Group Policy -> Sandbox Policy -> Provider Policy -> Final Tool Set
 *
 * Tool interface (common.ts):
 *   - AgentTool<TInput, TOutput> with name, description, inputSchema, execute
 *   - Parameter extraction helpers: readStringParam, readNumberParam, etc.
 *   - Result builders: jsonResult, imageResult, imageResultFromFile
 *   - Security gating: ActionGate for per-action permission checks
 *
 * The agent execution loop in OpenClaw:
 *   1. Tools created via createOpenClawCodingTools() with full security context
 *   2. Tools sanitized for provider compatibility
 *   3. Split into SDK tools + custom tools
 *   4. Passed to activeSession.prompt() -> sent to LLM
 *   5. LLM returns tool_use blocks
 *   6. Pi-agent-core executes tool calls, collects results
 *   7. Results fed back to LLM as tool_result messages
 *   8. Loop continues until LLM stops calling tools
 *
 * MinClaw defines the core Tool interface and result types.
 */

/**
 * JSON Schema for a tool's input parameters.
 *
 * OpenClaw uses @sinclair/typebox to define schemas,
 * which compile to standard JSON Schema for the LLM API.
 */
export interface ToolInputSchema {
  type: "object";
  properties: Record<
    string,
    {
      type: string;
      description: string;
      enum?: string[];
    }
  >;
  required?: string[];
}

/**
 * A tool result returned to the agent.
 *
 * OpenClaw equivalent: AgentToolResult
 * Can contain text, JSON, images, or error information.
 */
export interface ToolResult {
  content: string;
  isError?: boolean;
}

/**
 * Tool definition - the contract every tool must implement.
 *
 * OpenClaw equivalent: AgentTool<TInput, TOutput>
 *
 * In OpenClaw, tools are created with extensive security context:
 * workspace dir, sandbox mode, action gates, exec approval policies,
 * channel capabilities, and provider-specific sanitization.
 */
export interface Tool {
  /** Unique tool name (sent to the LLM) */
  name: string;
  /** Human-readable description (sent to the LLM) */
  description: string;
  /** JSON Schema for input parameters */
  inputSchema: ToolInputSchema;
  /**
   * Execute the tool with given parameters.
   *
   * OpenClaw: Tools execute within a sandbox context with permission checks.
   * The exec tool, for example, checks exec-approvals before running commands.
   * File tools check workspace bounds. Browser tools manage CDP sessions.
   */
  execute(params: Record<string, unknown>): Promise<ToolResult>;
}

/**
 * Tool registry that manages available tools.
 *
 * OpenClaw equivalent: createOpenClawCodingTools() in pi-tools.ts
 * This function builds the complete tool array by:
 *   1. Creating all tool instances with security context
 *   2. Applying layered policy filtering
 *   3. Sanitizing for provider compatibility
 *   4. Splitting into SDK tools vs custom tools
 */
export class ToolRegistry {
  private tools = new Map<string, Tool>();

  register(tool: Tool): void {
    this.tools.set(tool.name, tool);
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  /**
   * Get all tools as definitions for the LLM API.
   *
   * OpenClaw: Tool definitions are serialized and sent to the LLM
   * as part of the API request. Different providers (Anthropic, OpenAI)
   * have slightly different tool definition formats.
   */
  getToolDefinitions(): Array<{
    name: string;
    description: string;
    input_schema: ToolInputSchema;
  }> {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    }));
  }

  getAllTools(): Tool[] {
    return Array.from(this.tools.values());
  }
}
