// Copy this file into src/commands/context/message/ and change the import paths to "../../../".
import { ApplicationCommandType, Colors } from "discord.js";
import Command from "../src/handlers/command";
import { CreateContainer, CreateMessage } from "../src/lib/builders";

new Command({
    name: "Example Message Command",
    type: ApplicationCommandType.Message,
    category: "Context-Message",
    runContextMessage: async (client, interaction) => {
        const message = interaction.targetMessage;

        const container = new CreateContainer({ color: Colors.Aqua })
            .text(`## Message template\nSent by ${message.author}`)
            .collapsible([{ label: "Preview", content: message.content.slice(0, 100) || "No text content" }]);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
