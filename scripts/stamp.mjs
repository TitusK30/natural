// Run before every push: writes a new version so every open copy of the app notices and updates itself.
import { writeFileSync } from "node:fs";
const version = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
writeFileSync(new URL("../version.json", import.meta.url), JSON.stringify({ version }) + "\n");
console.log("version", version);
