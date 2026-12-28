import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ButtonStyle, GatewayIntentBits } from "discord.js";
import { parse } from "dotenv";
import { loadModule } from "../src/lib/utils/modules";
import type { Settings } from "../src/types";

/** Load the settings as if .env held only these values. */
function load(values: Record<string, string>): Settings {
    const original = process.env;
    process.env = { ...values };
    try {
        return loadModule<Settings>(path.join(__dirname, "../src/settings"), { fresh: true });
    } finally {
        process.env = original;
    }
}

test("example.env shows the defaults", () => {
    const example = parse(fs.readFileSync(path.join(__dirname, "../example.env")));
    assert.deepEqual(load(example), load({}));
    assert.deepEqual(load({}).backup, { automatic: true, intervalHours: 24, keep: 7, folder: "backup" });
});

test("settings are read from .env", () => {
    const settings = load({
        DEVS: "1, 2,",
        DEV_GUILD: "3",
        COMMAND_SCOPE: "Guild",
        PREFIXES: "",
        CLIENT_INTENTS: "Guilds,GuildMembers",
        PAGINATION_NEXT_STYLE: "Success",
        PAGINATION_NEXT_LABEL: "Next",
        PAGINATION_LAST_SHOW: "false",
        BACKUP_AUTOMATIC: "FALSE",
        BACKUP_KEEP: "3",
    });
    assert.deepEqual(settings.devs, ["1", "2"]);
    assert.equal(settings.dev_guild, "3");
    assert.equal(settings.commandRegistration.scope, "guild");
    assert.deepEqual(settings.prefixes, []);
    assert.deepEqual(settings.clientIntents, [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]);
    assert.deepEqual(settings.paginationButtons.toNext, { emoji: "➡️", style: ButtonStyle.Success, label: "Next", showButton: true });
    assert.equal(settings.paginationButtons.toLast.showButton, false);
    assert.equal(settings.backup.automatic, false);
    assert.equal(settings.backup.keep, 3);
});

test("every mistake is named at once", () => {
    const loadWrong = () => load({ BACKUP_KEEP: "0", BACKUP_AUTOMATIC: "yes", CLIENT_INTENTS: "Guild", COMMAND_SCOPE: "all" });
    for (const name of ["BACKUP_KEEP", "BACKUP_AUTOMATIC", "CLIENT_INTENTS", "COMMAND_SCOPE"]) {
        assert.throws(loadWrong, new RegExp(name));
    }
});
