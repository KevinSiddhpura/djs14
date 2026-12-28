import { ApplicationCommandType, Colors, TimestampStyles, time } from "discord.js";
import Command from "../../../handlers/command";
import { CreateContainer, CreateMessage } from "../../../lib/builders";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

new Command({
    name: "User Snapshot",
    type: ApplicationCommandType.User,
    category: "Context-User",
    ...USABLE_ANYWHERE,
    runContextUser: async (client, interaction) => {
        const user = interaction.targetUser;
        const joinedAt = interaction.inCachedGuild() ? interaction.targetMember?.joinedAt : null;

        const details = [
            `**User:** ${user} (\`${user.username}\`)`,
            `**Joined Discord:** ${time(user.createdAt, TimestampStyles.RelativeTime)}`,
        ];
        if (joinedAt) details.push(`**Joined server:** ${time(joinedAt, TimestampStyles.RelativeTime)}`);

        const container = new CreateContainer({ color: Colors.Aqua })
            .section({
                text: ["## User snapshot", details.join("\n")],
                accessory: { url: user.displayAvatarURL({ size: 256 }), description: "Avatar" },
            })
            .separator()
            .text(`-# User ID: ${user.id}`);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
