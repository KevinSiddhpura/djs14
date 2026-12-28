import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Databases and addon configs are written to ./data, so run each test file in its own empty folder.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "djs14-test-")));
fs.mkdirSync("data");
process.env.LOG_LEVEL ??= "error";
