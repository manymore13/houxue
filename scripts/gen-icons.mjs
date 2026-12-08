import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const masterIcon = path.resolve("docs/assets/houxue-icon-1024.png");
if (!fs.existsSync(masterIcon)) {
  console.error("Missing master icon:", masterIcon);
  process.exit(1);
}

execSync(`npx tauri icon "${masterIcon}"`, { stdio: "inherit" });

for (const unused of ["android", "ios"]) {
  const dir = path.resolve("src-tauri/icons", unused);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log("Generated Houxue desktop & Windows Store icons from", masterIcon);
