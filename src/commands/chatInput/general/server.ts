import { Colors } from "discord.js";
import Command from "../../../handlers/command";
import { CreateMessage } from "../../../lib/builders";

new Command({
    name: "server",
    category: "General",
    description: "Display quick server statistics.",
    runSlash: async (client, interaction) => {
        await interaction.deferReply();
        
        const guild = interaction.guild;

        if (!guild) {
            await new CreateMessage({ ephemeral: true })
                .content("This command can only be used in a server.")
                .send(interaction);
            return;
        }

        const iconURL = guild.iconURL({ size: 256 });

        await new CreateMessage({
            embeds: [
                {
                    title: `${guild.name} Overview`,
                    color: Colors.Blurple,
                    thumbnail: iconURL ? { url: iconURL } : undefined,
                    fields: [
                        { name: "Members", value: `${guild.memberCount}`, inline: true },
                        { name: "Channels", value: `${guild.channels.cache.size}`, inline: true },
                        { name: "Roles", value: `${guild.roles.cache.size}`, inline: true },
                        { name: "Created", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:R>`, inline: true },
                    ],
                    footer: { text: `Guild ID: ${guild.id}` },
                },
            ],
        }).send(interaction);
    },
});
