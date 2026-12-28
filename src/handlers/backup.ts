import SQLite from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import settings from "../settings";
import logger from "../lib/utils/logger";
import Database, { DATA_FOLDER } from "./database";

/** Why a backup was made: by the schedule, by a person, or to be able to undo a restore. */
export type BackupKind = "auto" | "manual" | "before-restore";

export interface Backup {
    /** Folder name, such as 2026-12-28T10-52-40-123Z_manual. */
    name: string;
    kind: BackupKind;
    createdAt: Date;
    files: { name: string; size: number }[];
}

const NAME = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z_(auto|manual|before-restore)$/;
/** Unfinished backups have another name, so they are never listed or restored. */
const UNFINISHED = ".unfinished";
const HOUR = 3_600_000;
/** Pages copied before other work gets a turn. */
const PAGES_PER_STEP = 1000;
const ALL_PAGES = 0x7fffffff;
/** How often and how long to wait for a database that another program has locked. */
const LOCK_ATTEMPTS = 20;
const LOCK_WAIT = 250;
const DAY = 24 * HOUR;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const backupFolder = () => path.resolve(settings.backup.folder);
const isDatabaseFile = (name: string) => /\.(db|sqlite)/.test(name) && !/-(wal|shm|journal)$/.test(name);

function databaseFiles(folder: string): string[] {
    if (!fs.existsSync(folder)) return [];
    return fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && isDatabaseFile(entry.name))
        .map(({ name }) => name)
        .sort();
}

function removeDatabase(file: string) {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(file + suffix, { force: true });
}

const hasCode = (error: unknown, pattern: RegExp) => error instanceof SQLite.SqliteError && pattern.test(error.code);

/** Try again for a while when another program has a database locked, without holding up the bot. */
async function whenUnlocked<T>(file: string, task: () => T | Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await task();
        } catch (error) {
            if (!hasCode(error, /^SQLITE_(BUSY|LOCKED)/)) throw error;
            if (attempt === LOCK_ATTEMPTS) throw new Error(`${path.basename(file)} is locked by another program.`);
        }
        await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT));
    }
}

/**
 * Return what is wrong with a database file, or null when it is fine.
 * Throws when it can't be checked, because a locked or unreadable file is not a damaged one.
 */
function findDamage(file: string): Promise<string | null> {
    return whenUnlocked(file, () => {
        let database: SQLite.Database | undefined;
        try {
            database = new SQLite(file, { fileMustExist: true, timeout: 0 });
            const result = database.pragma("quick_check(1)", { simple: true });
            return result === "ok" ? null : String(result);
        } catch (error) {
            if (hasCode(error, /^SQLITE_(CORRUPT|NOTADB)/)) return errorMessage(error);
            throw error;
        } finally {
            database?.close();
        }
    });
}

/**
 * Copy a database with SQLite itself, which is safe while the bot has either file open.
 * When this fails, the target still has its old content.
 */
function copyDatabase(from: string, to: string, pagesPerStep: number): Promise<void> {
    return whenUnlocked(from, async () => {
        const source = new SQLite(from, { fileMustExist: true, timeout: 0 });
        let target: SQLite.Database | undefined;
        try {
            target = new SQLite(to, { timeout: 0 });
            const pages = (database: SQLite.Database) => database.pragma("page_count", { simple: true }) as number;
            const version = () => target!.pragma("data_version", { simple: true });

            const sourcePages = pages(source);
            if (!sourcePages && !pages(target)) return;

            // backup() also resolves when a lock kept it from starting or from saving, so check that it did both.
            const before = version();
            const { totalPages } = await source.backup(to, { progress: () => pagesPerStep });
            if ((sourcePages && !totalPages) || version() === before) {
                throw new SQLite.SqliteError("database is locked", "SQLITE_BUSY");
            }
        } finally {
            target?.close();
            source.close();
        }
    });
}

let queue: Promise<unknown> = Promise.resolve();

/** Backups and restores wait for each other. */
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
}

/** All backups, newest first. */
export function listBackups(): Backup[] {
    const folder = backupFolder();
    if (!fs.existsSync(folder)) return [];

    return fs
        .readdirSync(folder)
        .flatMap((name) => {
            const match = NAME.exec(name);
            if (!match) return [];

            const [, date, hours, minutes, seconds, ms, kind] = match;
            const files = databaseFiles(path.join(folder, name)).map((file) => ({
                name: file,
                size: fs.statSync(path.join(folder, name, file)).size,
            }));
            return {
                name,
                kind: kind as BackupKind,
                createdAt: new Date(`${date}T${hours}:${minutes}:${seconds}.${ms}Z`),
                files,
            };
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export const findBackup = (name: string): Backup | undefined => listBackups().find((backup) => backup.name === name);

/** Manual backups stay until someone deletes them. */
function removeOldBackups(kind: BackupKind) {
    if (kind === "manual") return;
    try {
        const old = listBackups().filter((backup) => backup.kind === kind).slice(settings.backup.keep);
        for (const { name } of old) fs.rmSync(path.join(backupFolder(), name), { recursive: true, force: true });
    } catch (error) {
        // The backup or restore itself worked, so don't report it as failed.
        logger.warn("Backup", `Could not remove old backups: ${errorMessage(error)}`);
    }
}

/** Remove what a crash left behind. Newer ones can belong to a backup running in the terminal. */
function removeUnfinishedBackups() {
    const folder = backupFolder();
    if (!fs.existsSync(folder)) return;
    for (const name of fs.readdirSync(folder)) {
        if (!name.endsWith(UNFINISHED) || !NAME.test(name.slice(0, -UNFINISHED.length))) continue;
        const target = path.join(folder, name);
        if (Date.now() - fs.statSync(target).mtimeMs > DAY) fs.rmSync(target, { recursive: true, force: true });
    }
}

/** @param keepDamaged Copy files that SQLite can't read as they are, instead of failing. */
async function writeBackup(kind: BackupKind, keepDamaged = false): Promise<Backup> {
    const files = databaseFiles(DATA_FOLDER);
    if (!files.length) throw new Error("There are no databases to back up.");

    const name = `${new Date().toISOString().replace(/[:.]/g, "-")}_${kind}`;
    const target = path.join(backupFolder(), name);
    const unfinished = target + UNFINISHED;
    removeUnfinishedBackups();
    fs.mkdirSync(unfinished, { recursive: true });

    try {
        for (const file of files) {
            const from = path.join(DATA_FOLDER, file);
            const to = path.join(unfinished, file);
            const damage = await findDamage(from);

            if (damage && !keepDamaged) throw new Error(`${file} is damaged: ${damage}`);
            if (damage) {
                fs.copyFileSync(from, to);
                continue;
            }

            await copyDatabase(from, to, PAGES_PER_STEP);
            const copyDamage = await findDamage(to);
            if (copyDamage) throw new Error(`The copy of ${file} is damaged: ${copyDamage}`);
        }
        fs.renameSync(unfinished, target);
    } catch (error) {
        fs.rmSync(unfinished, { recursive: true, force: true });
        throw error;
    }

    logger.info("Backup", `Saved ${name}`);
    return findBackup(name)!;
}

export function createBackup(kind: BackupKind): Promise<Backup> {
    return oneAtATime(async () => {
        const backup = await writeBackup(kind);
        removeOldBackups(kind);
        return backup;
    });
}

/**
 * Put the databases of a backup back in place, also while the bot is running.
 * Databases that aren't in the backup stay as they are.
 * @returns The backup of the data from just before, or null when there was no data.
 */
export function restoreBackup(name: string): Promise<{ restored: Backup; previous: Backup | null }> {
    return oneAtATime(async () => {
        const restored = findBackup(name);
        if (!restored?.files.length) throw new Error(`There is no backup named ${name}.`);

        // Check everything before changing anything.
        const source = path.join(backupFolder(), name);
        for (const file of restored.files) {
            const damage = await findDamage(path.join(source, file.name));
            if (damage) throw new Error(`${file.name} in this backup is damaged: ${damage}`);
        }

        fs.mkdirSync(DATA_FOLDER, { recursive: true });
        const existing = databaseFiles(DATA_FOLDER);
        const damaged: string[] = [];
        for (const file of existing) {
            if (await findDamage(path.join(DATA_FOLDER, file))) damaged.push(file);
        }
        const inUse = damaged.find((file) => Database.isOpen(file));
        if (inUse) throw new Error(`${inUse} is damaged. Stop the bot and restore with "npm run backup restore ${name}".`);

        const previous = existing.length ? await writeBackup("before-restore", true) : null;

        const changed: string[] = [];
        try {
            for (const { name: file } of restored.files) {
                const finish = Database.beforeRestore(file);
                const target = path.join(DATA_FOLDER, file);
                const isIntact = existing.includes(file) && !damaged.includes(file);
                if (!isIntact) {
                    changed.push(file);
                    // SQLite can't write over a file it can't read.
                    removeDatabase(target);
                }
                await copyDatabase(path.join(source, file), target, ALL_PAGES);
                if (isIntact) changed.push(file);
                finish();
            }
        } catch (error) {
            await undoRestore(changed, existing, damaged, previous);
            throw error;
        }

        removeOldBackups("before-restore");
        logger.info("Backup", `Restored ${name}`);
        return { restored, previous };
    });
}

/** Never leave a mix of old and new databases behind. */
async function undoRestore(changed: string[], existing: string[], damaged: string[], previous: Backup | null) {
    for (const file of changed) {
        const target = path.join(DATA_FOLDER, file);
        try {
            if (!previous || !existing.includes(file)) {
                removeDatabase(target);
                continue;
            }

            const saved = path.join(backupFolder(), previous.name, file);
            if (damaged.includes(file)) {
                removeDatabase(target);
                fs.copyFileSync(saved, target);
            } else {
                await copyDatabase(saved, target, ALL_PAGES);
            }
        } catch (error) {
            logger.error("Backup", `Could not put ${file} back. Its data is in ${previous?.name}: ${errorMessage(error)}`);
        }
    }
}

export function deleteBackup(name: string): Promise<void> {
    return oneAtATime(async () => {
        if (!findBackup(name)) throw new Error(`There is no backup named ${name}.`);
        fs.rmSync(path.join(backupFolder(), name), { recursive: true, force: true });
        logger.info("Backup", `Deleted ${name}`);
    });
}

let timer: NodeJS.Timeout | undefined;

/** When the next automatic backup is due, also counting backups from before a restart. */
export function nextBackupAt(): Date | null {
    if (!settings.backup.automatic) return null;
    const last = listBackups().find(({ kind }) => kind === "auto");
    return new Date(last ? last.createdAt.getTime() + settings.backup.intervalHours * HOUR : Date.now());
}

export function startAutomaticBackups(): void {
    clearTimeout(timer);
    if (!settings.backup.automatic) return;

    const check = async () => {
        let wait = HOUR;
        try {
            if (nextBackupAt()!.getTime() <= Date.now()) await createBackup("auto");
            // Look at least once an hour, because timers can't run for longer than 24 days.
            wait = Math.min(Math.max(nextBackupAt()!.getTime() - Date.now(), 1000), HOUR);
        } catch (error) {
            logger.error("Backup", `The automatic backup failed. Trying again in an hour: ${errorMessage(error)}`);
        }
        timer = setTimeout(check, wait).unref();
    };
    void check();
}
