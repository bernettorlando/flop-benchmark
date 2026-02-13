/**
 * Agent Runner - Maps to OpenClaw's Pi Agent Runtime.
 *
 * This is the CORE of OpenClaw - the LLM execution loop that makes the
 * assistant intelligent. In OpenClaw, this is implemented across several files:
 *
 *   src/agents/pi-embedded-runner/run.ts       -> runEmbeddedPiAgent()
 *   src/agents/pi-embedded-runner/attempt.ts   -> runEmbeddedAttempt()
 *   src/agents/pi-embedded-runner/pi-embedded-subscribe.ts -> Event handling
 *
 * The OpenClaw execution flow:
 *
 *   runEmbeddedPiAgent(params)
 *     ├── Resolve workspace, model config, context windows, auth profiles
 *     ├── Profile Loop (iterate auth profiles with cooldown)
 *     │   └── Attempt Loop (retry with compaction/truncation)
 *     │       └── runEmbeddedAttempt(params)
 *     │           ├── Create sandbox context
 *     │           ├── Load skills & environment overrides
 *     │           ├── Build coding tools (createOpenClawCodingTools)
 *     │           ├── Build system prompt (buildEmbeddedSystemPrompt)
 *     │           ├── Acquire session write lock
 *     │           ├── Open SessionManager, load history
 *     │           ├── Repair & sanitize message history
 *     │           ├── Create agent session with model
 *     │           ├── Call activeSession.prompt() --> LLM API call
 *     │           ├── Subscribe to events (subscribeEmbeddedPiSession)
 *     │           ├── Handle timeout/abort
 *     │           └── Return EmbeddedRunAttemptResult
 *     ├── Error Recovery:
 *     │   ├── Context overflow -> auto-compaction (up to 3 retries)
 *     │   ├── Tool result too large -> truncation
 *     │   ├── Auth failure -> rotate profile
 *     │   ├── Rate limit -> cooldown profile, try next
 *     │   └── Unsupported thinking -> downgrade level
 *     └── Return EmbeddedPiRunResult
 *
 * The agent loop pattern (within activeSession.prompt()):
 *   1. Send system prompt + history + user message + tool definitions to LLM
 *   2. LLM responds with text and/or tool_use blocks
 *   3. If tool_use: execute each tool, collect results
 *   4. Feed tool results back to LLM as tool_result messages
 *   5. Repeat from step 2 until LLM responds with only text (no tools)
 *   6. Return final text response
 *
 * This is the "agentic loop" that makes AI assistants powerful - the LLM
 * can reason, take actions, observe results, and iterate.
 *
 * MinClaw implements this loop with the Anthropic Messages API.
 */

import type { SessionStore, SessionMessage } from "../sessions/store.js";
import type { ToolRegistry, ToolResult } from "../tools/types.js";
import { buildSystemPrompt } from "./system-prompt.js";
import type { Config } from "../config/config.js";

/** Maximum agentic turns (tool call -> result -> LLM) per run */
const MAX_TOOL_ROUNDS = 10;

export interface RunParams {
  sessionKey: string;
  prompt: string;
  images?: string[];
  /** Streaming callback for text chunks */
  onDelta?: (text: string) => void;
  /** Streaming callback for tool execution results */
  onToolResult?: (toolName: string, result: string) => void;
  /** Called when the full response is complete */
  onDone?: (fullResponse: string) => void;
}

/**
 * The Agent Runner - executes the LLM agentic loop.
 *
 * OpenClaw equivalent: runEmbeddedPiAgent() + runEmbeddedAttempt()
 *
 * This is what ties everything together:
 *   - Session history provides conversational memory
 *   - System prompt defines the agent's behavior
 *   - Tools give the agent capabilities to act
 *   - The LLM provides intelligence and reasoning
 *   - Streaming callbacks deliver real-time output to the user
 */
export class AgentRunner {
  constructor(
    private config: Config,
    private sessionStore: SessionStore,
    private toolRegistry: ToolRegistry
  ) {}

  /**
   * Run the agent for a single user message.
   *
   * This is the main entry point that orchestrates:
   *   1. Loading/creating the session
   *   2. Building the system prompt
   *   3. Preparing conversation history for the LLM
   *   4. Running the agentic loop (LLM call -> tool execution -> repeat)
   *   5. Persisting the conversation
   *   6. Streaming results to the caller
   */
  async run(params: RunParams): Promise<void> {
    const { sessionKey, prompt, onDelta, onToolResult, onDone } = params;

    // ── Step 1: Load/create session ──
    // (OpenClaw: Acquire session write lock, open SessionManager)
    const session = this.sessionStore.getOrCreate(sessionKey, "main");

    // ── Step 2: Persist user message ──
    this.sessionStore.addMessage(sessionKey, {
      role: "user",
      content: prompt,
      timestamp: Date.now(),
    });

    // ── Step 3: Build system prompt ──
    // (OpenClaw: buildEmbeddedSystemPrompt with workspace context, skills, etc.)
    const systemPrompt = buildSystemPrompt({
      agentName: this.config.agentName,
      model: this.config.model,
      workspaceDir: this.config.workspaceDir,
      toolNames: this.toolRegistry
        .getAllTools()
        .map((t) => t.name),
      channel: "console",
      senderName: "User",
    });

    // ── Step 4: Prepare messages for LLM API ──
    // (OpenClaw: Load history, repair & sanitize, apply turn limits)
    const history = this.sessionStore.getHistory(sessionKey);
    const apiMessages = this.buildApiMessages(history);

    // ── Step 5: Run the agentic loop ──
    // (OpenClaw: activeSession.prompt() -> subscribeEmbeddedPiSession)
    const fullResponse = await this.agenticLoop(
      systemPrompt,
      apiMessages,
      sessionKey,
      onDelta,
      onToolResult
    );

    // ── Step 6: Persist assistant response ──
    this.sessionStore.addMessage(sessionKey, {
      role: "assistant",
      content: fullResponse,
      timestamp: Date.now(),
    });

    onDone?.(fullResponse);
  }

  /**
   * The Agentic Loop - the heart of the AI assistant.
   *
   * OpenClaw equivalent: The prompt() -> tool execution -> re-prompt cycle
   * within runEmbeddedAttempt().
   *
   * Loop:
   *   1. Call LLM with system prompt + history + tools
   *   2. Parse response for text and tool_use blocks
   *   3. If tool_use: execute tools, add results, go to 1
   *   4. If text only: return final response
   *   5. If max rounds exceeded: return what we have
   *
   * OpenClaw also handles:
   *   - Context overflow -> auto-compaction (up to 3 retries)
   *   - Tool result too large -> truncation
   *   - Auth failure -> rotate to next API key profile
   *   - Rate limit -> cooldown and retry with backoff
   *   - Unsupported thinking level -> downgrade
   */
  private async agenticLoop(
    systemPrompt: string,
    messages: ApiMessage[],
    sessionKey: string,
    onDelta?: (text: string) => void,
    onToolResult?: (toolName: string, result: string) => void
  ): Promise<string> {
    let currentMessages = [...messages];
    let fullResponse = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      // ── Call the LLM ──
      const response = await this.callLLM(systemPrompt, currentMessages);

      // ── Process response ──
      let hasToolUse = false;
      const assistantContent: ContentBlock[] = [];
      let roundText = "";

      for (const block of response.content) {
        if (block.type === "text") {
          roundText += block.text ?? "";
          onDelta?.(block.text ?? "");
          assistantContent.push(block);
        } else if (block.type === "tool_use") {
          hasToolUse = true;
          assistantContent.push(block);

          // Execute the tool
          // (OpenClaw: pi-agent-core executes tools and collects results)
          const toolName = block.name ?? "unknown";
          const tool = this.toolRegistry.get(toolName);
          let result: ToolResult;

          if (tool) {
            console.log(`[agent] Calling tool: ${toolName}`);
            result = await tool.execute(
              block.input as Record<string, unknown>
            );
          } else {
            result = {
              content: `Unknown tool: ${toolName}`,
              isError: true,
            };
          }

          onToolResult?.(toolName, result.content);

          // Persist tool result in session
          // (OpenClaw: Tool results added to session as tool_result entries)
          this.sessionStore.addMessage(sessionKey, {
            role: "tool_result",
            content: result.content,
            toolName: toolName,
            toolCallId: block.id ?? "",
            timestamp: Date.now(),
          });
        }
      }

      fullResponse += roundText;

      // Add assistant message to conversation
      currentMessages.push({ role: "assistant", content: assistantContent });

      // If there were tool calls, add tool results and continue loop
      if (hasToolUse) {
        // Collect tool results for this round
        const toolResults: ContentBlock[] = [];
        for (const block of assistantContent) {
          if (block.type === "tool_use") {
            const tn = block.name ?? "unknown";
            const tool = this.toolRegistry.get(tn);
            const result = tool
              ? await tool.execute(block.input as Record<string, unknown>)
              : { content: `Unknown tool: ${tn}`, isError: true };

            toolResults.push({
              type: "tool_result",
              tool_use_id: block.id,
              content: result.content,
            });
          }
        }
        currentMessages.push({ role: "user", content: toolResults });
      } else {
        // No tool calls - response is complete
        break;
      }
    }

    return fullResponse;
  }

  /**
   * Call the LLM API.
   *
   * OpenClaw equivalent: The pi-ai provider abstraction layer.
   *
   * OpenClaw supports multiple providers:
   *   - Anthropic (Claude): via @anthropic-ai/sdk
   *   - OpenAI (GPT): via openai SDK
   *   - Google (Gemini): via Google AI SDK
   *   - GitHub Copilot
   *   - Many more via provider plugins
   *
   * Model resolution (model.ts) searches:
   *   1. Built-in model registry
   *   2. Inline provider configurations
   *   3. Forward-compatibility handlers (e.g., new Claude versions)
   *
   * OpenClaw also handles:
   *   - Auth profile rotation (multiple API keys with cooldowns)
   *   - Rate limit backoff
   *   - Streaming with delta throttling (150ms min between events)
   *
   * MinClaw calls the Anthropic API directly.
   */
  private async callLLM(
    systemPrompt: string,
    messages: ApiMessage[]
  ): Promise<LLMResponse> {
    const apiKey = this.config.apiKey;

    if (!apiKey) {
      // No API key - return a helpful message explaining setup
      return {
        content: [
          {
            type: "text" as const,
            text:
              "[MinClaw] No API key configured. " +
              "Set ANTHROPIC_API_KEY in your environment or in ~/.minclaw/config.json.\n\n" +
              "To get started:\n" +
              '1. Get an API key from https://console.anthropic.com\n' +
              "2. Export it: export ANTHROPIC_API_KEY=sk-ant-...\n" +
              "3. Restart MinClaw",
          },
        ],
      };
    }

    // Build the API request (Anthropic Messages API)
    const body = {
      model: this.config.model,
      max_tokens: 4096,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      tools: this.toolRegistry.getToolDefinitions(),
    };

    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorText = await response.text();
        // OpenClaw: Different error codes trigger different recovery strategies
        // - 429: Rate limit -> cooldown profile, try next
        // - 401: Auth failure -> rotate profile
        // - 413/400 with "context": Context overflow -> auto-compaction
        throw new Error(
          `API error ${response.status}: ${errorText}`
        );
      }

      const data = await response.json() as any;
      return { content: data.content || [] };
    } catch (err: any) {
      return {
        content: [
          {
            type: "text" as const,
            text: `[MinClaw] LLM API error: ${err.message}`,
          },
        ],
      };
    }
  }

  /**
   * Convert session history to LLM API message format.
   *
   * OpenClaw equivalent: History sanitization and repair in
   * runEmbeddedAttempt(). OpenClaw handles:
   *   - Orphaned tool results (tool results without matching tool calls)
   *   - Duplicate messages
   *   - Invalid message ordering
   *   - Token counting and truncation
   */
  private buildApiMessages(history: SessionMessage[]): ApiMessage[] {
    const messages: ApiMessage[] = [];

    for (const msg of history) {
      if (msg.role === "user") {
        messages.push({
          role: "user",
          content: [{ type: "text", text: msg.content }],
        });
      } else if (msg.role === "assistant") {
        messages.push({
          role: "assistant",
          content: [{ type: "text", text: msg.content }],
        });
      }
      // tool_result messages are handled within the agentic loop
    }

    return messages;
  }
}

// ──────────────────────────────────────────────────────────────
// LLM API Types (simplified from Anthropic Messages API)
// ──────────────────────────────────────────────────────────────

interface ContentBlock {
  type: "text" | "tool_use" | "tool_result";
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: string;
}

interface ApiMessage {
  role: "user" | "assistant";
  content: ContentBlock[];
}

interface LLMResponse {
  content: ContentBlock[];
}
