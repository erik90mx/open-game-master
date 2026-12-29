// Hooks de resolución y carga para que Node lea los mismos alias que Vite.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve as resolverMotor } from "../../../scripts/lib/register-alias.mjs";
import { puertos } from "./alias.mjs";

const PUERTOS = puertos();

registerHooks({
  resolve(specifier, context, nextResolve) {
    const puerto = PUERTOS.get(specifier);
    if (puerto) return nextResolve(pathToFileURL(puerto).href, context);
    return resolverMotor(specifier, context, nextResolve);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".json")) {
      return nextLoad(url, { ...context, importAttributes: { type: "json" } });
    }
    return nextLoad(url, context);
  },
});
