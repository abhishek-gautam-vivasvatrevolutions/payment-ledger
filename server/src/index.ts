import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { createDb } from "./db.js";
import { typeDefs } from "./schema.js";
import { buildResolvers } from "./resolvers.js";
import { seedIfEmpty } from "./seed.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? path.join(__dirname, "..", "ledger.db");

const db = createDb(DB_PATH);
seedIfEmpty(db);

const apollo = new ApolloServer({
  typeDefs,
  resolvers: buildResolvers(db),
  includeStacktraceInErrorResponses: process.env.NODE_ENV !== "production",
});
await apollo.start();

const app = express();
app.use("/graphql", cors(), express.json(), expressMiddleware(apollo));

// In production the server also serves the built React app.
const clientDist = path.join(__dirname, "..", "..", "client", "dist");
app.use(express.static(clientDist));
app.get(/^(?!\/graphql).*/, (_req, res) => {
  res.sendFile(path.join(clientDist, "index.html"), (err) => {
    if (err) res.status(404).send("UI not built. Run `npm run build` in client/.");
  });
});

app.listen(PORT, () => {
  console.log(`Payment ledger running at http://localhost:${PORT}/graphql (db: ${DB_PATH})`);
});
