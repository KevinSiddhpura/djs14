import { config } from "dotenv";

// Imported first in index.ts so that every other module, including the config, can read .env values.
config({ quiet: true });
