import { getSessionFromCtx } from "better-auth/api";
import type { AuthContext, EndpointContext, GenericEndpointContext } from "better-auth";
import type { Organization } from "better-auth/plugins";
import type { EndpointOptions } from "better-call";
import type { AutumnOptions } from "./types";
import type { OrganizationWithOwnerEmail, Session } from "./types";

export const scopeContainsOrg = ({ options }: { options?: AutumnOptions }) => {
  return (
    options?.customerScope === "organization" ||
    options?.customerScope === "user_and_organization"
  );
};

type AdapterWhereClause = {
  field: string;
  value: unknown;
};

type AdapterFindArgs = {
  model: string;
  where: AdapterWhereClause[];
};

type AdapterLike = {
  findOne(args: AdapterFindArgs): Promise<unknown | null>;
  findMany(args: AdapterFindArgs): Promise<unknown[]>;
};

type OrgOptionsLike = {
  creatorRole?: string;
};

type ContextWithAdapter = AuthContext & {
  adapter: AdapterLike;
  orgOptions?: OrgOptionsLike;
};

type AutumnEndpointContext = EndpointContext<string, EndpointOptions, ContextWithAdapter>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const readString = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

const parseMember = (
  value: unknown
): { userId: string; role: string } | null => {
  if (!isRecord(value)) return null;
  const userId = readString(value.userId);
  const role = readString(value.role);
  if (!userId || !role) return null;
  return { userId, role };
};

const parseUserEmail = (value: unknown): string | null => {
  if (!isRecord(value)) return null;
  const email = value.email;
  if (email === null) return null;
  return readString(email);
};

const parseOrganization = (value: unknown): Organization | null => {
  if (!isRecord(value)) return null;
  const id = readString(value.id);
  if (!id) return null;
  return value as Organization;
};

export type OrganizationContext = {
  activeOrganizationId: string | null;
  activeOrganization: Organization | null;
  activeOrganizationEmail: string | null;
};

export async function getOrganizationContext(
  ctx: AutumnEndpointContext,
  options?: AutumnOptions
): Promise<OrganizationContext> {
  if (!scopeContainsOrg({ options }) && !options?.identify) {
    return {
      activeOrganizationId: null,
      activeOrganization: null,
      activeOrganizationEmail: null,
    };
  }

  try {
    const session = (await getSessionFromCtx(
      ctx as unknown as GenericEndpointContext
    )) as Session;
    const orgId = session?.session?.activeOrganizationId ?? null;

    if (orgId && session?.user?.id) {
      // Check if user is a member of the organization
      const [member, organization] = await Promise.all([
        ctx.context.adapter.findOne({
          model: "member",
          where: [
            { field: "userId", value: session.user.id },
            { field: "organizationId", value: orgId },
          ],
        }),
        ctx.context.adapter.findOne({
          model: "organization",
          where: [{ field: "id", value: orgId }],
        }),
      ]);

      // console.log("[org context] member: ", member);

      const parsedMember = parseMember(member);
      if (!parsedMember) {
        return {
          activeOrganizationId: null,
          activeOrganization: null,
          activeOrganizationEmail: null,
        };
      }

      const creatorRole = ctx.context.orgOptions?.creatorRole || "owner";
      let ownerUserId =
        parsedMember.role === creatorRole ? parsedMember.userId : null;
      let owner = null;
      if (parsedMember.role !== creatorRole) {
        const ownerMembers: unknown[] = await ctx.context.adapter.findMany({
          model: "member",
          where: [
            { field: "organizationId", value: orgId },
            { field: "role", value: creatorRole },
          ],
        });
        const firstOwnerMember = ownerMembers
          .map(parseMember)
          .find((m): m is { userId: string; role: string } => m !== null);
        ownerUserId = firstOwnerMember?.userId ?? null;
      }

      if (ownerUserId) {
        owner = await ctx.context.adapter.findOne({
          model: "user",
          where: [{ field: "id", value: ownerUserId }],
        });
      }

      // console.log("[org context] organization: ", organization);
      // console.log("[org context] ownerEmail: ", (owner as any)?.email);

      const parsedOrganization = parseOrganization(organization);
      const ownerEmail = parseUserEmail(owner);

      return {
        activeOrganizationId: orgId,
        activeOrganization: parsedOrganization,
        activeOrganizationEmail: ownerEmail,
      };
    }

    return {
      activeOrganizationId: null,
      activeOrganization: null,
      activeOrganizationEmail: null,
    };
  } catch (error) {
    // If there's any error (like no session), just return null values
    console.log("[org context error]", error);
    return {
      activeOrganizationId: null,
      activeOrganization: null,
      activeOrganizationEmail: null,
    };
  }
}

export async function getIdentityContext({
  orgContext,
  options,
  session,
}: {
  orgContext: OrganizationContext;
  options?: AutumnOptions;
  session: Session;
}) {
  if (!options?.identify) return null;

  const orgData: OrganizationWithOwnerEmail | null =
    orgContext.activeOrganization?.id
      ? ({
          ...orgContext.activeOrganization,
          ownerEmail: orgContext.activeOrganizationEmail,
        } satisfies OrganizationWithOwnerEmail)
      : null;

  try {
    const identity = await options.identify({
      session,
      organization: orgData,
    });
    return identity;
  } catch (error) {
    console.log("[identity context error]", error);
    return null;
  }
}
