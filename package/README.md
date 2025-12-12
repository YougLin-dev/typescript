# Autumn JS Library

`autumn-js` is a JavaScript/TypeScript library for interacting with the Autumn pricing and billing platform. This package provides both a server-side SDK for the Autumn API and a React package for client-side implementation.

## Installation

```bash
npm install autumn-js
```

## Better Auth integration

### Server (Better Auth plugin)

We recommend **creating the `Autumn` SDK instance on the server** and passing it into the Better Auth plugin.

```ts
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";
import { autumn } from "autumn-js/better-auth";
import { Autumn } from "autumn-js";

const autumnSdk = new Autumn({
  url: process.env.AUTUMN_URL,
  secretKey: process.env.AUTUMN_SECRET_KEY,
});

export const auth = betterAuth({
  plugins: [
    organization(),
    autumn({
      autumn: autumnSdk,
      // customerScope: "user" | "organization" | "user_and_organization"
      customerScope: "user_and_organization",
      /**
       * Optional: override how customerId/customerData are derived.
       * SECURITY: this runs server-side. Never trust client-provided IDs.
       */
      identify: async ({ session, organization }) => {
        // choose org id when active, else fallback to user id
        const id = organization?.id ?? session?.user?.id;
        if (!id) return null;
        return {
          customerId: id,
          customerData: {
            name: session.user.name ?? undefined,
            email: session.user.email ?? undefined,
          },
        };
      },
    }),
  ],
});
```

### Client (Better Auth authClient)

If you use Better Auth’s `createAuthClient` (e.g. Svelte), you can add an Autumn client plugin so the client infers the server plugin endpoints/types.

```ts
import { createAuthClient } from "better-auth/svelte";
import { autumnClientPlugin } from "autumn-js/better-auth/client";

export const authClient = createAuthClient({
  plugins: [autumnClientPlugin()],
});
```

Notes:
- The Autumn Better Auth endpoints accept **camelCase** payloads (e.g. `productId`, `returnUrl`), and the server maps them to Autumn API snake_case internally.
- Customer identity is always derived from **session / active organization / server-side `identify()`** — client input cannot override it.

## Docs
To learn how to use `autumn-js`, visit our documentation [here](https://docs.useautumn.com)