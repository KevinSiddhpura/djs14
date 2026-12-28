import {
    ApplicationCommandOptionType,
    Colors,
    DiscordAPIError,
    PermissionFlagsBits,
    RESTJSONErrorCodes,
    TimestampStyles,
    time,
    type ChatInputCommandInteraction,
    type Client,
} from 'discord.js';
import Addon from '../src/lib/utils/addonBase';
import { AddonCommand } from '../src/lib/utils/addonBase';
import { CreateContainer, CreateMessage } from '../src/lib/builders';
import Database from '../src/handlers/database';
import Pagination from '../src/handlers/pagination';
import Utils from '../src/lib/utils';
import logger from '../src/lib/utils/logger';

const modDb = new Database('moderation.db');
modDb.createTable(
    'mod_history',
    [
        'id INTEGER PRIMARY KEY AUTOINCREMENT',
        'guildId TEXT NOT NULL',
        'action TEXT NOT NULL',
        'targetId TEXT NOT NULL',
        'moderatorId TEXT NOT NULL',
        'reason TEXT',
        'durationMs INTEGER',
        'expiresAt INTEGER',
        'resolved INTEGER NOT NULL DEFAULT 0',
        'createdAt INTEGER NOT NULL',
        'resolvedAt INTEGER',
    ].join(', ')
);

type ModInteraction = ChatInputCommandInteraction<'cached'>;

interface HistoryRow {
    id: number;
    guildId: string;
    action: 'TIMEOUT' | 'KICK' | 'BAN' | 'TEMPBAN';
    targetId: string;
    moderatorId: string;
    reason: string | null;
    durationMs: number | null;
    expiresAt: number | null;
    resolved: number;
    createdAt: number;
}

// Restoring a backup doesn't change who is banned in Discord. Keep the temporary bans that are active now,
// so that old ones don't lift a newer ban and newer ones still end.
modDb.keepOnRestore(() => {
    const db = modDb.getDatabase();
    const active = db.prepare("SELECT * FROM mod_history WHERE action = 'TEMPBAN' AND resolved = 0").all() as HistoryRow[];

    return () =>
        modDb.transaction(() => {
            db.prepare("UPDATE mod_history SET resolved = 1, resolvedAt = ? WHERE action = 'TEMPBAN' AND resolved = 0").run(Date.now());
            for (const { id, ...ban } of active) {
                const { changes } = db
                    .prepare(
                        `UPDATE mod_history SET resolved = 0, resolvedAt = NULL
                         WHERE action = 'TEMPBAN' AND guildId = ? AND targetId = ? AND createdAt = ?`
                    )
                    .run(ban.guildId, ban.targetId, ban.createdAt);
                // The ban is newer than the backup.
                if (!changes) modDb.insert('mod_history', ban);
            }
        });
});

/** Permission a member needs for each subcommand. */
const REQUIRED_PERMISSIONS = {
    timeout: PermissionFlagsBits.ModerateMembers,
    kick: PermissionFlagsBits.KickMembers,
    ban: PermissionFlagsBits.BanMembers,
    tempban: PermissionFlagsBits.BanMembers,
    history: PermissionFlagsBits.ModerateMembers,
};

// Longer bans should be permanent, and very large numbers are not valid dates.
const MAX_TEMP_BAN_MS = 5 * 365 * 24 * 60 * 60 * 1000;

type Subcommand = keyof typeof REQUIRED_PERMISSIONS;

function parseDuration(input: string): number | null {
    const raw = input.trim().toLowerCase();
    const match = raw.match(/^(\d+)(s|m|h|d)$/i);
    if (!match) return null;

    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multipliers: Record<string, number> = {
        s: 1000,
        m: 60 * 1000,
        h: 60 * 60 * 1000,
        d: 24 * 60 * 60 * 1000,
    };

    return amount * multipliers[unit];
}

function formatDuration(ms: number | null): string {
    if (!ms || ms <= 0) return '0s';
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
}

class Moderator extends Addon {
    private sweepTimer: NodeJS.Timeout | null = null;

    constructor() {
        super({
            name: 'Moderator',
            developer: 'Kevin',
            description: 'Basic moderation toolkit with history and temp bans.',
            version: '2.0.0',
            enabled: true,
        });
    }

    buildConfig() {
        return {
            enabled: true,
            config: {
                historyDefaultLimit: 10,
                historyMaxLimit: 25,
                tempBanSweepIntervalMs: 60_000,
            },
            lang: {
                invalidDuration: 'Invalid duration. Use values like 10m, 2h, or 7d.',
            },
        };
    }

    async onEnable(client: Client<true>) {
        await this.sweepExpiredTempBans(client).catch(() => { });

        const sweepIntervalMs = Number(this.cfg('tempBanSweepIntervalMs', 60_000));
        if (sweepIntervalMs > 0) {
            this.sweepTimer = setInterval(() => {
                this.sweepExpiredTempBans(client).catch(() => { });
            }, sweepIntervalMs);
        }
    }

    async onDisable() {
        if (this.sweepTimer) {
            clearInterval(this.sweepTimer);
            this.sweepTimer = null;
        }
    }

    async onUnload() {
        await this.onDisable();
        // Reloading the addon opens the database again.
        modDb.close();
    }

    sanitizeReason(reason: string | null): string {
        return reason?.trim().slice(0, 400) || 'No reason provided.';
    }

    addHistoryEntry(
        interaction: ModInteraction,
        entry: Pick<HistoryRow, 'action' | 'targetId' | 'reason'> & { durationMs?: number; expiresAt?: number }
    ) {
        modDb.insert('mod_history', {
            guildId: interaction.guildId,
            moderatorId: interaction.user.id,
            durationMs: null,
            expiresAt: null,
            resolved: 0,
            createdAt: Date.now(),
            ...entry,
        });
    }

    /** A new ban replaces earlier temporary ones, so they must not lift it when they expire. */
    resolveTempBans(guildId: string, targetId: string) {
        modDb
            .getDatabase()
            .prepare(
                `UPDATE mod_history SET resolved = 1, resolvedAt = ?
                 WHERE guildId = ? AND targetId = ? AND action = 'TEMPBAN' AND resolved = 0`
            )
            .run(Date.now(), guildId, targetId);
    }

    getHistory(guildId: string, targetId: string | null, limit: number): HistoryRow[] {
        const db = modDb.getDatabase();

        if (targetId) {
            return db
                .prepare(
                    `SELECT * FROM mod_history
           WHERE guildId = ? AND targetId = ?
           ORDER BY createdAt DESC
           LIMIT ?`
                )
                .all(guildId, targetId, limit) as HistoryRow[];
        }

        return db
            .prepare(
                `SELECT * FROM mod_history
         WHERE guildId = ?
         ORDER BY createdAt DESC
         LIMIT ?`
            )
            .all(guildId, limit) as HistoryRow[];
    }

    async sweepExpiredTempBans(client: Client<true>) {
        const now = Date.now();
        const db = modDb.getDatabase();
        const rows = db
            .prepare(
                `SELECT * FROM mod_history
         WHERE action = 'TEMPBAN' AND resolved = 0 AND expiresAt IS NOT NULL AND expiresAt <= ?`
            )
            .all(now) as HistoryRow[];

        for (const row of rows) {
            const guild = client.guilds.cache.get(row.guildId);
            if (!guild) {
                db.prepare('UPDATE mod_history SET resolved = 1, resolvedAt = ? WHERE id = ?').run(Date.now(), row.id);
                continue;
            }

            try {
                await guild.bans.remove(row.targetId, 'Temporary ban expired');
            } catch (error) {
                const isAlreadyUnbanned = error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownBan;
                if (!isAlreadyUnbanned) {
                    // Keep the entry so the next sweep tries again.
                    logger.warn('Moderator', `Could not lift the temporary ban of ${row.targetId} in ${row.guildId}: ${error}`);
                    continue;
                }
            }

            db.prepare('UPDATE mod_history SET resolved = 1, resolvedAt = ? WHERE id = ?').run(Date.now(), row.id);
        }
    }

    private async fail(interaction: ModInteraction, message: string) {
        await new CreateMessage({ content: message }).send(interaction);
    }

    private async confirm(interaction: ModInteraction, title: string, color: number, summary: string, reason: string) {
        const container = new CreateContainer({ color })
            .text(`## ${title}\n${summary}`)
            .separator()
            .text(`**Reason:** ${reason}\n**Moderator:** ${interaction.user}`);

        await new CreateMessage({ components: [container] }).send(interaction);
    }

    /**
     * Check that the moderator and the bot may act on the target.
     * The member is null when the target isn't in the server.
     */
    private async checkTarget(interaction: ModInteraction, targetId: string) {
        if (targetId === interaction.user.id) return { problem: 'You cannot moderate yourself.' };
        if (targetId === interaction.client.user.id) return { problem: 'You cannot moderate the bot.' };

        const member = await interaction.guild.members.fetch(targetId).catch((error) => {
            if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) return null;
            throw error;
        });

        if (member && interaction.guild.ownerId !== interaction.user.id) {
            if (interaction.member.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
                return { problem: 'You cannot moderate a member with an equal or higher role.' };
            }
        }
        return { member };
    }

    async runTimeout(interaction: ModInteraction) {
        const targetUser = interaction.options.getUser('user', true);
        const reason = this.sanitizeReason(interaction.options.getString('reason'));

        const durationMs = parseDuration(interaction.options.getString('duration', true));
        if (!durationMs || durationMs < 5_000 || durationMs > 28 * 24 * 60 * 60 * 1000) {
            return this.fail(interaction, this.t('invalidDuration', 'Invalid duration. Use values like 10m, 2h, or 7d.'));
        }

        const { member, problem } = await this.checkTarget(interaction, targetUser.id);
        if (problem) return this.fail(interaction, problem);
        if (!member) return this.fail(interaction, 'Target member not found in this server.');
        if (!member.moderatable) {
            return this.fail(interaction, 'The bot cannot time out this member. Check its role position and permissions.');
        }

        await member.timeout(durationMs, reason);
        this.addHistoryEntry(interaction, { action: 'TIMEOUT', targetId: targetUser.id, reason, durationMs });
        await this.confirm(
            interaction,
            'Timeout applied',
            Colors.Orange,
            `${targetUser} was timed out for **${formatDuration(durationMs)}**.`,
            reason
        );
    }

    async runKick(interaction: ModInteraction) {
        const targetUser = interaction.options.getUser('user', true);
        const reason = this.sanitizeReason(interaction.options.getString('reason'));

        const { member, problem } = await this.checkTarget(interaction, targetUser.id);
        if (problem) return this.fail(interaction, problem);
        if (!member) return this.fail(interaction, 'Target member not found in this server.');
        if (!member.kickable) {
            return this.fail(interaction, 'The bot cannot kick this member. Check its role position and permissions.');
        }

        await member.kick(reason);
        this.addHistoryEntry(interaction, { action: 'KICK', targetId: targetUser.id, reason });
        await this.confirm(interaction, 'Member kicked', Colors.Red, `${targetUser} was kicked.`, reason);
    }

    async runBan(interaction: ModInteraction) {
        const targetUser = interaction.options.getUser('user', true);
        const reason = this.sanitizeReason(interaction.options.getString('reason'));

        const { member, problem } = await this.checkTarget(interaction, targetUser.id);
        if (problem) return this.fail(interaction, problem);
        if (member && !member.bannable) {
            return this.fail(interaction, 'The bot cannot ban this member. Check its role position and permissions.');
        }

        await interaction.guild.members.ban(targetUser.id, { reason });
        this.resolveTempBans(interaction.guildId, targetUser.id);
        this.addHistoryEntry(interaction, { action: 'BAN', targetId: targetUser.id, reason });
        await this.confirm(interaction, 'Member banned', Colors.DarkRed, `${targetUser} was banned.`, reason);
    }

    async runTempBan(interaction: ModInteraction) {
        const targetUser = interaction.options.getUser('user', true);
        const reason = this.sanitizeReason(interaction.options.getString('reason'));

        const durationMs = parseDuration(interaction.options.getString('duration', true));
        if (!durationMs || durationMs < 60_000 || durationMs > MAX_TEMP_BAN_MS) {
            return this.fail(interaction, this.t('invalidDuration', 'Invalid duration. Use values like 10m, 2h, or 7d.'));
        }

        const { member, problem } = await this.checkTarget(interaction, targetUser.id);
        if (problem) return this.fail(interaction, problem);
        if (member && !member.bannable) {
            return this.fail(interaction, 'The bot cannot ban this member. Check its role position and permissions.');
        }

        const expiresAt = Date.now() + durationMs;
        await interaction.guild.members.ban(targetUser.id, {
            reason: `Temp ban for ${formatDuration(durationMs)} | ${reason}`,
        });
        this.resolveTempBans(interaction.guildId, targetUser.id);
        this.addHistoryEntry(interaction, { action: 'TEMPBAN', targetId: targetUser.id, reason, durationMs, expiresAt });
        await this.confirm(
            interaction,
            'Temporary ban applied',
            Colors.DarkGold,
            `${targetUser} was banned until ${time(new Date(expiresAt), TimestampStyles.LongDateShortTime)}.`,
            reason
        );
    }

    async runHistory(interaction: ModInteraction) {
        const user = interaction.options.getUser('user');
        const limit = Math.min(
            Number(this.cfg('historyMaxLimit', 25)),
            interaction.options.getInteger('limit') ?? Number(this.cfg('historyDefaultLimit', 10))
        );

        const rows = this.getHistory(interaction.guildId, user?.id ?? null, limit);
        if (!rows.length) return this.fail(interaction, 'No moderation history found.');

        const relative = (ms: number) => time(new Date(ms), TimestampStyles.RelativeTime);
        const entries = rows.map((row) => {
            const parts = [`**#${row.id} ${row.action}** <@${row.targetId}> by <@${row.moderatorId}> ${relative(row.createdAt)}`];
            if (row.durationMs) parts.push(`Duration: ${formatDuration(row.durationMs)}`);
            if (row.action === 'TEMPBAN' && row.expiresAt) parts.push(row.resolved ? 'No longer active' : `Ends ${relative(row.expiresAt)}`);
            // Five full-length reasons would not fit on one page.
            parts.push(`Reason: ${(row.reason ?? 'No reason provided.').slice(0, 500)}`);
            return parts.join('\n');
        });

        const chunks = Utils.splitArray(entries, 5);
        const pages = chunks.map((chunk, index) => ({
            components: [
                new CreateContainer({ color: Colors.Blurple })
                    .text(`## Moderation history\n${user ? `Latest actions for ${user}` : 'Latest actions in this server'}`)
                    .separator()
                    .text(chunk.join('\n\n'))
                    .separator()
                    .text(`-# Page ${index + 1} of ${chunks.length}`),
            ],
        }));

        await new Pagination(interaction, pages).paginate();
    }

    getCommands() {
        return [
            new AddonCommand({
                name: 'moderation',
                description: 'Basic moderation actions and history',
                owner: this.metadata.name,
                defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
                options: [
                    {
                        type: ApplicationCommandOptionType.Subcommand,
                        name: 'timeout',
                        description: 'Timeout a member for a duration (ex: 10m, 2h)',
                        options: [
                            {
                                type: ApplicationCommandOptionType.User,
                                name: 'user',
                                description: 'Member to timeout',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'duration',
                                description: 'Duration (10m, 2h, 1d)',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'reason',
                                description: 'Reason for timeout',
                                required: false,
                            },
                        ],
                    },
                    {
                        type: ApplicationCommandOptionType.Subcommand,
                        name: 'kick',
                        description: 'Kick a member',
                        options: [
                            {
                                type: ApplicationCommandOptionType.User,
                                name: 'user',
                                description: 'Member to kick',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'reason',
                                description: 'Reason for kick',
                                required: false,
                            },
                        ],
                    },
                    {
                        type: ApplicationCommandOptionType.Subcommand,
                        name: 'ban',
                        description: 'Ban a user',
                        options: [
                            {
                                type: ApplicationCommandOptionType.User,
                                name: 'user',
                                description: 'User to ban',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'reason',
                                description: 'Reason for ban',
                                required: false,
                            },
                        ],
                    },
                    {
                        type: ApplicationCommandOptionType.Subcommand,
                        name: 'tempban',
                        description: 'Ban a user temporarily',
                        options: [
                            {
                                type: ApplicationCommandOptionType.User,
                                name: 'user',
                                description: 'User to ban temporarily',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'duration',
                                description: 'Duration (10m, 2h, 1d)',
                                required: true,
                            },
                            {
                                type: ApplicationCommandOptionType.String,
                                name: 'reason',
                                description: 'Reason for temporary ban',
                                required: false,
                            },
                        ],
                    },
                    {
                        type: ApplicationCommandOptionType.Subcommand,
                        name: 'history',
                        description: 'View moderation history',
                        options: [
                            {
                                type: ApplicationCommandOptionType.User,
                                name: 'user',
                                description: 'Filter history by user',
                                required: false,
                            },
                            {
                                type: ApplicationCommandOptionType.Integer,
                                name: 'limit',
                                description: 'How many entries to show',
                                required: false,
                                minValue: 1,
                                maxValue: 25,
                            },
                        ],
                    },
                ],
                runSlash: async (client, interaction) => {
                    if (!interaction.inCachedGuild()) {
                        await new CreateMessage({ ephemeral: true })
                            .content('This command can only be used in a server.')
                            .send(interaction);
                        return;
                    }

                    const subcommand = interaction.options.getSubcommand(true) as Subcommand;

                    // Discord only checks one permission for the whole command, so check each action here.
                    if (!interaction.memberPermissions.has(REQUIRED_PERMISSIONS[subcommand])) {
                        await new CreateMessage({ ephemeral: true })
                            .content('You do not have permission to use this moderation action.')
                            .send(interaction);
                        return;
                    }

                    await interaction.deferReply();

                    switch (subcommand) {
                        case 'timeout':
                            return this.runTimeout(interaction);
                        case 'kick':
                            return this.runKick(interaction);
                        case 'ban':
                            return this.runBan(interaction);
                        case 'tempban':
                            return this.runTempBan(interaction);
                        case 'history':
                            return this.runHistory(interaction);
                    }
                },
            }),
        ];
    }
}

export default Moderator;
