import {
  CustomerDataSchema,
  CustomerExpandEnum,
  type AttachResult,
  type BillingPortalResult,
  type CancelResult,
  type CheckResult,
  type CheckoutResult,
  type CreateEntityResult,
  type CreateReferralCodeResult,
  type Customer,
  type CustomerData,
  type DeleteEntityResult,
  type Entity,
  type EntityExpandOption,
  type Product,
  type QueryResult,
  type RedeemReferralCodeResult,
  type SetupPaymentResult,
  type TrackResult,
} from "@sdk";
import type {
  AuthContext,
  BetterAuthPlugin,
  EndpointContext,
  GenericEndpointContext,
} from "better-auth";
import { getSessionFromCtx } from "better-auth/api";
import { createAuthEndpoint } from "better-auth/plugins";
import {
  APIError,
  createEndpoint,
  type EndpointOptions,
  type Status,
} from "better-call";
import { z } from "zod/v4";
import {
  AttachParamsSchema,
  CheckoutParamsSchema,
} from "@/client/types/clientAttachTypes";
import { CreateEntityParamsSchema } from "@/client/types/clientEntTypes";
import {
  CancelParamsSchema,
  CheckParamsSchema,
  OpenBillingPortalParamsSchema,
  QueryParamsSchema,
  SetupPaymentParamsSchema,
  TrackParamsSchema,
} from "@/client/types/clientGenTypes";
import {
  CreateReferralCodeParamsSchema,
  RedeemReferralCodeParamsSchema,
} from "@/client/types/clientReferralTypes";
import {
  getIdentityContext,
  getOrganizationContext,
  scopeContainsOrg,
} from "./utils/betterAuth/middlewares";
import type { AutumnOptions, Session } from "./utils/betterAuth/types";

type LoggerLike = {
  error: (...args: unknown[]) => void;
};

const getLogger = (ctx?: EndpointContext<string, EndpointOptions, AuthContext>) => {
  const context = ctx?.context as unknown;
  if (context && typeof context === "object" && "logger" in context) {
    const logger = (context as { logger?: unknown }).logger;
    if (logger && typeof logger === "object" && "error" in logger) {
      const error = (logger as { error?: unknown }).error;
      if (typeof error === "function") {
        return logger as LoggerLike;
      }
    }
  }
  return console as LoggerLike;
};

type ResolvedIdentity = {
  customerId: string;
  customerData?: CustomerData;
};

async function getSessionSafe(
  ctx: EndpointContext<string, EndpointOptions, AuthContext>
): Promise<Session | null> {
  try {
    return (await getSessionFromCtx(
      ctx as unknown as GenericEndpointContext
    )) as Session;
  } catch {
    return null;
  }
}

/**
 * SECURITY: customerId is derived from session/org/identify only.
 * Never accept client-provided customerId/customer_id.
 */
async function resolveIdentity(
  ctx: EndpointContext<string, EndpointOptions, AuthContext>,
  options: AutumnOptions
): Promise<ResolvedIdentity | null> {
  const session = await getSessionSafe(ctx);
  if (!session?.user?.id) return null;

  const orgContext = await getOrganizationContext(
    ctx as unknown as Parameters<typeof getOrganizationContext>[0],
    options
  );

  if (options.identify) {
    const identity = await getIdentityContext({
      orgContext,
      options,
      session,
    });
    if (!identity?.customerId) return null;
    return {
      customerId: identity.customerId,
      customerData: identity.customerData,
    };
  }

  const userData: CustomerData = {
    email: session.user.email ?? null,
    name: session.user.name ?? null,
    fingerprint: null,
  };

  if (scopeContainsOrg({ options })) {
    if (orgContext.activeOrganization?.id) {
      return {
        customerId: orgContext.activeOrganization.id,
        customerData: {
          email: orgContext.activeOrganizationEmail,
          name: orgContext.activeOrganization.name ?? null,
          fingerprint: null,
        },
      };
    }

    if (options.customerScope === "user_and_organization") {
      return { customerId: session.user.id, customerData: userData };
    }

    return null;
  }

  return { customerId: session.user.id, customerData: userData };
}

function throwAutumnError(params: {
  statusCode?: number;
  message?: string;
  code?: string;
}) {
  throw new APIError((params.statusCode as Status) ?? "BAD_REQUEST", {
    message: params.message ?? "Unknown error",
    code: params.code ?? "autumn_error",
  });
}

const CustomerDataInputSchema = CustomerDataSchema.optional();

const CreateCustomerBodySchema = z
  .object({
    errorOnNotFound: z.boolean().optional(),
    expand: z.array(CustomerExpandEnum).optional(),
    // Added for better-auth client compatibility (ReactAutumnClient injects this)
    customerData: CustomerDataInputSchema,
  })
  .strict();

const CheckoutBodySchema = CheckoutParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const AttachBodySchema = AttachParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const SetupPaymentBodySchema = SetupPaymentParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const CancelBodySchema = CancelParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const CheckBodySchema = CheckParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const TrackBodySchema = TrackParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const QueryBodySchema = QueryParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const BillingPortalBodySchema = OpenBillingPortalParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const CreateReferralCodeBodySchema = CreateReferralCodeParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const RedeemReferralCodeBodySchema = RedeemReferralCodeParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

const CreateEntityBodySchema = CreateEntityParamsSchema.extend({
  customerData: CustomerDataInputSchema,
}).strict();

export const autumn = (options: AutumnOptions) => {
  const autumnClient = options.autumn;

  return {
    id: "autumn",

    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              create: {
                after: async (
                  user: { id: string; email: string | null; name: string | null },
                  ctx?: EndpointContext<string, EndpointOptions, AuthContext>
                ) => {
                  if (!ctx) return;
                  try {
                    await autumnClient.customers.create({
                      id: user.id,
                      email: user.email,
                      name: user.name,
                    });
                  } catch (error) {
                    getLogger(ctx).error("[Autumn] Failed to create customer:", error);
                  }
                },
              },
              update: {
                after: async (
                  user: { id: string; email: string | null; name: string | null },
                  ctx?: EndpointContext<string, EndpointOptions, AuthContext>
                ) => {
                  if (!ctx) return;
                  try {
                    await autumnClient.customers.update(user.id, {
                      email: user.email,
                      name: user.name,
                    });
                  } catch (error) {
                    getLogger(ctx).error("[Autumn] Failed to update customer:", error);
                  }
                },
              },
            },
          },
        },
      };
    },

    endpoints: {
      /**
       * Create/sync customer from authenticated session.
       * If unauthenticated and `errorOnNotFound === false`, returns 202 + null.
       */
      createCustomer: createEndpoint(
        "/autumn/customers",
        {
          method: "POST",
          use: [],
          body: CreateCustomerBodySchema,
          metadata: {
            isAction: false,
          },
        },
        async (ctx): Promise<Customer | null> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            if (ctx.body?.errorOnNotFound === false) {
              return ctx.json(null, { status: 202 });
            }
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.customers.create({
            id: identity.customerId,
            ...identity.customerData,
            expand: ctx.body?.expand,
          });

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as Customer);
        }
      ),

      listProducts: createAuthEndpoint(
        "/autumn/products",
        { method: "GET", use: [] },
        async (ctx): Promise<{ list: Product[] }> => {
          // Require auth (consistent with other billing endpoints)
          const session = await getSessionSafe(ctx);
          if (!session?.user?.id) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.products.list();

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as { list: Product[] });
        }
      ),

      checkout: createAuthEndpoint(
        "/autumn/checkout",
        { method: "POST", use: [], body: CheckoutBodySchema },
        async (ctx): Promise<CheckoutResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          if (!ctx.body.productId) {
            throw new APIError("BAD_REQUEST", {
              message: "productId is required",
              code: "missing_product_id",
            });
          }

          const params = {
            customer_id: identity.customerId,
            product_id: ctx.body.productId,
            product_ids: ctx.body.productIds,
            entity_id: ctx.body.entityId,
            options: ctx.body.options?.map((o) => ({
              feature_id: o.featureId,
              quantity: o.quantity,
            })),
            force_checkout: ctx.body.forceCheckout,
            free_trial: ctx.body.freeTrial,
            success_url: ctx.body.successUrl,
            reward: ctx.body.reward,
            entity_data: ctx.body.entityData,
            checkout_session_params: ctx.body.checkoutSessionParams,
            customer_data: identity.customerData,
          };

          const result = await autumnClient.checkout(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as CheckoutResult);
        }
      ),

      attach: createAuthEndpoint(
        "/autumn/attach",
        { method: "POST", use: [], body: AttachBodySchema },
        async (ctx): Promise<AttachResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            product_id: ctx.body.productId,
            product_ids: ctx.body.productIds,
            entity_id: ctx.body.entityId,
            options: ctx.body.options?.map((o) => ({
              feature_id: o.featureId,
              quantity: o.quantity,
            })),
            free_trial: ctx.body.freeTrial,
            success_url: ctx.body.successUrl,
            metadata: ctx.body.metadata,
            force_checkout: ctx.body.forceCheckout,
            entity_data: ctx.body.entityData,
            checkout_session_params: ctx.body.checkoutSessionParams,
            reward: ctx.body.reward,
            customer_data: identity.customerData,
          };

          const result = await autumnClient.attach(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as AttachResult);
        }
      ),

      setupPayment: createAuthEndpoint(
        "/autumn/setup_payment",
        { method: "POST", use: [], body: SetupPaymentBodySchema },
        async (ctx): Promise<SetupPaymentResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            success_url: ctx.body.successUrl,
            checkout_session_params: ctx.body.checkoutSessionParams,
            customer_data: identity.customerData,
          };

          const result = await autumnClient.setupPayment(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as SetupPaymentResult);
        }
      ),

      cancel: createAuthEndpoint(
        "/autumn/cancel",
        { method: "POST", use: [], body: CancelBodySchema },
        async (ctx): Promise<CancelResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            product_id: ctx.body.productId,
            entity_id: ctx.body.entityId,
            cancel_immediately: ctx.body.cancelImmediately,
          };

          const result = await autumnClient.cancel(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as CancelResult);
        }
      ),

      billingPortal: createAuthEndpoint(
        "/autumn/billing_portal",
        {
          method: "POST",
          use: [],
          body: BillingPortalBodySchema,
          metadata: { isAction: false },
        },
        async (ctx): Promise<BillingPortalResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.customers.billingPortal(
            identity.customerId,
            { return_url: ctx.body.returnUrl }
          );

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as BillingPortalResult);
        }
      ),

      check: createAuthEndpoint(
        "/autumn/check",
        { method: "POST", use: [], body: CheckBodySchema },
        async (ctx): Promise<CheckResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            feature_id: ctx.body.featureId,
            product_id: ctx.body.productId,
            entity_id: ctx.body.entityId,
            required_balance: ctx.body.requiredBalance,
            send_event: ctx.body.sendEvent,
            with_preview: ctx.body.withPreview,
            entity_data: ctx.body.entityData,
            properties: ctx.body.properties,
            customer_data: identity.customerData,
          };

          const result = await autumnClient.check(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as CheckResult);
        }
      ),

      track: createAuthEndpoint(
        "/autumn/track",
        { method: "POST", use: [], body: TrackBodySchema },
        async (ctx): Promise<TrackResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            value: ctx.body.value,
            feature_id: ctx.body.featureId,
            event_name: ctx.body.eventName,
            entity_id: ctx.body.entityId,
            idempotency_key: ctx.body.idempotencyKey,
            entity_data: ctx.body.entityData,
            customer_data: identity.customerData,
          };

          const result = await autumnClient.track(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as TrackResult);
        }
      ),

      query: createAuthEndpoint(
        "/autumn/query",
        { method: "POST", use: [], body: QueryBodySchema },
        async (ctx): Promise<QueryResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const params = {
            customer_id: identity.customerId,
            feature_id: ctx.body.featureId,
            range: ctx.body.range,
          };

          const result = await autumnClient.query(params);

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as QueryResult);
        }
      ),

      createReferralCode: createAuthEndpoint(
        "/autumn/referrals/code",
        { method: "POST", use: [], body: CreateReferralCodeBodySchema },
        async (ctx): Promise<CreateReferralCodeResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.referrals.createCode({
            customer_id: identity.customerId,
            program_id: ctx.body.programId,
          });

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as CreateReferralCodeResult);
        }
      ),

      redeemReferralCode: createAuthEndpoint(
        "/autumn/referrals/redeem",
        { method: "POST", use: [], body: RedeemReferralCodeBodySchema },
        async (ctx): Promise<RedeemReferralCodeResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.referrals.redeemCode({
            customer_id: identity.customerId,
            code: ctx.body.code,
          });

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as RedeemReferralCodeResult);
        }
      ),

      createEntity: createAuthEndpoint(
        "/autumn/entities",
        { method: "POST", use: [], body: CreateEntityBodySchema },
        async (ctx): Promise<CreateEntityResult> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.entities.create(identity.customerId, {
            id: ctx.body.id,
            name: ctx.body.name ?? "",
            feature_id: ctx.body.featureId,
            customer_data: identity.customerData,
          });

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as CreateEntityResult);
        }
      ),

      getEntity: createAuthEndpoint(
        "/autumn/entities/:entityId",
        { method: "GET", use: [] },
        async (ctx): Promise<Entity> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          let expand: EntityExpandOption[] | undefined;
          try {
            const url = new URL((ctx.request as Request).url);
            const expandRaw = url.searchParams.get("expand");
            if (expandRaw) {
              expand = expandRaw
                .split(",")
                .filter((x): x is EntityExpandOption => x === "invoices");
            }
          } catch {
            // ignore
          }

          const result = await autumnClient.entities.get(
            identity.customerId,
            ctx.params.entityId,
            expand ? { expand } : undefined
          );

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as Entity);
        }
      ),

      deleteEntity: createAuthEndpoint(
        "/autumn/entities/:entityId",
        { method: "DELETE", use: [] },
        async (ctx): Promise<{ success: boolean }> => {
          const identity = await resolveIdentity(ctx, options);
          if (!identity?.customerId) {
            throw new APIError("UNAUTHORIZED", {
              message: "Authentication required",
              code: "unauthorized",
            });
          }

          const result = await autumnClient.entities.delete(
            identity.customerId,
            ctx.params.entityId
          );

          if (result.error) {
            throwAutumnError({
              statusCode: result.statusCode,
              message: result.error.message,
              code: result.error.code,
            });
          }

          return ctx.json(result.data as { success: boolean });
        }
      ),
    },
  } satisfies BetterAuthPlugin;
};

// // Function to create endpoint configurations (to access options parameter)
// const createEndpointConfigs = (options?: AutumnOptions): EndpointConfig[] => [
//   {
//     key: "identifyOrg",
//     path: "/autumn/identify-org",
//     method: "GET",
//     useAuth: false,
//     customHandler: async (ctx) => {
//       const session = await getSessionFromCtx(
//         ctx as Parameters<typeof getSessionFromCtx>[0]
//       );
//       const org = (
//         ctx.context as unknown as { activeOrganization: Organization }
//       ).activeOrganization;
//       return ctx.json({
//         orgId: org?.id,
//         identity: (ctx.context as unknown as { autumnIdentity: AuthResult })
//           .autumnIdentity,
//         session,
//         org,
//       });
//     },
//   },
//   {
//     key: "createCustomer",
//     path: "/autumn/customers",
//     method: "POST",
//     useAuth: false,
//     body: z.object({
//       errorOnNotFound: z.boolean().optional(),
//       expand: z.array(CustomerExpandEnum).optional(),
//     }),
//     metadata: {
//       isAction: false,
//     },
//     customHandler: async (ctx) => {
//       const session = await getSessionFromCtx(
//         ctx as Parameters<typeof getSessionFromCtx>[0]
//       );

//       return await handleReq({ ctx, options, method: "POST", session });
//     },
//   },
//   {
//     key: "listProducts",
//     path: "/autumn/products",
//     method: "GET",
//     useAuth: false,
//     customHandler: async (ctx) => {
//       return await handleReq({ ctx, options, method: "GET" });
//     },
//   },
//   {
//     key: "checkout",
//     path: "/autumn/checkout",
//     method: "POST",
//     body: CheckoutParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "attach",
//     path: "/autumn/attach",
//     method: "POST",
//     body: AttachParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "check",
//     path: "/autumn/check",
//     method: "POST",
//     body: CheckParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "track",
//     path: "/autumn/track",
//     method: "POST",
//     body: TrackParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "cancel",
//     path: "/autumn/cancel",
//     method: "POST",
//     body: CancelParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "createReferralCode",
//     path: "/autumn/referrals/code",
//     method: "POST",
//     body: CreateReferralCodeParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "redeemReferralCode",
//     path: "/autumn/referrals/redeem",
//     method: "POST",
//     body: RedeemReferralCodeParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "billingPortal",
//     path: "/autumn/billing_portal",
//     method: "POST",
//     body: OpenBillingPortalParamsSchema,
//     useAuth: true,
//     metadata: {
//       isAction: false,
//     },
//   },
//   {
//     key: "createEntity",
//     path: "/autumn/entities",
//     method: "POST",
//     body: CreateEntityParamsSchema,
//     useAuth: true,
//   },
//   {
//     key: "getEntity",
//     path: "/autumn/entities/:entityId",
//     method: "GET",
//     useAuth: true,
//   },
//   {
//     key: "deleteEntity",
//     path: "/autumn/entities/:entityId",
//     method: "DELETE",
//     useAuth: true,
//   },
// ];

// // Endpoint configuration type
// interface EndpointConfig {
//   key: string;
//   path: string;
//   method: Method;
//   body?: ZodSchema;
//   metadata?: Record<string, unknown>;
//   useAuth?: boolean;
//   customHandler?: (
//     ctx: EndpointContext<string, EndpointOptions, AuthContext>,
//     options?: AutumnOptions
//   ) => Promise<any>;
// }
