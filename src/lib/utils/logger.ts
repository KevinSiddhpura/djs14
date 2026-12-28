import kleur from "kleur";
import util from "node:util";

type Level = "error" | "warn" | "info" | "debug";

const LEVEL: Record<Level, number> = {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3,
};

const CONSOLE = {
    error: console.error,
    warn: console.warn,
    info: console.info,
    debug: console.debug,
};

const LABEL: Record<Level, string> = {
    error: "ERROR",
    warn: "WARN ",
    info: "INFO ",
    debug: "DEBUG",
};

const COLOR: Record<Level, (text: string) => string> = {
    error: (text) => kleur.red(text),
    warn: (text) => kleur.yellow(text),
    info: (text) => kleur.green(text),
    debug: (text) => kleur.gray(text),
};

function getThreshold() {
    const envLevel = String(process.env.LOG_LEVEL || "info").toLowerCase();
    return LEVEL[envLevel as Level] ?? LEVEL.info;
}

function showTimestamp() {
    return String(process.env.LOG_TIME || "false").toLowerCase() === "true";
}

function showErrorStack() {
    const flag = String(process.env.LOG_STACK || "auto").toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return getThreshold() >= LEVEL.debug;
}

function shouldLog(level: Level) {
    return LEVEL[level] <= getThreshold();
}

function formatValue(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Error) return showErrorStack() ? (value.stack || value.message) : value.message;
    return util.inspect(value, { depth: 3, colors: false, compact: true, breakLength: 100 });
}

function normalizeArgs(args: unknown[]): { scope: string | null; message: string; meta: unknown[] } {
    const values = [...args];
    let scope: string | null = null;

    if (
        values.length >= 2 &&
        typeof values[0] === "string" &&
        (typeof values[1] === "string" || values[1] instanceof Error)
    ) {
        scope = values.shift() as string;
    }

    if (values.length === 0) {
        return { scope, message: "", meta: [] };
    }

    const first = values.shift();

    if (first instanceof Error) {
        return {
            scope,
            message: first.message,
            // The full error is only useful for its stack. The message is already in the line.
            meta: showErrorStack() ? [first, ...values] : values,
        };
    }

    return {
        scope,
        message: formatValue(first),
        meta: values,
    };
}

function write(level: Level, ...args: unknown[]) {
    if (!shouldLog(level)) return;

    const { scope, message, meta } = normalizeArgs(args);
    const badge = COLOR[level](`[${LABEL[level]}]`);
    const timeText = showTimestamp()
        ? kleur.gray(new Date().toISOString().slice(11, 19))
        : "";
    const scopeText = scope ? kleur.gray(`${scope}:`) : "";
    const line = [timeText, badge, scopeText, message].filter(Boolean).join(" ");

    const renderedMeta = meta.map(formatValue);
    CONSOLE[level](line, ...renderedMeta);
}

const logger = {
    error: (...args: unknown[]) => write("error", ...args),
    warn: (...args: unknown[]) => write("warn", ...args),
    info: (...args: unknown[]) => write("info", ...args),
    debug: (...args: unknown[]) => write("debug", ...args),
};

export default logger;
