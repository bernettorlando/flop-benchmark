/**
 * Gateway WebSocket Server - Maps to OpenClaw's Gateway control plane.
 *
 * In OpenClaw, the gateway is the central orchestrator:
 *   - Binds to ws://127.0.0.1:18789 (loopback only for security)
 *   - Entry point: startGatewayServer() in src/gateway/server.impl.ts
 *   - Boot sequence (boot.ts): loadBootFile() -> generateBootSessionId() ->
 *     runBootOnce() -> start channels -> init cron -> load plugins
 *
 * The gateway manages:
 *   - WebSocket connections from clients (CLI, WebChat, macOS app, iOS/Android)
 *   - 44 RPC methods across server-methods/ files (chat.*, sessions.*, agents.*,
 *     config.*, channels.*, models.*, skills.*, cron.*, etc.)
 *   - Event broadcasting to connected clients with throttled deltas (150ms min)
 *   - Channel lifecycle (start/stop/logout)
 *   - GatewayRequestContext with deps, cron, broadcast, nodeRegistry, etc.
 *
 * MinClaw implements the core WebSocket server with the request/response/event
 * frame protocol and a subset of key RPC methods.
 */

import { WebSocketServer, WebSocket } from "ws";
import {
  RequestFrame,
  ResponseFrame,
  EventFrame,
  encodeFrame,
  decodeFrame,
  type HelloOk,
} from "./protocol.js";
import type { RpcHandler, GatewayContext } from "./handler.js";

const DEFAULT_PORT = 18789; // Same as OpenClaw's default
const TICK_INTERVAL_MS = 30000; // Heartbeat interval

/**
 * A connected WebSocket client.
 *
 * OpenClaw tracks connections with connId, client metadata, capabilities,
 * and device auth state. The server maintains a Set of active connections
 * for event broadcasting.
 */
interface ConnectedClient {
  id: string;
  ws: WebSocket;
  name: string;
  connectedAt: Date;
}

export class GatewayServer {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, ConnectedClient>();
  private handlers = new Map<string, RpcHandler>();
  private eventSeq = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private context: GatewayContext;

  constructor(context: GatewayContext) {
    this.context = context;
  }

  /**
   * Register an RPC method handler.
   *
   * OpenClaw equivalent: Each file in server-methods/ exports a handler
   * that gets registered with the gateway. 44 method handlers total.
   * Key methods: chat.send, chat.abort, sessions.list, sessions.patch,
   * agents.list, config.get, channels.status, models.list, skills.status
   */
  registerMethod(method: string, handler: RpcHandler): void {
    this.handlers.set(method, handler);
  }

  /**
   * Start the WebSocket server.
   *
   * OpenClaw equivalent: startGatewayServer() in server.impl.ts
   * Binds to loopback, initializes boot sequence, starts channels.
   */
  async start(port = DEFAULT_PORT): Promise<void> {
    return new Promise((resolve) => {
      this.wss = new WebSocketServer({ port, host: "127.0.0.1" });

      this.wss.on("connection", (ws) => this.handleConnection(ws));

      this.wss.on("listening", () => {
        console.log(
          `[gateway] WebSocket server listening on ws://127.0.0.1:${port}`
        );

        // Start heartbeat timer (OpenClaw: TickEvent with configurable interval)
        this.tickTimer = setInterval(() => this.broadcastTick(), TICK_INTERVAL_MS);

        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (this.tickTimer) clearInterval(this.tickTimer);
    for (const client of this.clients.values()) {
      client.ws.close();
    }
    this.clients.clear();
    return new Promise((resolve) => {
      if (this.wss) this.wss.close(() => resolve());
      else resolve();
    });
  }

  /**
   * Handle a new WebSocket connection.
   *
   * OpenClaw's connection flow:
   * 1. Client sends ConnectParams (protocol version, client metadata, device auth)
   * 2. Server validates, negotiates protocol version
   * 3. Server sends HelloOk (server info, available methods/events, initial state)
   * 4. Connection enters active state, ready for RPC
   */
  private handleConnection(ws: WebSocket): void {
    const clientId = `conn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const client: ConnectedClient = {
      id: clientId,
      ws,
      name: "unknown",
      connectedAt: new Date(),
    };
    this.clients.set(clientId, client);

    // Send HelloOk (OpenClaw: negotiated protocol version, server info, methods)
    const hello: HelloOk = {
      serverId: "minclaw-gateway",
      version: "0.1.0",
      methods: Array.from(this.handlers.keys()),
      events: ["chat.delta", "chat.tool_result", "chat.done", "tick"],
    };
    this.sendEvent(ws, "hello", hello);

    console.log(`[gateway] Client connected: ${clientId}`);

    ws.on("message", (data) => this.handleMessage(client, data.toString()));

    ws.on("close", () => {
      this.clients.delete(clientId);
      console.log(`[gateway] Client disconnected: ${clientId}`);
    });

    ws.on("error", (err) => {
      console.error(`[gateway] WebSocket error for ${clientId}:`, err.message);
    });
  }

  /**
   * Handle an incoming message from a client.
   *
   * OpenClaw's message flow:
   * 1. Decode frame (AJV validates against TypeBox schema)
   * 2. If RequestFrame: look up method handler, execute, send ResponseFrame
   * 3. Method handlers receive GatewayRequestContext with deps, broadcast, etc.
   */
  private async handleMessage(
    client: ConnectedClient,
    rawData: string
  ): Promise<void> {
    const frame = decodeFrame(rawData);
    if (!frame) {
      console.error(`[gateway] Invalid frame from ${client.id}`);
      return;
    }

    if (frame.type !== "req") return; // Only handle requests

    const request = frame as RequestFrame;
    const handler = this.handlers.get(request.method);

    if (!handler) {
      // OpenClaw: Returns error with code "METHOD_NOT_FOUND"
      const response: ResponseFrame = {
        type: "res",
        id: request.id,
        ok: false,
        error: {
          code: "METHOD_NOT_FOUND",
          message: `Unknown method: ${request.method}`,
        },
      };
      client.ws.send(encodeFrame(response));
      return;
    }

    try {
      const result = await handler(request.params || {}, {
        ...this.context,
        clientId: client.id,
        broadcast: (event: string, payload: unknown) =>
          this.broadcast(event, payload),
        sendToClient: (event: string, payload: unknown) =>
          this.sendEvent(client.ws, event, payload),
      });

      const response: ResponseFrame = {
        type: "res",
        id: request.id,
        ok: true,
        payload: result,
      };
      client.ws.send(encodeFrame(response));
    } catch (err: any) {
      const response: ResponseFrame = {
        type: "res",
        id: request.id,
        ok: false,
        error: {
          code: err.code || "INTERNAL_ERROR",
          message: err.message || "Unknown error",
          retryable: err.retryable ?? false,
        },
      };
      client.ws.send(encodeFrame(response));
    }
  }

  /**
   * Broadcast an event to all connected clients.
   *
   * OpenClaw equivalent: broadcast() and broadcastToConnIds() in
   * GatewayRequestContext. Used for streaming chat deltas, tool results,
   * session updates, and channel status changes.
   *
   * In OpenClaw, events are throttled (150ms min between deltas) to avoid
   * overwhelming clients during fast LLM streaming.
   */
  broadcast(event: string, payload: unknown): void {
    this.eventSeq++;
    const frame: EventFrame = {
      type: "event",
      event,
      payload,
      seq: this.eventSeq,
    };
    const encoded = encodeFrame(frame);
    for (const client of this.clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(encoded);
      }
    }
  }

  private sendEvent(ws: WebSocket, event: string, payload: unknown): void {
    this.eventSeq++;
    const frame: EventFrame = {
      type: "event",
      event,
      payload,
      seq: this.eventSeq,
    };
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encodeFrame(frame));
    }
  }

  /**
   * Heartbeat tick broadcast.
   *
   * OpenClaw equivalent: TickEvent with timestamp, sent at configurable interval.
   * Clients use this to detect connection liveness and sync state.
   */
  private broadcastTick(): void {
    this.broadcast("tick", { timestamp: Date.now() });
  }
}
