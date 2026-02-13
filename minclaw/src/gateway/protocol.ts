/**
 * Gateway WebSocket Protocol - Maps to OpenClaw's Gateway Protocol v3.
 *
 * OpenClaw's gateway uses a binary-efficient WebSocket protocol defined in
 * src/gateway/protocol/schema/ with 17 schema files using @sinclair/typebox.
 * The protocol validates frames with AJV (100+ compiled validators).
 *
 * The protocol has three frame types:
 *   - RequestFrame:  Client -> Server (RPC calls)
 *   - ResponseFrame: Server -> Client (RPC responses)
 *   - EventFrame:    Server -> Client (push notifications)
 *
 * OpenClaw's handshake includes protocol version negotiation, device auth
 * with public key signatures, capability exchange, and initial state snapshots.
 *
 * MinClaw simplifies to JSON-based frames with the same three types,
 * preserving the request/response/event architecture.
 */

// ──────────────────────────────────────────────────────────────
// Frame Types (maps to OpenClaw's frames.ts schema)
// ──────────────────────────────────────────────────────────────

/**
 * Client -> Server: RPC request.
 *
 * OpenClaw equivalent: RequestFrame
 * Fields: type:"req", id (monotonic), method, params?
 */
export interface RequestFrame {
  type: "req";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

/**
 * Server -> Client: RPC response.
 *
 * OpenClaw equivalent: ResponseFrame
 * Fields: type:"res", id (matching request), ok (success flag), payload?, error?
 */
export interface ResponseFrame {
  type: "res";
  id: number;
  ok: boolean;
  payload?: unknown;
  error?: ProtocolError;
}

/**
 * Server -> Client: Push event (no request needed).
 *
 * OpenClaw equivalent: EventFrame
 * Used for: chat streaming deltas, tool results, session updates, heartbeats.
 * In OpenClaw, events include seq (sequence number) and stateVersion for
 * ordering and cache invalidation.
 */
export interface EventFrame {
  type: "event";
  event: string;
  payload?: unknown;
  seq?: number;
}

/**
 * Error shape for protocol errors.
 *
 * OpenClaw equivalent: GatewayError
 * Includes retryable flag and retryAfterMs for rate-limit backoff.
 */
export interface ProtocolError {
  code: string;
  message: string;
  retryable?: boolean;
  retryAfterMs?: number;
}

export type Frame = RequestFrame | ResponseFrame | EventFrame;

// ──────────────────────────────────────────────────────────────
// Serialization (OpenClaw uses JSON with AJV schema validation)
// ──────────────────────────────────────────────────────────────

export function encodeFrame(frame: Frame): string {
  return JSON.stringify(frame);
}

export function decodeFrame(data: string): Frame | null {
  try {
    const parsed = JSON.parse(data);
    if (parsed && typeof parsed.type === "string") {
      return parsed as Frame;
    }
    return null;
  } catch {
    return null;
  }
}

// ──────────────────────────────────────────────────────────────
// Handshake types (simplified from OpenClaw's ConnectParams/HelloOk)
// ──────────────────────────────────────────────────────────────

/**
 * OpenClaw's ConnectParams include: protocol version range, client metadata
 * (id, displayName, version, platform, deviceFamily), capabilities,
 * and optional device auth (id, publicKey, signature).
 */
export interface ConnectParams {
  clientId: string;
  clientName: string;
}

/**
 * OpenClaw's HelloOk includes: negotiated protocol version, server info
 * (version, commit, connId), available methods/events, initial state snapshot,
 * policy constraints (maxPayload, maxBufferedBytes, tickIntervalMs).
 */
export interface HelloOk {
  serverId: string;
  version: string;
  methods: string[];
  events: string[];
}
