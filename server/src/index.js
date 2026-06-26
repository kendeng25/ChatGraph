import express from "express";
import { appConfig } from "./config/appConfig.js";
import { env } from "./config/env.js";
import { runMigrations } from "./db/migrate.js";
import { errorHandler } from "./middleware/errorHandler.js";
import attachmentsRouter from "./routes/attachments.js";
import chatRouter from "./routes/chat.js";
import chatsRouter from "./routes/chats.js";
import healthRouter from "./routes/health.js";
import segmentsRouter from "./routes/segments.js";
import treeRouter from "./routes/tree.js";

const app = express();
const port = Number(env.port || appConfig.server.port);

runMigrations();

app.use(express.json({ limit: "1mb" }));
app.use("/api", healthRouter);
app.use("/api", attachmentsRouter);
app.use("/api", chatsRouter);
app.use("/api", chatRouter);
app.use("/api", segmentsRouter);
app.use("/api", treeRouter);
app.use(errorHandler);

const server = app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

server.on("error", (error) => {
  if (error?.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the existing process and retry.`);
    process.exit(1);
  }
  throw error;
});
