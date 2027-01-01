import path from "node:path";
import { fileURLToPath } from "node:url";
import { TarsilaApiGateway } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectsRoot =
  process.env.TARSILA_HUB_DIR ||
  path.resolve(process.cwd(), ".tarsila-hub", "projects");
const webDistDir = path.resolve(__dirname, "../../web/dist");
const docsRoot = path.resolve(__dirname, "../../..");
const port = Number(process.env.PORT || 4307);

const gateway = new TarsilaApiGateway({ projectsRoot, webDistDir, docsRoot });
const url = await gateway.start(port);

console.log(`Tarsila API Gateway rodando em ${url}`);
console.log(`Projetos do Hub em: ${projectsRoot}`);

process.on("SIGINT", async () => {
  await gateway.close();
  process.exit(0);
});
