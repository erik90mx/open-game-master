// oxlint-disable-next-line typescript/triple-slash-reference
/// <reference path="../../../src/types/dice-box-threejs.d.ts" />

declare module "*/openai-tool-route.mjs" {
  export function toolRouteFromError(body: string): "chat" | "chat-no-reasoning" | "responses" | null;
}

declare module '*/postcss-font-rem.mjs' {
  import type { Plugin } from 'postcss';
  function fontRem(): Plugin;
  export default fontRem;
}
