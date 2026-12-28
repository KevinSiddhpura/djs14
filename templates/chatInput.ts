import { Colors } from "discord.js";
import Command from "../src/handlers/command";
import { CreateMessage } from "../src/lib/builders";

new Command({
    name: "example",
    category: "General",
    description: "Example slash command template.",
    runSlash: async (client, interaction) => {
        await new CreateMessage({
            embeds: [
                {
                    title: "Slash Command Template",
                    description: "Copy this file into src/commands/chatInput/<category>/ and customize it.",
                    color: Colors.Aqua,
                    timestamp: new Date(),
                },
            ],
        }).send(interaction);
    },
});
