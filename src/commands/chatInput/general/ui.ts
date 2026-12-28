import {
    ButtonStyle,
    Colors,
    escapeMarkdown,
    type MessageComponentInteraction,
    type StringSelectMenuInteraction,
} from "discord.js";
import Command from "../../../handlers/command";
import componentHandler from "../../../handlers/interactions/componentHandler";
import modalHandler from "../../../handlers/interactions/modalHandler";
import { CreateComponents, CreateContainer, CreateMessage, CreateModal } from "../../../lib/builders";
import { USABLE_ANYWHERE } from "../../../lib/utils/contexts";

const THEMES: Record<string, { label: string; color: number }> = {
    aqua: { label: "Aqua", color: Colors.Aqua },
    amber: { label: "Amber", color: Colors.Gold },
    emerald: { label: "Emerald", color: Colors.Green },
};

const DOCS_URL = "https://docs.discord.com/developers/components/reference";

// Custom IDs look like ui:<action>:<ownerId>.
const id = (action: string, ownerId: string) => `ui:${action}:${ownerId}`;

function buildPanel(ownerId: string, theme = "aqua"): CreateMessage {
    const menu = CreateComponents.overflowMenu([
        {
            label: "Panel",
            items: [
                { customId: id("reset", ownerId), label: "Reset", description: "Go back to the first theme" },
                { customId: id("close", ownerId), label: "Close", danger: true },
            ],
        },
        { items: [{ url: DOCS_URL, label: "Component docs" }] },
    ]);

    const container = new CreateContainer({ color: THEMES[theme].color })
        .section({
            text: ["## UI playground", "Try the components this template supports."],
            accessory: menu,
        })
        .separator()
        .collapsible([
            { label: "Collapsible text", description: "Open me", content: "Collapsibles keep long messages short." },
            {
                label: "Collapsible controls",
                content: (item) =>
                    item
                        .text("Any content except another collapsible fits in here.")
                        .row([CreateComponents.button({ customId: id("hello", ownerId), label: "Say hello" })]),
            },
        ])
        .row([
            CreateComponents.stringMenu({
                customId: id("theme", ownerId),
                placeholder: "Pick a theme",
                options: Object.entries(THEMES).map(([value, { label }]) => ({ label, value, default: value === theme })),
            }),
        ])
        .row([
            CreateComponents.button({ customId: id("form", ownerId), label: "Open form", style: ButtonStyle.Primary }),
        ]);

    return new CreateMessage({ components: [container] });
}

type Action = (interaction: MessageComponentInteraction, ownerId: string) => Promise<unknown>;

const actions: Record<string, Action> = {
    theme: (interaction, ownerId) =>
        interaction.update(buildPanel(ownerId, (interaction as StringSelectMenuInteraction).values[0]).build()),

    reset: (interaction, ownerId) => interaction.update(buildPanel(ownerId).build()),

    close: (interaction) =>
        interaction.update(
            new CreateMessage({ components: [new CreateContainer().text("UI playground closed.")] }).build()
        ),

    hello: (interaction) => new CreateMessage({ content: "Hello!", ephemeral: true }).send(interaction),

    form: (interaction) =>
        new CreateModal("ui-form", "Form playground")
            .text("Nothing you enter here is saved.")
            .checkboxGroup({
                customId: "toppings",
                label: "Pizza toppings",
                required: false,
                options: ["Cheese", "Mushrooms", "Olives"].map((label) => ({ label, value: label })),
            })
            .userMenu({ customId: "friend", label: "Share it with", required: false })
            .colorPicker({ customId: "color", label: "Box color", required: false, defaultColor: Colors.Aqua })
            .fileUpload({ customId: "photo", label: "Photo", required: false, fileTypes: ["image"], maxFiles: 1 })
            .show(interaction),
};

componentHandler.registerPrefix("ui:", async (client, interaction) => {
    const [, action, ownerId] = interaction.customId.split(":");

    if (interaction.user.id !== ownerId) {
        await new CreateMessage({ content: "Only the person who ran the command can use this.", ephemeral: true })
            .send(interaction);
        return;
    }

    await actions[action]?.(interaction, ownerId);
});

modalHandler.register("ui-form", async (client, interaction) => {
    const { fields } = interaction;
    const toppings = fields.getCheckboxGroup("toppings");
    const friend = fields.getSelectedUsers("friend")?.first();
    const color = fields.getPickedColor("color");
    const photo = fields.getUploadedFiles("photo")?.first();

    const container = new CreateContainer({ color: color ?? undefined })
        .text("## You sent")
        .text(
            [
                `**Toppings:** ${toppings.join(", ") || "None"}`,
                `**Share with:** ${friend ?? "Nobody"}`,
                `**Color:** ${color === null ? "None" : `#${color.toString(16).padStart(6, "0")}`}`,
                `**Photo:** ${photo ? escapeMarkdown(photo.name) : "None"}`,
            ].join("\n")
        );

    await new CreateMessage({ components: [container], ephemeral: true }).send(interaction);
});

new Command({
    name: "ui",
    category: "General",
    description: "Try out buttons, menus, collapsibles and forms.",
    ...USABLE_ANYWHERE,
    runSlash: async (client, interaction) => {
        await buildPanel(interaction.user.id).send(interaction);
    },
});
