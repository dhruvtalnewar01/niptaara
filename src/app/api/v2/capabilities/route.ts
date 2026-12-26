import { NextResponse } from "next/server";
import { INDIC_LANGUAGES } from "@/types/case";
import type { CapabilitiesPayload } from "@/types/task";
import { getSarvamIntegrationLedger } from "@/lib/sarvam/ledger";
import { buildApiErrorResponse, getSessionUser, makeRequestId } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await getSessionUser(req);
    const hasSarvamKey = Boolean(process.env.SARVAM_API_KEY?.trim());

    const integrations = getSarvamIntegrationLedger({
      hasSarvamApiKey: hasSarvamKey,
      paidLiveEnabled: hasSarvamKey,
      SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    });

    const payload: CapabilitiesPayload = {
      authenticated: Boolean(user),
      user,
      supportedModes: ["do_for_me", "do_with_me", "help_start"],
      supportedLanguages: INDIC_LANGUAGES.map((lang) => lang.code),
      maxUploadBytes: 4 * 1024 * 1024,
      paidLiveEnabled: hasSarvamKey,
      cloudSpacesEnabled: true,
      voiceAgentRelayEnabled: hasSarvamKey,
      contentStudioDubbingEnabled: hasSarvamKey,
      coworkScheduleEnabled: hasSarvamKey,
      integrations,
    };

    return NextResponse.json({ ...payload, requestId });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
