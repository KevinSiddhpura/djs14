import { Colors, EmbedBuilder, type APIEmbedField, type ColorResolvable } from "discord.js";

export interface CreateEmbedOptions {
    title?: string;
    description?: string;
    color?: ColorResolvable;
    thumbnail?: string;
    image?: string;
    footer?: { text: string; iconURL?: string };
    author?: { name: string; iconURL?: string };
    fields?: APIEmbedField[];
    /** Add the current time. */
    timestamp?: boolean;
}

class CreateEmbed {
    private readonly embed: EmbedBuilder;

    constructor(input: CreateEmbedOptions = {}) {
        this.embed = new EmbedBuilder().setColor(Colors.DarkButNotBlack);

        if (input.title) this.title(input.title);
        if (input.description) this.description(input.description);
        if (input.color !== undefined) this.color(input.color);
        if (input.thumbnail) this.thumbnail(input.thumbnail);
        if (input.image) this.image(input.image);
        if (input.footer) this.footer(input.footer.text, input.footer.iconURL);
        if (input.author) this.author(input.author.name, input.author.iconURL);
        if (input.fields?.length) this.fields(input.fields);
        if (input.timestamp) this.timestamp();
    }

    title(value: string): this {
        this.embed.setTitle(value);
        return this;
    }

    description(value: string): this {
        this.embed.setDescription(value);
        return this;
    }

    color(value: ColorResolvable): this {
        this.embed.setColor(value);
        return this;
    }

    thumbnail(url: string): this {
        this.embed.setThumbnail(url);
        return this;
    }

    image(url: string): this {
        this.embed.setImage(url);
        return this;
    }

    footer(text: string, iconURL?: string): this {
        this.embed.setFooter({ text, iconURL });
        return this;
    }

    author(name: string, iconURL?: string): this {
        this.embed.setAuthor({ name, iconURL });
        return this;
    }

    field(field: APIEmbedField): this {
        this.embed.addFields({
            name: field.name,
            value: field.value,
            inline: field.inline ?? false,
        });
        return this;
    }

    fields(fields: APIEmbedField[]): this {
        for (const field of fields) this.field(field);
        return this;
    }

    timestamp(): this {
        this.embed.setTimestamp();
        return this;
    }

    build(): EmbedBuilder {
        return this.embed;
    }
}

export default CreateEmbed;
