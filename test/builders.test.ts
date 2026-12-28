import "./setup";
import assert from "node:assert/strict";
import test from "node:test";
import { Colors, ComponentType, MessageFlags, TextInputStyle, ThumbnailSize } from "discord.js";
import { CreateComponents, CreateContainer, CreateEmbed, CreateMessage, CreateModal } from "../src/lib/builders";
import { createInteraction } from "./helpers";

test("CreateMessage accepts builders and plain objects", () => {
    const { embeds, components, flags } = new CreateMessage({
        ephemeral: true,
        embeds: [
            new CreateEmbed({ title: "One" }),
            { title: "Two", color: Colors.Green, footer: { text: "f", iconURL: "https://example.com/a.png" }, timestamp: new Date(0) },
        ],
        components: [[CreateComponents.button({ customId: "a", label: "A" })]],
    }).build();

    const [one, two] = embeds!.map((embed) => embed.toJSON());
    assert.equal(one.title, "One");
    assert.equal(two.footer?.icon_url, "https://example.com/a.png");
    assert.equal(two.timestamp, "1970-01-01T00:00:00.000Z");
    assert.equal(components![0].toJSON().components.length, 1);
    assert.equal(flags, MessageFlags.Ephemeral);
});

test("CreateMessage rejects content over 2000 characters", () => {
    assert.throws(() => new CreateMessage({ content: "a".repeat(2001) }).build(), /2000/);
});

test("send() replies first and follows up afterwards", async () => {
    const calls: string[] = [];
    const { interaction } = createInteraction([], []);
    const { reply } = interaction;
    interaction.reply = (payload: unknown) => { calls.push("reply"); return reply(payload); };
    interaction.followUp = async () => { calls.push("followUp"); };

    await new CreateMessage({ content: "one" }).send(interaction);
    await new CreateMessage({ content: "two" }).send(interaction);
    assert.deepEqual(calls, ["reply", "followUp"]);
});

test("CreateModal wraps text inputs in labels", () => {
    const modal = new CreateModal("id", "Title")
        .textInput({ customId: "topic", label: "Topic", style: TextInputStyle.Short })
        .build()
        .toJSON() as any;
    assert.equal(modal.components[0].label, "Topic");
    assert.equal(modal.components[0].component.custom_id, "topic");
});

test("containers build every kind of content", () => {
    const container = new CreateContainer({ color: Colors.Blurple })
        .text("## Title")
        .section({ text: ["a", "b"], accessory: { url: "https://example.com/a.png", size: ThumbnailSize.Small } })
        .section({ text: "c", accessory: CreateComponents.button({ customId: "b", label: "B" }) })
        .section({ text: "d", accessory: CreateComponents.overflowMenu([{ label: "G", items: [{ customId: "o", label: "O", danger: true }] }]) })
        .separator({ large: true })
        .gallery([{ url: "https://example.com/b.png" }])
        .file("log.txt")
        .row([CreateComponents.button({ customId: "r", label: "R" })])
        .collapsible([
            { label: "Text", content: "hidden" },
            { label: "More", expanded: true, content: (item) => item.text("x").separator() },
        ]);

    const { components, flags, allowedMentions } = new CreateMessage({ components: [container], ephemeral: true }).build();
    const json = components![0].toJSON() as any;
    assert.deepEqual(json.components.map(({ type }: any) => type), [
        ComponentType.TextDisplay, ComponentType.Section, ComponentType.Section, ComponentType.Section, ComponentType.Separator,
        ComponentType.MediaGallery, ComponentType.File, ComponentType.ActionRow, ComponentType.Collapsible,
    ]);
    assert.equal(json.components[1].accessory.size, ThumbnailSize.Small);
    assert.equal(json.components[2].accessory.type, ComponentType.Button);
    assert.equal(json.components[3].accessory.groups[0].components[0].custom_id, "o");
    assert.equal(json.components[8].items[1].components.length, 2);
    assert.equal(flags, MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
    assert.deepEqual(allowedMentions, { parse: [] });
});

test("an overflow menu in a plain row turns on Components V2", () => {
    const menu = CreateComponents.overflowMenu([{ items: [{ url: "https://example.com", label: "Open" }] }]);
    assert.equal(new CreateMessage({ components: [[menu]] }).build().flags, MessageFlags.IsComponentsV2);
});

test("Components V2 limits are checked before sending", () => {
    const text = (length: number) => new CreateContainer().text("a".repeat(length));
    assert.throws(() => new CreateMessage({ content: "x", components: [text(1)] }).build(), /combined with content/);
    assert.throws(() => new CreateMessage({ components: [text(2001), text(2000)] }).build(), /4000/);

    const many = new CreateContainer();
    for (let i = 0; i < 39; i++) many.separator();
    new CreateMessage({ components: [many] }).build();
    many.separator();
    assert.throws(() => new CreateMessage({ components: [many] }).build(), /41 components/);
});

test("modals support every input type", () => {
    const options = [{ label: "One", value: "1" }, { label: "Two", value: "2" }];
    const types = (modal: CreateModal) =>
        (modal.build().toJSON() as any).components.map(({ type, component }: any) => component?.type ?? type);

    assert.deepEqual(
        types(new CreateModal("id", "Title")
            .text("Intro")
            .radioGroup({ customId: "a", label: "A", options })
            .checkboxGroup({ customId: "b", label: "B", options, minValues: 1, maxValues: 2 })
            .checkbox({ customId: "c", label: "C" })
            .colorPicker({ customId: "d", label: "D", defaultColor: Colors.Red })),
        [ComponentType.TextDisplay, ComponentType.RadioGroup, ComponentType.CheckboxGroup, ComponentType.Checkbox, ComponentType.ColorPicker]
    );
    assert.deepEqual(
        types(new CreateModal("id", "Title")
            .fileUpload({ customId: "a", label: "A", fileTypes: ["image"], maxFiles: 2, required: false })
            .stringMenu({ customId: "b", label: "B", options })
            .userMenu({ customId: "c", label: "C" })
            .roleMenu({ customId: "d", label: "D" })
            .channelMenu({ customId: "e", label: "E", required: false })),
        [ComponentType.FileUpload, ComponentType.StringSelect, ComponentType.UserSelect, ComponentType.RoleSelect, ComponentType.ChannelSelect]
    );
});

test("modals refuse more than five parts, and menus in them never send disabled", () => {
    const modal = new CreateModal("id", "Title").userMenu({ customId: "m", label: "M", description: "D", required: false });
    const { component, description } = (modal.build().toJSON() as any).components[0];
    assert.equal(description, "D");
    assert.equal(component.required, false);
    assert.equal("disabled" in component, false);

    for (let i = 0; i < 5; i++) modal.text("x");
    assert.throws(() => modal.build(), /1 to 5/);
});
