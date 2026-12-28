import { ApplicationCommandType, Colors, TimestampStyles, codeBlock, escapeCodeBlock, time } from "discord.js";
import Command from "../../../handlers/command";
import { CreateComponents, CreateContainer, CreateMessage } from "../../../lib/builders";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

new Command({
    name: "Message Snapshot",
    type: ApplicationCommandType.Message,
    category: "Context-Message",
    ...USABLE_ANYWHERE,
    runContextMessage: async (client, interaction) => {
        const message = interaction.targetMessage;
        const preview = message.content ? codeBlock(escapeCodeBlock(message.content.slice(0, 1000))) : "No text content";

        const container = new CreateContainer({ color: Colors.Aqua })
            .section({
                text: [
                    "## Message snapshot",
                    [
                        `**Sent by:** ${message.author} (${message.author.id})`,
                        `**Sent in:** <#${message.channelId}>`,
                        `**Sent:** ${time(message.createdAt, TimestampStyles.RelativeTime)}`,
                    ].join("\n"),
                ],
                accessory: { url: message.author.displayAvatarURL({ size: 256 }), description: "Avatar" },
            })
            .collapsible([
                { label: "Content", expanded: true, content: preview },
                {
                    label: "Details",
                    content: [
                        `**Embeds:** ${message.embeds.length}`,
                        `**Attachments:** ${message.attachments.size}`,
                        `**Reactions:** ${message.reactions.cache.size}`,
                        `**Message ID:** ${message.id}`,
                    ].join("\n"),
                },
            ])
            .row([CreateComponents.linkButton({ url: message.url, label: "Go to message" })]);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
