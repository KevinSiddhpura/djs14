/** True for files the bot can load: .ts when run through tsx, .js once built. */
export function isModuleFile(fileName: string): boolean {
    return /\.(js|ts)$/.test(fileName) && !fileName.endsWith(".d.ts");
}

/** Load a file and return its default export, or `module.exports` for plain CommonJS files. */
export function loadModule<T>(file: string, { fresh = false } = {}): T {
    if (fresh) delete require.cache[require.resolve(file)];

    const loaded = require(file);
    return loaded?.__esModule && "default" in loaded ? loaded.default : loaded;
}
