import { spawn } from "node:child_process";
import path from "node:path";

const npmCommand = "npm";
const rootDir = process.cwd();

function runCommand(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(npmCommand, args, {
      cwd,
      stdio: "inherit",
      windowsHide: true,
      shell: true
    });

    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`Command failed in ${cwd}: npm ${args.join(" ")}`));
    });

    child.on("error", reject);
  });
}

async function main() {
  console.log("Installing server dependencies...");
  await runCommand(["--prefix", path.join(rootDir, "server"), "install"], rootDir);
  console.log("Installing client dependencies...");
  await runCommand(["--prefix", path.join(rootDir, "client"), "install"], rootDir);
  console.log("All dependencies installed.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
