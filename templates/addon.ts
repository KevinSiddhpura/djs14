// Addon template
// Intended destination: /addons/<your-addon-name>.ts
// These import paths are written for files inside /addons.

import Addon from '../src/lib/utils/addonBase';
import { Colors, PermissionFlagsBits } from 'discord.js';
import { AddonCommand, AddonEvent } from '../src/lib/utils/addonBase';
import { CreateContainer, CreateMessage } from '../src/lib/builders';

class MyAddon extends Addon {
  private runtimeCounter = 0;

  constructor() {
    super({
      name: 'My Addon',
      developer: 'Your Name',
      description: 'Describe what this addon does.',
      version: '1.0.0',
      enabled: true,
    });
  }

  // This object is written to data/addons/<addon>.config.js
  buildConfig() {
    return {
      enabled: true,
      config: {
        greeting: 'Hello from My Addon',
        trackMessages: true,
      },
      lang: {
        statusTitle: 'Status',
        counterLabel: 'Counter',
      },
    };
  }

  async onLoad() {
    // Example access: this.cfg('greeting'), this.t('statusTitle')
  }

  async onEnable() {
    this.runtimeCounter = 0;
  }

  async onDisable() {}

  async onUnload() {}

  getCommands() {
    return [
      new AddonCommand({
        name: 'my-addon-hello',
        description: 'Reply with addon greeting from config',
        owner: this.metadata.name,
        runSlash: async (client, interaction) => {
          const text = this.cfg('greeting', 'Hello');
          await interaction.reply(text);
        },
      }),

      new AddonCommand({
        name: 'my-addon-status',
        description: 'Show addon runtime status',
        defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
        owner: this.metadata.name,
        runSlash: async (client, interaction) => {
          const title = this.t('statusTitle', 'Status');
          const label = this.t('counterLabel', 'Counter');

          const container = new CreateContainer({ color: Colors.Blurple })
            .text(`## ${title}`)
            .text(`**${label}:** ${this.runtimeCounter}`);

          await new CreateMessage({ components: [container], ephemeral: true }).send(interaction);
        },
      }),
    ];
  }

  getEvents() {
    return [
      new AddonEvent({
        name: 'messageCreate',
        once: false,
        owner: this.metadata.name,
        description: 'Track message count when enabled in config',
        execute: (message) => {
          if (message.author.bot) return;
          if (!this.cfg('trackMessages', true)) return;

          this.runtimeCounter += 1;
        },
      }),
    ];
  }
}

export default MyAddon;
