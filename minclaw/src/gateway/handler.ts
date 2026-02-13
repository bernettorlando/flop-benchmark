/**
 * Gateway RPC Handlers - Maps to OpenClaw's server-methods/ directory.
 *
 * In OpenClaw, the gateway exposes 44 RPC methods organized in server-methods/:
 *   - chat.send / chat.history / chat.abort / chat.inject
 *   - sessions.list / sessions.patch / sessions.reset / sessions.compact
 *   - agents.create / agents.update / agents.delete / agents.list
 *   - config.get / config.set / config.apply
 *   - channels.status / channels.logout
 *   - models.list
 *   - skills.status / skills.install / skills.update
 *   - cron.add / cron.update / cron.remove / cron.run
 *   - exec-approvals.get / exec-approvals.set
 *
 * Each handler receives a GatewayRequestContext containing:
 *   - deps (resolved dependency container)
 *   - cron (CronService instance)
 *   - broadcast / broadcastToConnIds (event distribution)
 *   - nodeRegistry (connected device nodes)
 *   - chatAbortControllers / chatRunBuffers (active run tracking)
 *   - startChannel / stopChannel / markChannelLoggedOut (channel lifecycle)
 *   - loadGatewayModelCatalog (available models)
 *
 * MinClaw implements a subset of key methods: chat.send, sessions.list,
 * channels.status, and models.list.
 */

import type { AgentRunner } from "../agent/runner.js";
import type { SessionStore } from "../sessions/store.js";
import type { ChannelRegistry } from "../channels/registry.js";

/**
 * Context passed to every RPC handler.
 *
 * OpenClaw equivalent: GatewayRequestContext
 * The full OpenClaw context has 20+ fields; we keep the essential ones.
 */
export interface GatewayContext {
  agentRunner: AgentRunner;
  sessionStore: SessionStore;
  channelRegistry: ChannelRegistry;
}

export interface HandlerContext extends GatewayContext {
  clientId: string;
  broadcast: (event: string, payload: unknown) => void;
  sendToClient: (event: string, payload: unknown) => void;
}

export type RpcHandler = (
  params: Record<string, unknown>,
  ctx: HandlerContext
) => Promise<unknown>;

// ──────────────────────────────────────────────────────────────
// chat.send - The most important RPC method
// ──────────────────────────────────────────────────────────────

/**
 * Handle chat.send RPC.
 *
 * OpenClaw's chat.send handler (server-methods/chat.ts):
 * 1. Validates params (sessionKey, prompt, images, model override)
 * 2. Normalizes attachments
 * 3. Checks send policies and detects stop commands
 * 4. Creates AbortController for cancellation
 * 5. Acknowledges request immediately
 * 6. Dispatches to runEmbeddedPiAgent() asynchronously
 * 7. Streams results back via events (chat.delta, chat.tool_result, chat.done)
 */
export const handleChatSend: RpcHandler = async (params, ctx) => {
  const sessionKey = (params.sessionKey as string) || "main";
  const prompt = params.prompt as string;

  if (!prompt) {
    throw Object.assign(new Error("Missing required param: prompt"), {
      code: "INVALID_PARAMS",
    });
  }

  // Run agent asynchronously, streaming results via events
  // (OpenClaw: fire-and-forget with AbortController for cancellation)
  runAgentAsync(sessionKey, prompt, ctx);

  return { status: "accepted", sessionKey };
};

async function runAgentAsync(
  sessionKey: string,
  prompt: string,
  ctx: HandlerContext
): Promise<void> {
  try {
    await ctx.agentRunner.run({
      sessionKey,
      prompt,
      // Streaming callbacks map to OpenClaw's subscribeEmbeddedPiSession()
      // which handles onBlockReply, onToolResult, onReasoningStream
      onDelta: (text) => {
        ctx.sendToClient("chat.delta", { sessionKey, text });
      },
      onToolResult: (toolName, result) => {
        ctx.sendToClient("chat.tool_result", { sessionKey, toolName, result });
      },
      onDone: (fullResponse) => {
        ctx.sendToClient("chat.done", { sessionKey, response: fullResponse });
      },
    });
  } catch (err: any) {
    ctx.sendToClient("chat.error", {
      sessionKey,
      error: err.message,
    });
  }
}

// ──────────────────────────────────────────────────────────────
// sessions.list - List active sessions
// ──────────────────────────────────────────────────────────────

/**
 * OpenClaw equivalent: sessions.list in server-methods/
 * Returns all active sessions with metadata (key, agent, channel, last activity).
 */
export const handleSessionsList: RpcHandler = async (_params, ctx) => {
  const sessions = ctx.sessionStore.listSessions();
  return { sessions };
};

// ──────────────────────────────────────────────────────────────
// channels.status - Get channel statuses
// ──────────────────────────────────────────────────────────────

/**
 * OpenClaw equivalent: channels.status
 * Returns the runtime snapshot of all channels (connected, disconnected, error).
 */
export const handleChannelsStatus: RpcHandler = async (_params, ctx) => {
  const channels = ctx.channelRegistry.getStatus();
  return { channels };
};

// ──────────────────────────────────────────────────────────────
// Register all handlers on the gateway
// ──────────────────────────────────────────────────────────────

import type { GatewayServer } from "./server.js";

export function registerAllHandlers(gateway: GatewayServer): void {
  gateway.registerMethod("chat.send", handleChatSend);
  gateway.registerMethod("sessions.list", handleSessionsList);
  gateway.registerMethod("channels.status", handleChannelsStatus);
}
