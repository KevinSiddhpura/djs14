// Copy this file into src/commands/chatInput/<category>/ and change the import paths to "../../../".
import { ButtonStyle, Colors } from "discord.js";
import Command from "../src/handlers/command";
import componentHandler from "../src/handlers/interactions/componentHandler";
import { CreateComponents, CreateContainer, CreateMessage } from "../src/lib/builders";

componentHandler.register("example:hello", async (client, interaction) => {
    await new CreateMessage({ content: "Hello!", ephemeral: true }).send(interaction);
});

new Command({
    name: "example",
    category: "General",
    description: "Example slash command template.",
    runSlash: async (client, interaction) => {
        const container = new CreateContainer({ color: Colors.Aqua }).section({
            text: ["## Slash command template", "Press the button to test the component handler."],
            accessory: CreateComponents.button({
                customId: "example:hello",
                label: "Say hello",
                style: ButtonStyle.Primary,
            }),
        });

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
