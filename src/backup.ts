import { createBackup, listBackups, restoreBackup } from "./handlers/backup";
import logger from "./lib/utils/logger";

const USAGE = `Usage:
  npm run backup                  Back up the databases
  npm run backup list             List the backups, newest first
  npm run backup restore <name>   Restore a backup, or the newest one with "latest"`;

/** Backups from the terminal, for when the bot can't start. */
async function main([action = "create", name]: string[]) {
    if (action === "create") {
        console.log(`Saved ${(await createBackup("manual")).name}`);
    } else if (action === "list") {
        const backups = listBackups();
        console.log(backups.map((backup) => backup.name).join("\n") || "There are no backups yet.");
    } else if (action === "restore" && name) {
        // The copies made before a restore only exist to undo one, so "latest" skips them.
        const newest = listBackups().find(({ kind }) => kind !== "before-restore");
        const { restored, previous } = await restoreBackup(name === "latest" ? (newest?.name ?? name) : name);
        console.log(`Restored ${restored.name}`);
        if (previous) console.log(`To undo this: npm run backup restore ${previous.name}`);
        console.log("If the bot is running, restart it.");
    } else {
        console.log(USAGE);
        process.exitCode = 1;
    }
}

main(process.argv.slice(2)).catch((error) => {
    logger.error(error);
    process.exitCode = 1;
});
