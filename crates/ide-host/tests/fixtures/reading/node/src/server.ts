import express from "express";
import { dishes } from "./dishes.js";

const app = express();
app.use(express.json());
app.use("/api", dishes);
app.get("/health", (_req, res) => res.send("ok"));
app.route("/boards/:board").get(show).delete(clear);
app.get(`/${process.env.SHOP}/menu`, show);
app.listen(8080);
