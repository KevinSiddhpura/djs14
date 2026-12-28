import {
    MessageFlags,
    type BaseMessageOptions,
    type InteractionReplyOptions,
    type Message,
    type MessageComponentInteraction,
    type MessageEditOptions,
    type RepliableInteraction,
    type SendableChannels,
} from "discord.js";

export interface SafeReplyPayload extends BaseMessageOptions {
    flags?: number;
    attachments?: MessageEditOptions["attachments"];
    ephemeral?: boolean;
    /** Return the sent message when replying to an interaction. */
    fetchReply?: boolean;
}

export type ReplyTarget = RepliableInteraction | MessageComponentInteraction | Message | SendableChannels;

function isInteraction(target: ReplyTarget): target is RepliableInteraction | MessageComponentInteraction {
    return "isRepliable" in target && target.isRepliable();
}

/** Reply, follow up or send, depending on what the target is and whether it was already answered. */
async function safeReply(target: ReplyTarget, payload: SafeReplyPayload): Promise<Message | null> {
    if (!target) throw new Error("safeReply: target is required");

    // `attachments` only applies to edits, so it is left out of new messages.
    const { ephemeral, fetchReply, flags = 0, attachments: _attachments, ...message } = payload;

    if (isInteraction(target)) {
        const resolvedFlags = ephemeral ? flags | MessageFlags.Ephemeral : flags;
        const options = { ...message, flags: resolvedFlags || undefined } as InteractionReplyOptions;

        if (target.deferred || target.replied) return target.followUp(options);

        await target.reply(options);
        return fetchReply ? target.fetchReply() : null;
    }

    // Only interaction replies can be ephemeral.
    const messageFlags = flags & ~MessageFlags.Ephemeral;
    const options = { ...message, flags: messageFlags || undefined };

    if ("reply" in target) return target.reply(options);
    if ("send" in target) return target.send(options);

    throw new Error("safeReply: unsupported target type");
}

export default safeReply;
