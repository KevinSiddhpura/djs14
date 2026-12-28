import { ApplicationCommandType } from "discord.js";
import Command, { type CommandOptions } from "../../handlers/command";

export interface AddonCommandOptions extends Omit<CommandOptions, "category" | "type" | "description" | "runSlash"> {
  description: string;
  runSlash: NonNullable<CommandOptions["runSlash"]>;
  category?: string;
  /** Name of the addon that owns this command. */
  owner?: string;
}

/**
 * AddonCommand - Simplified command class for addon developers
 * Extends the base Command class with sensible addon defaults
 *
 * Usage:
 * new AddonCommand({
 *   name: 'addon-hello',
 *   description: 'Say hello',
 *   runSlash: async (client, interaction) => {
 *     await interaction.reply('Hello!');
 *   }
 * });
 */
class AddonCommand extends Command {
  constructor({ owner = 'Unknown Addon', ...options }: AddonCommandOptions) {
    // Validate required fields
    if (!options.name) throw new Error('AddonCommand: Missing required field "name"');
    if (!options.description) throw new Error('AddonCommand: Missing required field "description"');
    if (!options.runSlash) throw new Error('AddonCommand: Missing required field "runSlash"');

    super({ category: 'Addon', ...options, type: ApplicationCommandType.ChatInput });

    // Mark this command as from an addon
    this.addon = owner;
  }
}

export default AddonCommand;
