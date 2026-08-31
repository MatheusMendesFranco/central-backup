import { readFile } from "node:fs/promises";
import ts from "typescript";

/**
 * Carrega um módulo TypeScript sem dependências de runtime (D1, R2, headers) para
 * que a regra de domínio possa ser testada diretamente, e não por regex no fonte.
 */
export async function loadModule(relativePath) {
  const source = await readFile(new URL(`../${relativePath}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
}
