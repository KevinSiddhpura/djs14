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

class Database {
    readonly name: string;
    readonly fileName: string;
    private readonly database: SQLite.Database;

    constructor(name: string, options: { verbose?: boolean } = {}) {
        if (!name) throw new Error("[DB] Missing name parameter.");

        this.name = name;
        this.fileName = this.name.includes(".db") || this.name.includes(".sqlite") ? this.name : `${this.name}.db`;
        this.database = new SQLite(path.join("data", this.fileName), {
            verbose: options.verbose ? console.log : undefined,
        });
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

        this.database.prepare(Database.createTableQuery(name, values)).run();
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
        const existing = this.database.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table);

        for (const [name, definition] of Object.entries(columns)) {
            if (existing.includes(name)) continue;
            this.database.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run();
        }
        return this;
    }

    deleteTable(name: string) {
        if (!name) throw new Error("[DB] Missing name parameter.");

        this.database.prepare(`DROP TABLE IF EXISTS ${name}`).run();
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
    }

    static initialize() {
        const dataFolder = path.join("data");
        if (!fs.existsSync(dataFolder)) fs.mkdirSync(dataFolder);

        new Database("default.db").getDatabase();
        logger.info("Database is ready & loaded default.db");
        return true;
    }
}

export default Database;
