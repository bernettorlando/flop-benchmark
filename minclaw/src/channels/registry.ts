/**
 * Channel Registry - Maps to OpenClaw's channel registration and management.
 *
 * In OpenClaw, the channel registry (src/channels/registry.ts) defines:
 *   - ChatChannelId union type: telegram | whatsapp | discord | irc | googlechat | slack | signal | imessage
 *   - Default channel: whatsapp
 *   - Aliases: "imsg" -> imessage, "gchat" -> googlechat, etc.
 *   - normalizeAnyChannelId() also checks the plugin registry for extension channels
 *
 * The ChannelManager (src/gateway/server-channels.ts) handles lifecycle:
 *   - startChannel() resolves accounts, creates AbortControllers
 *   - stopChannel() triggers abort, calls stopAccount() hook
 *   - startChannels() iterates all plugins to start everything
 *   - getRuntimeSnapshot() aggregates current state
 *
 * MinClaw's registry manages channel instances and routes messages.
 */

import type { Channel, ChannelStatus, InboundMessage } from "./types.js";

export class ChannelRegistry {
  private channels = new Map<string, Channel>();

  /**
   * Register a channel.
   *
   * OpenClaw: Channels are registered via the plugin system.
   * Each extension (e.g., extensions/telegram/) exports a plugin
   * with a gateway.startAccount() hook that creates the channel.
   */
  register(channel: Channel): void {
    this.channels.set(channel.dock.id, channel);
  }

  /**
   * Start all registered channels.
   *
   * OpenClaw equivalent: ChannelManager.startChannels()
   * Iterates all plugins and starts each channel's accounts.
   */
  async startAll(onMessage: (msg: InboundMessage) => void): Promise<void> {
    for (const channel of this.channels.values()) {
      try {
        await channel.start(onMessage);
        console.log(`[channels] Started: ${channel.dock.name}`);
      } catch (err: any) {
        console.error(
          `[channels] Failed to start ${channel.dock.name}: ${err.message}`
        );
      }
    }
  }

  async stopAll(): Promise<void> {
    for (const channel of this.channels.values()) {
      await channel.stop();
    }
  }

  get(channelId: string): Channel | undefined {
    return this.channels.get(channelId);
  }

  /**
   * Get status of all channels.
   *
   * OpenClaw equivalent: getRuntimeSnapshot() in ChannelManager
   */
  getStatus(): ChannelStatus[] {
    return Array.from(this.channels.values()).map((ch) => ch.getStatus());
  }
}
