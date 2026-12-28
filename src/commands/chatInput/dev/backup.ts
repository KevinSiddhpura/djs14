import { ButtonStyle, Colors, TimestampStyles, time, type StringSelectMenuInteraction } from "discord.js";
import { isDeveloper } from "../../../handlers/access";
import {
    createBackup,
    deleteBackup,
    listBackups,
    nextBackupAt,
    restoreBackup,
    type Backup,
    type BackupKind,
} from "../../../handlers/backup";
import Command from "../../../handlers/command";
import componentHandler from "../../../handlers/interactions/componentHandler";
import { CreateComponents, CreateContainer, CreateMessage } from "../../../lib/builders";
import logger from "../../../lib/utils/logger";
import settings from "../../../settings";

// Custom IDs look like backup:<action>:<backup name>.
const PREFIX = "backup:";
const KINDS: Record<BackupKind, string> = {
    auto: "Automatic",
    manual: "Manual",
    "before-restore": "Before a restore",
};

const customId = (action: string, name = "") => `${PREFIX}${action}:${name}`;

const formatSize = (bytes: number) =>
    bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const totalSize = ({ files }: Backup) => formatSize(files.reduce((sum, { size }) => sum + size, 0));

function describeSchedule(): string {
    const next = nextBackupAt();
    if (!next) return "Automatic backups are off.";
    const { intervalHours, keep } = settings.backup;
    return `Every ${intervalHours} hour(s), keeping the last ${keep}. Next one ${time(next, TimestampStyles.RelativeTime)}.`;
}

function buildPanel(preferred?: string, notice?: string): CreateMessage {
    const backups = listBackups();
    const selected = backups.find(({ name }) => name === preferred) ?? backups[0];

    const container = new CreateContainer({ color: Colors.Blurple }).section({
        text: ["## Database backups", describeSchedule()],
        accessory: CreateComponents.button({
            customId: customId("create"),
            label: "Back up now",
            style: ButtonStyle.Primary,
        }),
    });

    if (selected) {
        // Discord allows 25 options. "npm run backup list" shows the rest.
        const shown = backups.slice(0, 25);
        if (!shown.includes(selected)) shown[24] = selected;

        container
            .row([
                CreateComponents.stringMenu({
                    customId: customId("select"),
                    placeholder: "Select a backup",
                    options: shown.map((backup) => ({
                        label: `${backup.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
                        value: backup.name,
                        description: `${KINDS[backup.kind]}, ${totalSize(backup)}`,
                        default: backup === selected,
                    })),
                }),
            ])
            .separator()
            .text(`### ${time(selected.createdAt, TimestampStyles.LongDateShortTime)}\n${KINDS[selected.kind]}`)
            .text(
                selected.files
                    .slice(0, 20)
                    .map(({ name, size }) => `- \`${name}\` (${formatSize(size)})`)
                    .join("\n") || "This backup is empty."
            )
            .row([
                CreateComponents.button({
                    customId: customId("restore", selected.name),
                    label: "Restore",
                    disabled: !selected.files.length,
                }),
                CreateComponents.button({
                    customId: customId("delete", selected.name),
                    label: "Delete",
                    style: ButtonStyle.Danger,
                }),
            ]);
    } else {
        container.text("There are no backups yet.");
    }

    if (notice) container.separator().text(notice);
    return new CreateMessage({ components: [container] });
}

function buildConfirmation(action: "restore" | "delete", backup: Backup): CreateMessage {
    const when = time(backup.createdAt, TimestampStyles.LongDateShortTime);
    const question =
        action === "restore"
            ? [
                  `## Restore the backup from ${when}?`,
                  "This replaces the data of **every server** the bot is in. Anything saved since then is undone.",
                  "The current data is backed up first, so you can go back to it.",
              ]
            : [`## Delete the backup from ${when}?`, "This can't be undone."];

    const container = new CreateContainer({ color: Colors.Red }).text(question.join("\n")).row([
        CreateComponents.button({
            customId: customId(`${action}-confirm`, backup.name),
            label: action === "restore" ? "Restore" : "Delete",
            style: ButtonStyle.Danger,
        }),
        CreateComponents.button({ customId: customId("cancel", backup.name), label: "Cancel" }),
    ]);
    return new CreateMessage({ components: [container] });
}

/** Do the work and return the panel to show after it. */
async function runAction(action: string, name: string): Promise<CreateMessage> {
    try {
        if (action === "create") {
            const backup = await createBackup("manual");
            return buildPanel(backup.name, "The backup was saved.");
        }
        if (action === "restore-confirm") {
            const { previous } = await restoreBackup(name);
            const undo = previous
                ? ` The data from before is in the backup from ${time(previous.createdAt, TimestampStyles.LongTime)}.`
                : "";
            return buildPanel(name, `The backup was restored.${undo}`);
        }
        await deleteBackup(name);
        return buildPanel(undefined, "The backup was deleted.");
    } catch (error) {
        logger.error("Backup", error);
        const reason = error instanceof Error ? error.message : String(error);
        return buildPanel(name, `**That didn't work.** ${reason.slice(0, 500)}`);
    }
}

componentHandler.registerPrefix(PREFIX, async (client, interaction) => {
    if (!isDeveloper(interaction.user.id)) {
        await new CreateMessage({ content: "Only developers can manage backups.", ephemeral: true }).send(interaction);
        return;
    }

    const [, action, name] = interaction.customId.split(":");

    switch (action) {
        case "select": {
            const [selected] = (interaction as StringSelectMenuInteraction).values;
            await interaction.update(buildPanel(selected).build());
            return;
        }

        case "cancel":
            await interaction.update(buildPanel(name).build());
            return;

        case "restore":
        case "delete": {
            const backup = listBackups().find((item) => item.name === name);
            const answer = backup ? buildConfirmation(action, backup) : buildPanel(undefined, "That backup no longer exists.");
            await interaction.update(answer.build());
            return;
        }

        case "create":
        case "restore-confirm":
        case "delete-confirm":
            // Large databases can take longer than the 3 seconds allowed for a first response.
            await interaction.deferUpdate();
            await interaction.editReply((await runAction(action, name)).build());
            return;
    }
});

new Command({
    name: "backup",
    category: "Dev",
    description: "Back up and restore the bot's databases.",
    devOnly: true,
    runSlash: async (client, interaction) => {
        await buildPanel().ephemeral().send(interaction);
    },
});
