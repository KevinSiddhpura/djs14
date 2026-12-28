import { Colors, TextInputStyle, escapeMarkdown } from "discord.js";
import Command from "../../../handlers/command";
import Database from "../../../handlers/database";
import modalHandler from "../../../handlers/interactions/modalHandler";
import { CreateContainer, CreateMessage, CreateModal } from "../../../lib/builders";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

const MODAL_ID = "feedback:submit";

const KINDS = [
    { label: "Idea", value: "idea", description: "Something new you'd like to see" },
    { label: "Bug", value: "bug", description: "Something that doesn't work" },
    { label: "Other", value: "other" },
];

const feedbackDb = new Database("feedback.db");
feedbackDb.createTable(
    "feedback_entries",
    [
        "id INTEGER PRIMARY KEY AUTOINCREMENT",
        "guildId TEXT",
        "channelId TEXT",
        "userId TEXT NOT NULL",
        "username TEXT NOT NULL",
        "topic TEXT NOT NULL",
        "details TEXT NOT NULL",
        "createdAt INTEGER NOT NULL",
    ].join(", ")
);
// Added in v4, so databases from older versions don't have them yet.
feedbackDb.addMissingColumns("feedback_entries", {
    kind: "TEXT NOT NULL DEFAULT 'other'",
    canContact: "INTEGER NOT NULL DEFAULT 0",
});

modalHandler.register(MODAL_ID, async (client, interaction) => {
    const { fields, user } = interaction;
    const kind = fields.getRadioGroup("kind", true);
    const topic = fields.getTextInputValue("topic");
    const details = fields.getTextInputValue("details");

    feedbackDb.insert("feedback_entries", {
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: user.id,
        username: user.tag,
        kind,
        topic,
        details,
        canContact: Number(fields.getCheckbox("contact")),
        createdAt: Date.now(),
    });

    const container = new CreateContainer({ color: Colors.Green })
        .text("## Thanks for your feedback")
        .text(`**${KINDS.find(({ value }) => value === kind)?.label ?? kind}:** ${escapeMarkdown(topic)}`)
        .collapsible([{ label: "What you sent", content: escapeMarkdown(details).slice(0, 3000) }]);

    await new CreateMessage({ components: [container], ephemeral: true }).send(interaction);
});

new Command({
    name: "feedback",
    category: "General",
    description: "Send an idea or report a bug.",
    ...USABLE_ANYWHERE,
    runSlash: async (client, interaction) => {
        await new CreateModal(MODAL_ID, "Feedback")
            .radioGroup({ customId: "kind", label: "What is it about?", options: KINDS })
            .textInput({
                customId: "topic",
                label: "Topic",
                placeholder: "Dark mode, slow command...",
                minLength: 3,
                maxLength: 80,
            })
            .textInput({
                customId: "details",
                label: "Details",
                style: TextInputStyle.Paragraph,
                placeholder: "Share enough details so we can act on this.",
                minLength: 10,
                maxLength: 1000,
            })
            .checkbox({ customId: "contact", label: "You can contact me about this" })
            .show(interaction);
    },
});
