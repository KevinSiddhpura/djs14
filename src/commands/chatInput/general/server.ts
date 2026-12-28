import { Colors, InteractionContextType, TimestampStyles, time } from "discord.js";
import Command from "../../../handlers/command";
import { CreateContainer, CreateMessage } from "../../../lib/builders";

new Command({
    name: "server",
    category: "General",
    description: "Display quick server statistics.",
    contexts: [InteractionContextType.Guild],
    runSlash: async (client, interaction) => {
        const guild = interaction.guild;

        // The guild is missing when the app was only installed by the user, not added to the server.
        if (!guild) {
            await new CreateMessage({ content: "Add the bot to this server to use this command.", ephemeral: true })
                .send(interaction);
            return;
        }

        const title = `## ${guild.name}`;
        const details = [
            `**Members:** ${guild.memberCount}`,
            `**Channels:** ${guild.channels.cache.size}`,
            `**Roles:** ${guild.roles.cache.size}`,
            `**Created:** ${time(guild.createdAt, TimestampStyles.RelativeTime)}`,
        ].join("\n");

        const container = new CreateContainer({ color: Colors.Blurple });
        const iconURL = guild.iconURL({ size: 256 });
        if (iconURL) container.section({ text: [title, details], accessory: { url: iconURL, description: "Server icon" } });
        else container.text(title).text(details);
        container.separator().text(`-# Server ID: ${guild.id}`);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
