import "./setup";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import SQLite from "better-sqlite3";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import { createBackup, deleteBackup, listBackups, nextBackupAt, restoreBackup, startAutomaticBackups } from "../src/handlers/backup";
import Database from "../src/handlers/database";
import Utils from "../src/lib/utils";
import settings from "../src/settings";
import { createClient, createInteraction } from "./helpers";

const notes = new Database("notes.db").createTable("notes", "text TEXT");
const texts = () => (notes.select("notes") as any[]).map(({ text }) => text);
const reset = (...values: string[]) => {
    notes.deleteEntry("notes", "1=1");
    for (const text of values) notes.insert("notes", { text });
};
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

test.beforeEach(() => {
    fs.rmSync("backup", { recursive: true, force: true });
    reset("first");
});

test("a restore works while the database is open, and can be undone", async () => {
    const backup = await createBackup("manual");
    reset("second");

    const { previous } = await restoreBackup(backup.name);
    assert.deepEqual(texts(), ["first"]);
    notes.insert("notes", { text: "still writable" });
    assert.deepEqual(texts(), ["first", "still writable"]);

    await restoreBackup(previous!.name);
    assert.deepEqual(texts(), ["second"]);
});

test("large databases in WAL mode are backed up and restored", async () => {
    const big = new Database("big.db").createTable("big", "text TEXT");
    big.getDatabase().pragma("journal_mode = WAL");
    const count = () => big.getDatabase().prepare("SELECT count(*) FROM big").pluck().get();
    big.transaction(() => {
        for (let i = 0; i < 20_000; i++) big.insert("big", { text: "x".repeat(500) });
    });

    const backup = await createBackup("manual");
    big.deleteEntry("big", "1=1");
    await restoreBackup(backup.name);
    assert.equal(count(), 20_000);
    big.insert("big", { text: "y" });
    assert.equal(count(), 20_001);
    big.close();
    fs.rmSync("data/big.db");
});

test("restoring an empty database empties it, and new databases are left alone", async () => {
    const empty = new Database("empty.db");
    const backup = await createBackup("manual");
    empty.getDatabase().exec("CREATE TABLE later (id)");
    const newer = new Database("newer.db").createTable("t", "id");

    await restoreBackup(backup.name);
    assert.equal(empty.getDatabase().prepare("SELECT count(*) FROM sqlite_master").pluck().get(), 0);
    assert.deepEqual(newer.select("t"), []);
    empty.close();
    newer.close();
});

test("tables and columns added after the backup are there after a restore", async () => {
    const db = new Database("grows.db").createTable("a", "id INTEGER");
    db.insert("a", { id: 1 });
    const backup = await createBackup("manual");
    db.addMissingColumns("a", { extra: "TEXT DEFAULT 'none'" }).createTable("b", "id INTEGER");

    await restoreBackup(backup.name);
    assert.deepEqual(db.select("a"), [{ id: 1, extra: "none" }]);
    assert.deepEqual(db.select("b"), []);
    db.close();
});

test("damaged backups are refused before anything changes", async () => {
    const backup = await createBackup("manual");
    reset("second");
    fs.writeFileSync(path.join("backup", backup.name, "notes.db"), "not a database".repeat(100));

    await assert.rejects(restoreBackup(backup.name), /notes\.db in this backup is damaged/);
    assert.deepEqual(texts(), ["second"]);
    assert.equal(listBackups().length, 1);
    await assert.rejects(restoreBackup("../data"), /no backup named/);
    await assert.rejects(deleteBackup("../data"), /no backup named/);
});

test("a restore that fails halfway puts every database back", async () => {
    const db = new Database("zz.db").createTable("t", "id INTEGER");
    const backup = await createBackup("manual");
    reset("second");
    // Fail on zz.db, after notes.db was already restored.
    db.keepOnRestore(() => () => {
        throw new Error("disk problem");
    });
    await assert.rejects(restoreBackup(backup.name), /disk problem/);
    assert.deepEqual(texts(), ["second"]);
    db.close();
});

test("a database locked by another program is never reported as saved or restored", async (t) => {
    const backup = await createBackup("manual");
    reset("second");
    const other = new SQLite("data/notes.db");
    // Closing releases the lock, also when a check fails.
    t.after(() => other.close());

    for (const lock of ["BEGIN EXCLUSIVE", "BEGIN IMMEDIATE", "BEGIN; SELECT * FROM notes"]) {
        other.exec(lock);
        if (lock.includes("SELECT")) other.prepare("SELECT * FROM notes").all();
        setTimeout(() => other.exec("ROLLBACK"), 400);
        await restoreBackup(backup.name);
        assert.deepEqual(texts(), ["first"], lock);
        reset("second");
    }

    other.exec("BEGIN; SELECT * FROM notes");
    other.prepare("SELECT * FROM notes").all();
    await assert.rejects(restoreBackup(backup.name), /locked by another program/);
    other.exec("ROLLBACK");
    assert.deepEqual(texts(), ["second"]);

    other.exec("BEGIN EXCLUSIVE");
    const before = listBackups().length;
    await assert.rejects(createBackup("manual"), /locked/);
    assert.equal(listBackups().length, before);
});

test("leftovers of an old crashed backup are removed", async () => {
    const [old, recent] = ["2020-01-01T00-00-00-000Z_auto", "2020-01-02T00-00-00-000Z_auto"].map((name) => `backup/${name}.unfinished`);
    for (const folder of [old, recent]) fs.mkdirSync(folder, { recursive: true });
    fs.utimesSync(old, 0, 0);
    await createBackup("manual");
    assert.deepEqual([fs.existsSync(old), fs.existsSync(recent)], [false, true]);
    assert.equal(listBackups().length, 1);
});

test("only old automatic backups are removed", async () => {
    const { keep } = settings.backup;
    settings.backup.keep = 2;
    await createBackup("manual");
    for (let i = 0; i < 4; i++) {
        await pause();
        await createBackup("auto");
    }
    settings.backup.keep = keep;
    assert.deepEqual(listBackups().map(({ kind }) => kind), ["auto", "auto", "manual"]);
});

test("automatic backups run when one is due, also counting from before a restart", async () => {
    const autos = () => listBackups().filter(({ kind }) => kind === "auto").length;
    const settle = () => createBackup("manual"); // Waits for the backup that is running.

    startAutomaticBackups();
    await settle();
    assert.equal(autos(), 1);
    startAutomaticBackups();
    await settle();
    assert.equal(autos(), 1);

    const [auto] = listBackups().filter(({ kind }) => kind === "auto");
    fs.renameSync(path.join("backup", auto.name), path.join("backup", "2020-01-01T00-00-00-000Z_auto"));
    startAutomaticBackups();
    await settle();
    assert.equal(autos(), 2);

    settings.backup.automatic = false;
    startAutomaticBackups();
    assert.equal(nextBackupAt(), null);
    settings.backup.automatic = true;
});

test("the terminal command repairs a damaged database", async () => {
    const folder = fs.mkdtempSync(path.join(process.cwd(), "terminal-"));
    const script = path.join(__dirname, "../src/backup.ts");
    const run = (...args: string[]) => {
        const result = spawnSync(process.execPath, ["--import", require.resolve("tsx"), script, ...args], { cwd: folder, encoding: "utf-8" });
        return { code: result.status, text: result.stdout + result.stderr };
    };
    fs.mkdirSync(path.join(folder, "data"));
    fs.copyFileSync("data/notes.db", path.join(folder, "data/notes.db"));

    assert.match(run("list").text, /no backups yet/);
    assert.equal(run().code, 0);
    fs.writeFileSync(path.join(folder, "data/notes.db"), "damaged".repeat(500));
    assert.equal(run().code, 1);

    const restored = run("restore", "latest");
    assert.equal(restored.code, 0, restored.text);
    assert.deepEqual(fs.readFileSync(path.join(folder, "data/notes.db")).subarray(0, 15).toString(), "SQLite format 3");
    assert.equal(run("restore", "nope").code, 1);
    assert.equal(run("nope").code, 1);
});

test("/backup saves, restores and deletes, only for developers", async () => {
    Utils.requireCommands();
    const { client } = createClient();
    const { devs } = settings;
    const run = async (is: string, extra: object) => {
        const { interaction, replies } = createInteraction([is], "Administrator", extra);
        interaction.update = async (payload: any) => replies.push(payload);
        await interactionEvent.run(client, interaction);
        return JSON.stringify(replies);
    };
    const press = (action: string, name = "") => run("isMessageComponent", { customId: `backup:${action}:${name}` });
    const open = () => run("isChatInputCommand", { commandName: "backup" });

    assert.match(await open(), /only for developers/);
    assert.match(await press("create"), /Only developers/);
    assert.equal(listBackups().length, 0);

    settings.devs = ["200000000000000000"];
    assert.match(await open(), /no backups yet/);
    assert.match(await press("create"), /was saved/);
    const [{ name }] = listBackups();
    reset("second");

    assert.match(await press("restore", name), /every server/);
    assert.deepEqual(texts(), ["second"]);
    assert.match(await press("restore-confirm", name), /was restored/);
    assert.deepEqual(texts(), ["first"]);

    assert.match(await press("delete", name), /can't be undone/);
    assert.match(await press("delete-confirm", name), /was deleted/);
    assert.match(await press("delete-confirm", name), /didn't work/);
    settings.devs = devs;
});
