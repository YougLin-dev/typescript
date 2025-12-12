import type { BetterAuthClientPlugin } from "better-auth/client";
import type { autumn as autumnPluginFactory } from "./better-auth";

/**
 * Autumn client plugin for Better Auth.
 *
 * This is a tiny helper to avoid re-writing the `$InferServerPlugin` boilerplate.
 * It is used to infer the server-side Autumn plugin endpoints/types for authClient.
 *
 * Usage (Svelte example):
 *
 * ```ts
 * import { createAuthClient } from "better-auth/svelte";
 * import { autumnClientPlugin } from "autumn-js/better-auth/client";
 *
 * export const authClient = createAuthClient({
 *   plugins: [autumnClientPlugin()],
 * });
 * ```
 */
type AutumnServerPlugin = ReturnType<typeof autumnPluginFactory>;

export const autumnClientPlugin = () => {
  return {
    id: "autumn",
    $InferServerPlugin: {} as AutumnServerPlugin,
  } satisfies BetterAuthClientPlugin;
};

export type AutumnClientPlugin = BetterAuthClientPlugin & {
  $InferServerPlugin: AutumnServerPlugin;
};


