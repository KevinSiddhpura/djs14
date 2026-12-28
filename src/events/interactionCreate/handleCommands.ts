import {
    MessageFlags,
    PermissionFlagsBits,
    type ChatInputCommandInteraction,
    type Client,
    type ContextMenuCommandInteraction,
    type Interaction,
} from "discord.js";
import config from "../../config";
import type Command from "../../handlers/command";
import { getCollection } from "../../handlers/command";
import componentHandler from "../../handlers/interactions/componentHandler";
import modalHandler from "../../handlers/interactions/modalHandler";
import Utils from "../../lib/utils";
import logger from "../../lib/utils/logger";
import type { BotEvent } from "../../types";

type CommandInteraction = ChatInputCommandInteraction | ContextMenuCommandInteraction;

/** Return the reason the user may not run the command here, or null when they may. */
function findRestriction(command: Command, interaction: CommandInteraction): string | null {
    const isDev = config.devs.includes(interaction.user.id);

    if (!command.enabled) return "This command is disabled.";
    if (command.devOnly && !isDev) return "This command is only for developers.";

    if (command.adminOnly && !isDev && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return "This command is only for administrators.";
    }

    if (command.allowedChannels.length > 0) {
        const { guild, channelId } = interaction;
        const isAllowed = guild && command.allowedChannels.some((input) => Utils.findChannel(input, guild)?.id === channelId);
        if (!isAllowed) {
            return `This command can only be used in the following channels: ${command.allowedChannels.join(", ")}`;
        }
    }

    if (command.allowedRoles.length > 0) {
        const isAllowed = interaction.inCachedGuild() && command.allowedRoles.some((input) => {
            const role = Utils.findRole(input, interaction.guild);
            return role && interaction.member.roles.cache.has(role.id);
        });
        if (!isAllowed) {
            return `This command can only be used by the following roles: ${command.allowedRoles.join(", ")}`;
        }
    }

    return null;
}

/** Pick the handler that matches the interaction type. */
function resolveHandler(client: Client<true>, command: Command | undefined, interaction: CommandInteraction) {
    if (interaction.isChatInputCommand()) {
        return command?.runSlash && (() => command.runSlash?.(client, interaction));
    }
    if (interaction.isUserContextMenuCommand()) {
        return command?.runContextUser && (() => command.runContextUser?.(client, interaction));
    }
    if (interaction.isMessageContextMenuCommand()) {
        return command?.runContextMessage && (() => command.runContextMessage?.(client, interaction));
    }
    return undefined;
}

const event: BotEvent = {
    /** Route every interaction to the matching component, modal or command handler. */
    run: async (client: Client<true>, interaction: Interaction) => {
        if (interaction.isMessageComponent()) {
            await componentHandler.handle(client, interaction);
            return;
        }

        if (interaction.isModalSubmit()) {
            await modalHandler.handle(client, interaction);
            return;
        }

        try {
            if (interaction.isAutocomplete()) {
                const command = getCollection().get(interaction.commandName);
                if (command?.runAutocomplete) await command.runAutocomplete(client, interaction);
                else await interaction.respond([]);
                return;
            }

            if (!interaction.isChatInputCommand() && !interaction.isContextMenuCommand()) return;

            const command = getCollection().get(interaction.commandName);
            const run = resolveHandler(client, command, interaction);

            if (!command || !run) {
                await interaction.reply({
                    content: "The command does not exist or was not updated.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const restriction = findRestriction(command, interaction);
            if (restriction) {
                await interaction.reply({ content: restriction, flags: MessageFlags.Ephemeral });
                return;
            }

            await run();
        } catch (error) {
            logger.error(error);
        }
    },
};

export default event;
