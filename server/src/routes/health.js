import { Router } from "express";
import { appConfig } from "../config/appConfig.js";

const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "chattree-server",
    defaultProvider: appConfig.llm.defaultProvider,
    defaultModel: appConfig.llm.defaultModel
  });
});

export default healthRouter;
