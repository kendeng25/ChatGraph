import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

const npmCommand = "npm";
const rootDir = process.cwd();

function runNpm(args, cwd, detached = false) {
  return spawn(npmCommand, args, {
    cwd,
    stdio: "inherit",
    detached,
    windowsHide: true,
    shell: true
  });
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once("error", () => resolve(false))
      .once("listening", () => {
        tester.close(() => resolve(true));
      })
      .listen(port);
  });
}

async function main() {
  const frontendPortFree = await isPortAvailable(5173);
  const backendPortFree = await isPortAvailable(3001);

  if (!frontendPortFree || !backendPortFree) {
    console.error("Cannot start dev servers because required ports are already in use.");
    if (!frontendPortFree) {
      console.error("- Port 5173 is busy (frontend)");
    }
    if (!backendPortFree) {
      console.error("- Port 3001 is busy (backend)");
    }
    console.error("Please stop the existing process and run `npm run dev` again.");
    process.exit(1);
  }

  console.log("Starting backend and frontend...");
  const serverProcess = runNpm(["--prefix", path.join(rootDir, "server"), "run", "dev"], rootDir);
  const clientProcess = runNpm(["--prefix", path.join(rootDir, "client"), "run", "dev"], rootDir);

  console.log("\nOpen this URL in your browser:");
  console.log("http://localhost:5173");
  console.log("\nBackend health check:");
  console.log("http://localhost:3001/api/health\n");

  const cleanup = () => {
    if (!serverProcess.killed) {
      serverProcess.kill();
    }
    if (!clientProcess.killed) {
      clientProcess.kill();
    }
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });

  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  serverProcess.on("exit", (code) => {
    if (code !== 0) {
      console.error(`Backend process exited with code ${code}`);
      cleanup();
      process.exit(code || 1);
    }
  });

  clientProcess.on("exit", (code) => {
    if (code !== 0) {
      console.error(`Frontend process exited with code ${code}`);
      cleanup();
      process.exit(code || 1);
    }
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
