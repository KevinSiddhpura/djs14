import { ApplicationCommandType, Colors } from "discord.js";
import { CreateMessage } from "../../../lib/builders";
import Command from "../../../handlers/command";

new Command({
    name: "User Snapshot",
    type: ApplicationCommandType.User,
    category: "Context-User",
    runContextUser: async (client, interaction) => {
        await interaction.deferReply();

        const user = interaction.targetUser;
        const joinedTimestamp = interaction.inCachedGuild() ? interaction.targetMember?.joinedTimestamp : null;

        return new CreateMessage({
            embeds: [
                {
                    title: "User Snapshot",
                    color: Colors.Aqua,
                    description: [
                        `> **User: ** <@${user.id}> (\`${user.username}\`)`,
                        `> **Joined Server**: ${joinedTimestamp ? `<t:${Math.floor(joinedTimestamp / 1000)}:R>` : "Unknown"}`,
                        `> **Joined Discord**: <t:${(user.createdTimestamp / 1000).toFixed(0)}:R>`,
                    ].join("\n"),
                    thumbnail: {
                        url: user.displayAvatarURL(),
                    },
                    footer: {
                        text: `ID: ${user.id}`,
                        iconURL: user.displayAvatarURL(),
                    },
                    timestamp: new Date(),
                }
            ],
        }).send(interaction);
    }
});
