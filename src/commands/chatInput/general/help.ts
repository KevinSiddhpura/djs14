import { ApplicationCommandOptionType, ApplicationCommandType, Colors, type BaseInteraction } from "discord.js";
import { isDeveloper } from "../../../handlers/access";
import Command, { getCommands } from "../../../handlers/command";
import Pagination from "../../../handlers/pagination";
import { CreateContainer, CreateMessage } from "../../../lib/builders";
import Utils from "../../../lib/utils";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

const COMMANDS_PER_PAGE = 6;

/** Leave out commands the user could never run. */
function getVisibleCommands({ user, memberPermissions }: BaseInteraction): Command[] {
    const isDev = isDeveloper(user.id);

    return getCommands().filter(
        (command) =>
            command.enabled &&
            (isDev || !command.devOnly) &&
            (isDev || !command.adminOnly || memberPermissions?.has("Administrator"))
    );
}

function describe(command: Command): string {
    if (command.type === ApplicationCommandType.ChatInput) return `**/${command.name}**\n${command.description}`;
    const target = command.type === ApplicationCommandType.User ? "user" : "message";
    return `**${command.name}**\nRight-click a ${target}, then choose Apps.`;
}

new Command({
    name: "help",
    category: "General",
    description: "Browse all available commands.",
    ...USABLE_ANYWHERE,
    options: [
        {
            type: ApplicationCommandOptionType.String,
            name: "category",
            description: "Filter commands by category",
            required: false,
            autocomplete: true,
        },
    ],
    runAutocomplete: async (client, interaction) => {
        const focused = interaction.options.getFocused().toLowerCase();
        const categories = [...new Set(getVisibleCommands(interaction).map((command) => command.category))].sort();

        await interaction.respond(
            categories
                .filter((category) => category.toLowerCase().includes(focused))
                .slice(0, 25)
                .map((category) => ({ name: category, value: category }))
        );
    },
    runSlash: async (client, interaction) => {
        const selectedCategory = interaction.options.getString("category");
        const visible = getVisibleCommands(interaction)
            .filter((command) => !selectedCategory || command.category === selectedCategory)
            .sort((a, b) => a.name.localeCompare(b.name));

        if (!visible.length) {
            await new CreateMessage({ ephemeral: true })
                .content("No commands found for that category.")
                .send(interaction);
            return;
        }

        const title = selectedCategory ? `## Help: ${selectedCategory}` : "## Help";
        const chunks = Utils.splitArray(visible, COMMANDS_PER_PAGE);
        const pages = chunks.map((chunk, index) => ({
            components: [
                new CreateContainer({ color: Colors.Blurple })
                    .text(title)
                    .text(chunk.map(describe).join("\n\n"))
                    .separator()
                    .text(`-# Page ${index + 1} of ${chunks.length}`),
            ],
        }));

        await new Pagination(interaction, pages).paginate();
    },
});
