import type { Organization } from "better-auth/plugins";
import { AuthResult } from "../AuthFunction";
import { getSessionFromCtx } from "better-auth/api";
import type { Autumn } from "@sdk";

// Get return type of getSessionFromCtx
export type Session = Awaited<ReturnType<typeof getSessionFromCtx>>;

export type OrganizationWithOwnerEmail = Organization & {
  ownerEmail: string | null;
};

export type AutumnOptions = {
  autumn: Autumn;
  // enableOrganizations?: boolean;
  customerScope?: "user" | "organization" | "user_and_organization";
  identify?: (options: {
    session: Session;
    organization?: OrganizationWithOwnerEmail | null;
  }) => AuthResult;
};
