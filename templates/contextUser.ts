// Copy this file into src/commands/context/user/ and change the import paths to "../../../".
import { ApplicationCommandType, Colors, TimestampStyles, time } from "discord.js";
import Command from "../src/handlers/command";
import { CreateContainer, CreateMessage } from "../src/lib/builders";

new Command({
    name: "Example User Command",
    type: ApplicationCommandType.User,
    category: "Context-User",
    runContextUser: async (client, interaction) => {
        const user = interaction.targetUser;

        const container = new CreateContainer({ color: Colors.Aqua }).section({
            text: ["## User template", `${user} joined Discord ${time(user.createdAt, TimestampStyles.RelativeTime)}.`],
            accessory: { url: user.displayAvatarURL(), description: "Avatar" },
        });

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
