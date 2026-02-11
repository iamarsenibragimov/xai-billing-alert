import type { KeyValidationResponse, BalanceInfo } from "./types.js";

const BASE_URL = "https://management-api.x.ai";

/** Error thrown when the x.ai API returns a non-OK response */
export class XaiApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "XaiApiError";
  }
}

/** Make an authenticated GET request to the x.ai Management API */
async function apiGet(
  path: string,
  managementKey: string,
): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${managementKey}` },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new XaiApiError(
      res.status,
      `x.ai API error ${res.status}: ${body || res.statusText}`,
    );
  }

  return res.json();
}

/**
 * Validate a management key and return team info.
 * Calls GET /auth/management-keys/validation
 *
 * Response format:
 *   { apiKeyId, teamId, name, acls: ["team-token:endpoint:BillingRead"], ... }
 */
export async function validateKey(
  managementKey: string,
): Promise<KeyValidationResponse> {
  const data = (await apiGet(
    "/auth/management-keys/validation",
    managementKey,
  )) as Record<string, unknown>;

  const teamId = (data.teamId as string) ?? (data.team_id as string) ?? "";
  const keyName = (data.name as string) ?? "";
  const acls = (data.acls as string[]) ?? [];

  if (!teamId) {
    throw new XaiApiError(
      0,
      "Could not determine team ID from key validation response",
    );
  }

  // Check if key has billing read permission
  const hasBillingRead = acls.some((acl) =>
    acl.toLowerCase().includes("billingread"),
  );

  return { teamId, teamName: keyName || teamId, hasBillingRead, acls };
}

/**
 * Get real-time prepaid credit balance for a team.
 * Calls GET /v1/billing/teams/{teamId}/postpaid/invoice/preview
 *
 * Response format:
 *   {
 *     coreInvoice: {
 *       prepaidCredits: { val: "-49549" },    // total prepaid credits (cents, negative)
 *       prepaidCreditsUsed: { val: "-20704" }, // credits used this period (cents, negative)
 *       ...
 *     },
 *     billingCycle: { year: 2026, month: 2 }
 *   }
 *
 * Balance = |prepaidCredits| - |prepaidCreditsUsed|
 */
export async function getBalance(
  managementKey: string,
  teamId: string,
): Promise<BalanceInfo> {
  const data = (await apiGet(
    `/v1/billing/teams/${teamId}/postpaid/invoice/preview`,
    managementKey,
  )) as Record<string, unknown>;

  const coreInvoice = data.coreInvoice as Record<string, unknown> | undefined;
  if (!coreInvoice) {
    console.log(
      "[api] Unexpected invoice preview response:",
      JSON.stringify(data, null, 2),
    );
    return { balance: 0 };
  }

  const prepaidCredits = (coreInvoice.prepaidCredits as { val?: string })?.val;
  const prepaidCreditsUsed = (
    coreInvoice.prepaidCreditsUsed as { val?: string }
  )?.val;

  if (!prepaidCredits) {
    console.log("[api] No prepaidCredits in response");
    return { balance: 0 };
  }

  // Both values are negative cents: prepaidCredits = total available, prepaidCreditsUsed = consumed
  // Balance = |prepaidCredits| - |prepaidCreditsUsed|
  const totalCents = Math.abs(parseInt(prepaidCredits, 10));
  const usedCents = Math.abs(parseInt(prepaidCreditsUsed ?? "0", 10));
  const balance = Math.max(0, (totalCents - usedCents) / 100);

  return { balance };
}
