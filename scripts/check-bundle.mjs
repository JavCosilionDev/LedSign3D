import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** Presupuesto de bundle (gzip) acordado para v0.1. */
const BUDGETS = {
  js: 512 * 1024,
  css: 32 * 1024,
};

const assetsDir = join("dist", "assets");
if (!existsSync(assetsDir)) {
  console.error("No existe dist/assets. Ejecuta `npm run build` antes de comprobar el bundle.");
  process.exit(1);
}

const totals = { js: 0, css: 0 };
for (const name of readdirSync(assetsDir)) {
  const extension = name.slice(name.lastIndexOf(".") + 1);
  if (extension !== "js" && extension !== "css") continue;
  const size = gzipSync(readFileSync(join(assetsDir, name))).length;
  totals[extension] += size;
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${name}`);
}

let failed = false;
for (const [kind, budget] of Object.entries(BUDGETS)) {
  const total = totals[kind];
  const status = total <= budget ? "OK" : "EXCEDIDO";
  console.log(
    `${kind.toUpperCase()} gzip: ${(total / 1024).toFixed(1)} KB / ` +
      `${(budget / 1024).toFixed(1)} KB (${status})`,
  );
  if (total > budget) failed = true;
}

if (failed) {
  console.error("El bundle supera el presupuesto. Revisa los chunks o ajusta el límite.");
  process.exit(1);
}
