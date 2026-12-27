import { cpSync, copyFileSync } from "node:fs";
cpSync("adapters/chrome", "dist/chrome", { recursive: true });
copyFileSync("dist/memory/path-check.js", "dist/chrome/path-check.js");
