/**
 * Console Channel - A minimal channel for terminal-based interaction.
 *
 * In OpenClaw, each channel connects to a real messaging platform:
 *   - WhatsApp via Baileys (reverse-engineered WhatsApp Web protocol)
 *   - Telegram via grammY (Telegram Bot API framework)
 *   - Discord via discord.js
 *   - Slack via Bolt
 *   - Signal via signal-cli
 *   - iMessage via AppleScript / BlueBubbles
 *   - IRC via custom client
 *   - Google Chat via Google API
 *
 * Each channel plugin follows a common pattern:
 *   1. Authenticate with the platform (QR code, bot token, OAuth, etc.)
 *   2. Listen for incoming messages via platform SDK
 *   3. Normalize messages to MsgContext
 *   4. Apply allowlist/DM policy checks
 *   5. Route via recordInboundSession() -> gateway
 *   6. Send outbound messages, chunking to platform limits
 *
 * MinClaw's Console channel replaces all platform complexity with
 * stdin/stdout, while preserving the Channel interface contract.
 * This is analogous to OpenClaw's WebChat channel but even simpler.
 */

import * as readline from "node:readline";
import type {
  Channel,
  ChannelDock,
  ChannelStatus,
  InboundMessage,
  OutboundMessage,
} from "./types.js";

const OWNER_ID = "owner";

export class ConsoleChannel implements Channel {
  dock: ChannelDock = {
    id: "console",
    name: "Console",
    maxMessageLength: Infinity, // No limit for terminal
    supportedPeerKinds: ["direct"],
  };

  private rl: readline.Interface | null = null;
  private onMessage: ((msg: InboundMessage) => void) | null = null;
  private connectedAt: Date | null = null;
  private msgCounter = 0;

  /**
   * Start the console channel.
   *
   * OpenClaw equivalent: plugin.gateway.startAccount()
   * For WhatsApp, this involves QR code scanning + Baileys socket creation.
   * For Telegram, this starts the grammY bot with polling/webhooks.
   * For us, it just opens a readline interface on stdin.
   */
  async start(onMessage: (msg: InboundMessage) => void): Promise<void> {
    this.onMessage = onMessage;
    this.connectedAt = new Date();

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    this.rl.on("line", (line) => {
      const text = line.trim();
      if (!text) return;

      // Handle special commands (OpenClaw: in-channel commands like /status, /think, /verbose)
      if (text.startsWith("/")) {
        this.handleCommand(text);
        return;
      }

      this.msgCounter++;

      // Normalize to InboundMessage (OpenClaw: platform event -> MsgContext)
      const msg: InboundMessage = {
        id: `console-${this.msgCounter}`,
        channelId: "console",
        senderId: OWNER_ID,
        senderName: "You",
        senderIsOwner: true, // Console user is always the owner
        peerKind: "direct",
        peerId: OWNER_ID,
        text,
        timestamp: new Date(),
      };

      onMessage(msg);
    });

    console.log("[console] Channel started. Type your messages below.");
    console.log("[console] Commands: /status, /sessions, /quit\n");
    this.prompt();
  }

  /**
   * Stop the console channel.
   *
   * OpenClaw equivalent: plugin.gateway.stopAccount()
   * Platform channels close their connections gracefully here.
   */
  async stop(): Promise<void> {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    this.connectedAt = null;
  }

  /**
   * Send a message to the console (print to stdout).
   *
   * OpenClaw equivalent: Channel outbound delivery.
   * Real channels handle chunking (e.g., Discord splits at 2000 chars),
   * markdown formatting, mention resolution, and reply threading.
   */
  async send(msg: OutboundMessage): Promise<void> {
    // Chunk long messages (OpenClaw: chunks to dock.outbound.textChunkSize)
    // Console has no limit, but we demonstrate the pattern
    console.log(`\n🦞 ${msg.text}\n`);
    this.prompt();
  }

  getStatus(): ChannelStatus {
    return {
      id: this.dock.id,
      name: this.dock.name,
      state: this.rl ? "connected" : "disconnected",
      connectedAt: this.connectedAt ?? undefined,
    };
  }

  private prompt(): void {
    if (this.rl) {
      process.stdout.write("you> ");
    }
  }

  /**
   * Handle in-channel commands.
   *
   * OpenClaw equivalent: Command processing in channels/command-gating.ts
   * OpenClaw supports /status, /think, /verbose, /model, /reset, etc.
   * These commands are intercepted before reaching the agent.
   */
  private handleCommand(text: string): void {
    const cmd = text.toLowerCase().split(" ")[0];
    switch (cmd) {
      case "/quit":
      case "/exit":
        console.log("[console] Goodbye!");
        process.exit(0);
        break;
      case "/status":
        console.log("[console] Status: connected");
        console.log(`[console] Messages sent: ${this.msgCounter}`);
        break;
      case "/help":
        console.log("[console] Commands: /status, /sessions, /quit, /help");
        break;
      default:
        console.log(`[console] Unknown command: ${cmd}`);
        break;
    }
    this.prompt();
  }
}
