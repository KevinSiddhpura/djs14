import {
    MessageFlags,
    type AutocompleteInteraction,
    type ChatInputCommandInteraction,
    type Client,
    type ContextMenuCommandInteraction,
    type Interaction,
} from "discord.js";
import { findRestriction } from "../../handlers/access";
import type Command from "../../handlers/command";
import { getCollection } from "../../handlers/command";
import componentHandler from "../../handlers/interactions/componentHandler";
import modalHandler from "../../handlers/interactions/modalHandler";
import { handleRunError } from "../../lib/utils/errors";
import logger from "../../lib/utils/logger";
import type { BotEvent } from "../../types";

type CommandInteraction = ChatInputCommandInteraction | ContextMenuCommandInteraction;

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

async function runAutocomplete(client: Client<true>, interaction: AutocompleteInteraction): Promise<void> {
    try {
        await getCollection().get(interaction.commandName)?.runAutocomplete?.(client, interaction);
    } catch (error) {
        logger.error(error);
    }

    // An empty list tells the user there are no suggestions instead of showing a loading error.
    if (!interaction.responded) await interaction.respond([]).catch((error) => logger.debug(error));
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

        if (interaction.isAutocomplete()) {
            await runAutocomplete(client, interaction);
            return;
        }

        if (!interaction.isChatInputCommand() && !interaction.isContextMenuCommand()) return;

        try {
            const command = getCollection().get(interaction.commandName);
            const run = resolveHandler(client, command, interaction);

            if (!command || !run) {
                await interaction.reply({
                    content: "The command does not exist or was not updated.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const restriction = findRestriction(command, {
                user: interaction.user,
                permissions: interaction.memberPermissions,
                guild: interaction.guild,
                member: interaction.inCachedGuild() ? interaction.member : null,
                channelId: interaction.channelId,
            });
            if (restriction) {
                await interaction.reply({ content: restriction, flags: MessageFlags.Ephemeral });
                return;
            }

            await run();
        } catch (error) {
            await handleRunError(interaction, error);
        }
    },
};

export default event;
