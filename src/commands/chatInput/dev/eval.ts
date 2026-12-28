import { ApplicationCommandOptionType, Colors, MessageFlags, codeBlock, escapeCodeBlock } from "discord.js";
import util from "node:util";
import Command from "../../../handlers/command";
import { CreateContainer, CreateMessage } from "../../../lib/builders";

const truncate = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}...` : text);
const formatCode = (text: string, length: number) => codeBlock("js", escapeCodeBlock(truncate(text, length)));

new Command({
    name: "eval",
    description: "Evaluate JS code.",
    devOnly: true,
    category: "Dev",
    options: [{
        type: ApplicationCommandOptionType.String,
        name: "code",
        description: "The code to evaluate. It can use client and interaction.",
        required: true,
    }],
    runSlash: async (client, interaction) => {
        // Results can hold private data, so only show them to the developer.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const code = interaction.options.getString("code", true);

        let output: string;
        let failed = false;
        try {
            const result = await eval(code);
            output = typeof result === "string" ? result : util.inspect(result, { depth: 1 });
        } catch (error) {
            output = String(error);
            failed = true;
        }

        const container = new CreateContainer({ color: failed ? Colors.Red : Colors.Aqua })
            .text(failed ? "## Error" : "## Result")
            .text(formatCode(output, 2500))
            .collapsible([{ label: "Code", content: formatCode(code, 1000) }]);

        await new CreateMessage({ components: [container] }).send(interaction);
    },
});
