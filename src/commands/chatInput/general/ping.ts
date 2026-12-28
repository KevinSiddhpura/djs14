import { Colors } from "discord.js";
import Command from "../../../handlers/command";
import { CreateContainer, CreateMessage } from "../../../lib/builders";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

new Command({
    name: "ping",
    category: "General",
    description: "Check bot and API latency.",
    ...USABLE_ANYWHERE,
    runSlash: async (client, interaction) => {
        const startedAt = Date.now();
        await interaction.deferReply();
        const roundTrip = Date.now() - startedAt;

        // discord.js reports -1 until the first heartbeat.
        const webSocket = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)}ms` : "Not measured yet";

        const container = new CreateContainer({ color: Colors.Green })
            .text("## Pong")
            .text(`**Round trip:** ${roundTrip}ms\n**WebSocket:** ${webSocket}`);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
