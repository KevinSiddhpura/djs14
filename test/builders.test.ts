import "./setup";
import assert from "node:assert/strict";
import test from "node:test";
import { Colors, MessageFlags, TextInputStyle } from "discord.js";
import { CreateComponents, CreateEmbed, CreateMessage, CreateModal } from "../src/lib/builders";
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
