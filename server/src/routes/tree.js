import { Router } from "express";
import { buildTreeGraph } from "../services/treeService.js";

const treeRouter = Router();

treeRouter.get("/tree", (_req, res) => {
  const graph = buildTreeGraph();
  res.json(graph);
});

export default treeRouter;
