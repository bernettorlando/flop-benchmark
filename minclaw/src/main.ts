#!/usr/bin/env npx tsx
/**
 * MinClaw - Minimal Educational Reimplementation of OpenClaw
 * ============================================================
 *
 * OpenClaw (https://github.com/openclaw/openclaw) is a personal AI assistant
 * platform that runs locally and connects to 13+ messaging channels.
 *
 * MinClaw recreates the core architecture in ~1000 lines of TypeScript,
 * mapping each component to its OpenClaw equivalent for educational purposes.
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                    ARCHITECTURE OVERVIEW                        │
 * │                                                                 │
 * │  OpenClaw (TypeScript)              MinClaw (TypeScript)        │
 * │  ───────────────────                ────────────────────        │
 * │  Gateway WebSocket Server    →  gateway/server.ts               │
 * │  Protocol v3 (TypeBox/AJV)   →  gateway/protocol.ts             │
 * │  44 RPC Methods              →  gateway/handler.ts              │
 * │  Channel Plugins (35+)       →  channels/console-channel.ts     │
 * │  Channel Registry + Dock     →  channels/registry.ts + types.ts │
 * │  Session Key Resolution      →  routing/router.ts               │
 * │  SessionManager (file-based) →  sessions/store.ts               │
 * │  Pi Agent Runtime            →  agent/runner.ts                 │
 * │  System Prompt Builder       →  agent/system-prompt.ts          │
 * │  40+ Agent Tools             →  tools/builtin.ts                │
 * │  Tool Security Policies      →  tools/types.ts                  │
 * │  Config System (136 files)   →  config/config.ts                │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Message Flow (same as OpenClaw):
 *
 *   User types message
 *     → Channel receives it (Console/WhatsApp/Telegram/Discord/...)
 *       → Normalize to InboundMessage
 *         → Router resolves session key (agent:channel:account:peer)
 *           → Gateway dispatches to Agent Runner
 *             → Build system prompt (SOUL.md + tools + context)
 *               → Load session history
 *                 → LLM API call (system + history + tools)
 *                   → If tool_use: execute tool → feed result → re-prompt
 *                   → If text: stream response back
 *                     → Channel sends outbound message
 *                       → User sees response
 *
 * Usage:
 *   # Install dependencies
 *   npm install
 *
 *   # Set your API key
 *   export ANTHROPIC_API_KEY=sk-ant-...
 *
 *   # Run in chat mode (direct console interaction)
 *   npm start
 *
 *   # Run as gateway server (WebSocket mode for external clients)
 *   npm run gateway
 *
 * Configuration:
 *   ~/.minclaw/config.json    - Settings (model, agent name, port)
 *   ~/.minclaw/sessions/      - Conversation history files
 *   ~/.minclaw/SOUL.md        - Agent personality (optional)
 *   ~/.minclaw/TOOLS.md       - Custom tool instructions (optional)
 */

import { loadConfig } from "./config/config.js";
import { GatewayServer } from "./gateway/server.js";
import { registerAllHandlers } from "./gateway/handler.js";
import { ChannelRegistry } from "./channels/registry.js";
import { ConsoleChannel } from "./channels/console-channel.js";
import { Router } from "./routing/router.js";
import { SessionStore } from "./sessions/store.js";
import { ToolRegistry } from "./tools/types.js";
import { registerBuiltinTools } from "./tools/builtin.js";
import { AgentRunner } from "./agent/runner.js";
import type { InboundMessage } from "./channels/types.js";

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--mode")
    ? args[args.indexOf("--mode") + 1]
    : "chat";

  console.log("╔══════════════════════════════════════╗");
  console.log("║  MinClaw - Minimal OpenClaw          ║");
  console.log("║  Educational AI Assistant Platform    ║");
  console.log("╚══════════════════════════════════════╝");
  console.log();

  // ── Load configuration ──
  // (OpenClaw: Extensive config loading from ~/.openclaw/openclaw.json)
  const config = loadConfig();
  console.log(`[config] Model: ${config.model}`);
  console.log(`[config] Workspace: ${config.workspaceDir}`);
  console.log(`[config] API key: ${config.apiKey ? "set" : "NOT SET"}`);
  console.log();

  // ── Initialize core systems ──
  // (OpenClaw: Dependency injection container resolves all services)

  // Session store (OpenClaw: SessionManager with file-based persistence)
  const sessionStore = new SessionStore(config.workspaceDir);

  // Tool registry (OpenClaw: createOpenClawCodingTools with security policies)
  const toolRegistry = new ToolRegistry();
  registerBuiltinTools(toolRegistry, config.workspaceDir);
  console.log(
    `[tools] Registered: ${toolRegistry.getAllTools().map((t) => t.name).join(", ")}`
  );

  // Agent runner (OpenClaw: Pi Agent Runtime with LLM execution loop)
  const agentRunner = new AgentRunner(config, sessionStore, toolRegistry);

  // Router (OpenClaw: resolveAgentRoute with hierarchical matching)
  const router = new Router("main");

  // Channel registry (OpenClaw: ChannelManager with 35+ channel plugins)
  const channelRegistry = new ChannelRegistry();

  if (mode === "gateway") {
    // ── Gateway Mode ──
    // Start WebSocket server for external clients (WebChat, mobile apps, etc.)
    // (OpenClaw: startGatewayServer() -> boot sequence -> start channels)
    const gateway = new GatewayServer({
      agentRunner,
      sessionStore,
      channelRegistry,
    });
    registerAllHandlers(gateway);
    await gateway.start(config.gatewayPort);
    console.log(
      `[gateway] Ready! Connect via ws://127.0.0.1:${config.gatewayPort}`
    );
  } else {
    // ── Chat Mode ──
    // Direct console interaction (simplest possible channel)

    /**
     * Message handler - the central routing function.
     *
     * OpenClaw's inbound message flow:
     *   1. Channel receives platform event
     *   2. Normalize to MsgContext
     *   3. Allowlist + DM policy check
     *   4. Record inbound session
     *   5. Route resolution (channel + account + peer -> agent + sessionKey)
     *   6. Dispatch to chat.send handler
     *   7. Agent runner executes (system prompt + history + LLM + tools)
     *   8. Stream results back via channel
     */
    const handleMessage = async (msg: InboundMessage) => {
      // Step 1: Route resolution
      const route = router.resolve(msg);
      console.log(`[router] Session: ${route.sessionKey}`);

      // Step 2: Run agent (the agentic LLM loop)
      const channel = channelRegistry.get(msg.channelId);

      await agentRunner.run({
        sessionKey: route.sessionKey,
        prompt: msg.text,
        onDelta: (text) => {
          // Real-time streaming (OpenClaw: chat.delta events via WebSocket)
          // Console channel receives the full response via onDone
        },
        onToolResult: (toolName, result) => {
          // Tool execution notification
          // (OpenClaw: chat.tool_result events, verbosity-gated)
          console.log(`[tool:${toolName}] ${result.slice(0, 200)}`);
        },
        onDone: async (fullResponse) => {
          // Send response back through the channel
          // (OpenClaw: onBlockReply -> channel outbound -> platform delivery)
          if (channel) {
            await channel.send({
              peerId: msg.senderId,
              text: fullResponse,
              replyToId: msg.id,
            });
          }
        },
      });
    };

    // Register and start the console channel
    const consoleChannel = new ConsoleChannel();
    channelRegistry.register(consoleChannel);
    await channelRegistry.startAll(handleMessage);
  }
}

// ── Entry point ──
// (OpenClaw: CLI entry via `openclaw` command, with subcommands like
//  `openclaw onboard`, `openclaw chat`, `openclaw gateway`, etc.)
main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
