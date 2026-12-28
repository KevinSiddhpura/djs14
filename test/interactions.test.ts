import "./setup";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { MessageFlags, type MessageComponentInteraction } from "discord.js";
import InteractionRouter from "../src/handlers/interactions/router";
import Pagination, { type Page } from "../src/handlers/pagination";
import { CreateContainer } from "../src/lib/builders";
import { createClient, createInteraction } from "./helpers";

const { client } = createClient();
const press = (customId: string, extra: object = {}) => createInteraction(["isMessageComponent"], [], { customId, ...extra });

test("exact IDs win over prefixes, and longer prefixes over shorter ones", async () => {
    const calls: string[] = [];
    const router = new InteractionRouter<MessageComponentInteraction>()
        .registerPrefix("a:", () => calls.push("short"))
        .registerPrefix("a:b:", () => calls.push("long"))
        .register("a:b:c", () => calls.push("exact"));

    for (const id of ["a:b:c", "a:b:x", "a:x"]) await router.handle(client, press(id).interaction);
    assert.deepEqual(calls, ["exact", "long", "short"]);
    assert.equal(await router.handle(client, press("other").interaction), false);
});

test("users get a reply when a handler fails", async () => {
    const router = new InteractionRouter<MessageComponentInteraction>().register("x", async () => {
        throw new Error("expected test error");
    });
    const { interaction, replies } = press("x");
    assert.equal(await router.handle(client, interaction), true);
    assert.match(replies[0].content, /Something went wrong/);
});

function startPagination(pages: Page[]) {
    const collector = new EventEmitter();
    const message = { createMessageComponentCollector: () => collector };
    const sent: any[] = [];
    const { interaction } = createInteraction([], [], {
        reply: async (payload: any) => {
            sent.push(payload);
            return { resource: { message } };
        },
        editReply: async (payload: any) => sent.push(payload),
    });
    return { collector, sent, run: () => new Pagination(interaction, pages).paginate() };
}

test("pagination moves between pages and removes its buttons at the end", async () => {
    const { collector, sent, run } = startPagination([{ content: "one" }, { content: "two" }]);
    await run();
    assert.equal(sent[0].content, "one");
    assert.equal(sent[0].components.length, 1);

    const updates: any[] = [];
    collector.emit("collect", press("paginate-next", { update: async (payload: any) => updates.push(payload) }).interaction);
    assert.equal(updates[0].content, "two");

    const stranger = press("paginate-next", { user: { id: "9" }, update: async () => assert.fail("must not update") });
    collector.emit("collect", stranger.interaction);
    await new Promise(setImmediate);
    assert.match(stranger.replies[0].content, /aren't for you/);

    collector.emit("end");
    assert.deepEqual(sent[1].components, []);
});

test("a single page has no buttons", async () => {
    const { sent, run } = startPagination([{ content: "only" }]);
    await run();
    assert.deepEqual(sent[0].components, []);
});

test("container pages keep their content and never send content or embeds", async () => {
    const page = (text: string) => ({ components: [new CreateContainer().text(text)] });
    const { sent, run } = startPagination([page("one"), page("two")]);
    await run();
    assert.equal(sent[0].components.length, 2);
    assert.equal(sent[0].flags, MessageFlags.IsComponentsV2);
    assert.equal("content" in sent[0] || "embeds" in sent[0], false);
});
