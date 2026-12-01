// Lets tsx scripts import modules that use Vite's `?url` asset imports
// (e.g. `sql.js/dist/sql-wasm-browser.wasm?url`). Node cannot load those, so
// resolve them to a module exporting the asset's file URL. Node paths in the
// app never use the value; they read the wasm from disk instead.
// Usage: npx tsx --import ./scripts/lib/vite-url-imports.mjs <script>
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (!specifier.endsWith("?url")) return next(specifier, context);
  const target = await next(specifier.slice(0, -"?url".length), context);
  return {
    shortCircuit: true,
    url: "data:text/javascript," + encodeURIComponent("export default " + JSON.stringify(target.url) + ";"),
  };
}
`),
  import.meta.url
);
