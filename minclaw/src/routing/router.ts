/**
 * Router & Session Key Resolution - Maps to OpenClaw's routing system.
 *
 * In OpenClaw, routing (src/routing/) resolves which agent handles a message
 * and constructs a deterministic session key for the conversation.
 *
 * Session Key Format (session-key.ts):
 *   agent:{agentId}:{channel}:{accountId}:{peerKind}:{peerId}
 *
 *   Variants:
 *     Main session:    agent:{agentId}:main
 *     Direct message:  agent:{agentId}:{channel}:{accountId}:direct:{peerId}
 *     Group:           agent:{agentId}:{channel}:{peerKind}:{peerId}
 *     Thread:          {baseSessionKey}:thread:{threadId}
 *
 *   All identifiers normalized: lowercase, [a-z0-9][a-z0-9_-]{0,63},
 *   invalid chars replaced with hyphens.
 *   Defaults: "main" (agent), "default" (account), "unknown" (channel/peer)
 *
 * Route Resolution (resolve-route.ts):
 *   resolveAgentRoute() implements hierarchical matching:
 *   1. Filter bindings by channel and account ID
 *   2. Peer match (direct, then parent inheritance)
 *   3. Guild + role match (Discord-style role-based routing)
 *   4. Guild-only match
 *   5. Team match
 *   6. Account-specific binding
 *   7. Wildcard account binding ("*")
 *   8. Default agent fallback
 *
 * MinClaw implements the session key format and a simplified routing flow.
 */

import type { InboundMessage } from "../channels/types.js";

/**
 * A resolved route tells us which agent handles the message and what
 * session key to use for conversation history.
 *
 * OpenClaw equivalent: ResolvedAgentRoute
 * Fields: agentId, channel, accountId, sessionKey, mainSessionKey, matchedBy
 */
export interface ResolvedRoute {
  agentId: string;
  channel: string;
  sessionKey: string;
  mainSessionKey: string;
  matchedBy: "peer" | "account" | "default";
}

/**
 * Normalize an identifier for use in session keys.
 *
 * OpenClaw equivalent: normalizeSessionKeySegment()
 * Rules: lowercase, replace invalid chars with hyphens,
 * max 64 chars, pattern [a-z0-9][a-z0-9_-]{0,63}
 */
function normalizeSegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64) || "unknown";
}

/**
 * Build a session key from components.
 *
 * OpenClaw equivalent: buildSessionKey() in session-key.ts
 *
 * Format: agent:{agentId}:{channel}:{accountId}:{peerKind}:{peerId}
 *
 * This deterministic key ensures that conversations with the same
 * person on the same channel always map to the same session, enabling
 * persistent conversation history.
 */
export function buildSessionKey(
  agentId: string,
  channel: string,
  accountId: string,
  peerKind: string,
  peerId: string
): string {
  return [
    "agent",
    normalizeSegment(agentId),
    normalizeSegment(channel),
    normalizeSegment(accountId),
    normalizeSegment(peerKind),
    normalizeSegment(peerId),
  ].join(":");
}

/**
 * Build the main session key for an agent.
 * The main session is the agent's default/admin session.
 */
export function buildMainSessionKey(agentId: string): string {
  return `agent:${normalizeSegment(agentId)}:main`;
}

export class Router {
  private defaultAgentId: string;

  constructor(defaultAgentId = "main") {
    this.defaultAgentId = defaultAgentId;
  }

  /**
   * Resolve the route for an inbound message.
   *
   * OpenClaw equivalent: resolveAgentRoute() in resolve-route.ts
   *
   * Full OpenClaw resolution chain:
   *   1. Filter bindings by channel and account ID
   *   2. Peer match (direct, then parent inheritance)
   *   3. Guild + role match (Discord role-based routing)
   *   4. Guild-only match
   *   5. Team match
   *   6. Account-specific binding
   *   7. Wildcard account binding ("*")
   *   8. Default agent fallback
   *
   * MinClaw: Simple default-agent routing (step 8 only).
   * In a full implementation, you'd configure agent bindings per channel/peer.
   */
  resolve(msg: InboundMessage): ResolvedRoute {
    const agentId = this.defaultAgentId;

    const sessionKey = buildSessionKey(
      agentId,
      msg.channelId,
      "default", // account ID (OpenClaw: multi-account per channel)
      msg.peerKind,
      msg.peerId
    );

    const mainSessionKey = buildMainSessionKey(agentId);

    return {
      agentId,
      channel: msg.channelId,
      sessionKey,
      mainSessionKey,
      matchedBy: "default",
    };
  }
}
