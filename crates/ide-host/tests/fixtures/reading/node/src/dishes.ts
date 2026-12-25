import { Router } from "express";

export const dishes = Router();

// Don't count what is in a comment: dishes.get("/never", show)
dishes.post("/dishes/:id/done", (req, res) => {
  res.json({ note: "It's done" });
});
