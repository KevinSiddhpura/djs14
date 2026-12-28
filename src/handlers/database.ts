import SQLite from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import logger from "../lib/utils/logger";

export type Row = Record<string, unknown>;

export interface TableDefinition {
    name: string;
    /** Comma-separated column definitions. */
    values: string;
}

/** Folder that holds every database, relative to where the bot is started. */
export const DATA_FOLDER = "data";

class Database {
    /** Every database that is open in this process. */
    private static readonly opened = new Set<Database>();

    /** Table definitions used by this database, so they can be applied again after a restore. */
    private readonly schema = new Map<string, { table: string; apply: () => void }>();

    private readonly keepers: (() => () => void)[] = [];

    readonly name: string;
    readonly fileName: string;
    private readonly database: SQLite.Database;

    constructor(name: string, options: { verbose?: boolean } = {}) {
        if (!name) throw new Error("[DB] Missing name parameter.");

        this.name = name;
        this.fileName = this.name.includes(".db") || this.name.includes(".sqlite") ? this.name : `${this.name}.db`;
        this.database = new SQLite(path.join(DATA_FOLDER, this.fileName), {
            verbose: options.verbose ? console.log : undefined,
        });
        Database.opened.add(this);
    }

    static isOpen(fileName: string): boolean {
        return [...Database.opened].some((database) => database.fileName === fileName);
    }

    /** Call before a restore changes the file, and call the returned function after it. */
    static beforeRestore(fileName: string): () => void {
        const finish = [...Database.opened]
            .filter((database) => database.fileName === fileName)
            .map((database) => {
                const keep = database.keepers.map((read) => read());
                return () => {
                    // The backup can be older than the code. Add the tables and columns it doesn't have yet.
                    for (const { apply } of database.schema.values()) apply();
                    for (const write of keep) write();
                };
            });
        return () => finish.forEach((run) => run());
    }

    /**
     * Keep some data as it is when a backup is restored, such as what is still active in Discord.
     * @param read Reads the current data, and returns a function that writes it to the restored database.
     */
    keepOnRestore(read: () => () => void) {
        this.keepers.push(read);
        return this;
    }

    static createTableQuery(name: string, values: string) {
        return `CREATE TABLE IF NOT EXISTS ${name} (${values})`;
    }

    getDatabase(): SQLite.Database {
        return this.database;
    }

    createTable(name: string, values: string) {
        if (!name) throw new Error("[DB] Missing name parameter.");
        if (!values) throw new Error("[DB] Missing values parameter.");

        const apply = () => {
            this.database.prepare(Database.createTableQuery(name, values)).run();
        };
        apply();
        this.schema.set(`create ${name}`, { table: name, apply });
        return this;
    }

    createTables(tables: TableDefinition[]) {
        if (!Array.isArray(tables) || !tables.length) throw new Error("[DB] Missing or invalid tables parameter.");

        for (const table of tables) {
            if (!table.name || !table.values) throw new Error("[DB] Invalid table format.");
            this.createTable(table.name, table.values);
        }
        return this;
    }

    /** Add columns that an existing table doesn't have yet. Existing rows get the column's default value. */
    addMissingColumns(table: string, columns: Record<string, string>) {
        const apply = () => {
            const existing = this.database.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table);

            for (const [name, definition] of Object.entries(columns)) {
                if (existing.includes(name)) continue;
                this.database.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run();
            }
        };
        apply();
        this.schema.set(`columns ${table} ${Object.keys(columns).join()}`, { table, apply });
        return this;
    }

    deleteTable(name: string) {
        if (!name) throw new Error("[DB] Missing name parameter.");

        this.database.prepare(`DROP TABLE IF EXISTS ${name}`).run();
        for (const [key, { table }] of this.schema) {
            if (table === name) this.schema.delete(key);
        }
        return this;
    }

    deleteAllTables() {
        const tableNames = this.database
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
            .pluck()
            .all() as string[];

        for (const name of tableNames) this.deleteTable(name);
        return this;
    }

    insert(tableName: string, data: Row) {
        if (!tableName || !data || typeof data !== "object") throw new Error("[DB] Invalid tableName or data.");

        const columns = Object.keys(data).join(", ");
        const placeholders = Object.keys(data)
            .map(() => "?")
            .join(", ");
        const values = Object.values(data);

        const query = `INSERT INTO ${tableName} (${columns}) VALUES (${placeholders})`;
        return this.database.prepare(query).run(values);
    }

    select(tableName: string, condition = "1=1") {
        if (!tableName) throw new Error("[DB] Missing tableName parameter.");

        const query = `SELECT * FROM ${tableName} WHERE ${condition}`;
        return this.database.prepare(query).all();
    }

    update(tableName: string, data: Row, condition: string) {
        if (!tableName || !data || !condition) throw new Error("[DB] Missing tableName, data, or condition.");

        const updates = Object.keys(data)
            .map((key) => `${key} = ?`)
            .join(", ");
        const values = Object.values(data);

        const query = `UPDATE ${tableName} SET ${updates} WHERE ${condition}`;
        return this.database.prepare(query).run(values);
    }

    deleteEntry(tableName: string, condition: string) {
        if (!tableName || !condition) throw new Error("[DB] Missing tableName or condition.");

        const query = `DELETE FROM ${tableName} WHERE ${condition}`;
        return this.database.prepare(query).run();
    }

    transaction(fn: () => void) {
        const transaction = this.database.transaction(fn);
        transaction();
    }

    close() {
        this.database.close();
        Database.opened.delete(this);
    }

    static initialize() {
        const dataFolder = DATA_FOLDER;
        if (!fs.existsSync(dataFolder)) fs.mkdirSync(dataFolder);

        new Database("default.db").getDatabase();
        logger.info("Database is ready & loaded default.db");
        return true;
    }
}

export default Database;
