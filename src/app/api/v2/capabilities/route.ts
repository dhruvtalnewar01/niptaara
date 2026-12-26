import { NextResponse } from "next/server";
import { INDIC_LANGUAGES } from "@/types/case";
import type { CapabilitiesPayload, HostedVoiceAgentPublicConfig } from "@/types/task";
import { getSarvamIntegrationLedger } from "@/lib/sarvam/ledger";
import { buildApiErrorResponse, getSessionUser, makeRequestId } from "@/lib/server/auth";
import { getStorageModeInfo } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await getSessionUser(req);
    const hasSarvamKey = Boolean(process.env.SARVAM_API_KEY?.trim());

    const voiceOrgId = process.env.SARVAM_VOICE_ORG_ID?.trim() || "";
    const voiceWorkspaceId = process.env.SARVAM_VOICE_WORKSPACE_ID?.trim() || "";
    const voiceAppId = process.env.SARVAM_VOICE_APP_ID?.trim() || "";
    const voiceVersionNum = Number(process.env.SARVAM_VOICE_VERSION?.trim() || "1");
    const hasVoiceApiKey = Boolean(process.env.SARVAM_VOICE_API_KEY?.trim());

    const hostedVoiceReady =
      process.env.NIPTAARA_VOICE_AGENTS_ENABLED === "true" &&
      hasVoiceApiKey &&
      Boolean(voiceOrgId) &&
      Boolean(voiceWorkspaceId) &&
      Boolean(voiceAppId) &&
      Number.isInteger(voiceVersionNum) &&
      voiceVersionNum > 0;

    const hostedVoiceAgentConfig: HostedVoiceAgentPublicConfig | null = hostedVoiceReady
      ? {
          enabled: true,
          brokerBaseUrl: "/api/v2/voice-agent/broker/",
          orgId: voiceOrgId,
          workspaceId: voiceWorkspaceId,
          appId: voiceAppId,
          version: voiceVersionNum,
        }
      : null;

    const managedFollowUpReady =
      process.env.NIPTAARA_MANAGED_DRAFTS_ENABLED === "true" &&
      hasSarvamKey &&
      Boolean(process.env.SARVAM_MANAGED_AGENT_ID?.trim());

    const schedulesEnabled = process.env.NIPTAARA_SCHEDULES_ENABLED === "true";

    const integrations = getSarvamIntegrationLedger({
      hasSarvamApiKey: hasSarvamKey,
      paidLiveEnabled: hasSarvamKey,
      SARVAM_API_KEY: process.env.SARVAM_API_KEY,
      hostedVoiceAgentEnabled: hostedVoiceReady,
      managedFollowUpEnabled: managedFollowUpReady,
      schedulesEnabled,
    });

    const payload: CapabilitiesPayload = {
      authenticated: Boolean(user),
      user,
      supportedModes: ["do_for_me", "do_with_me", "help_start"],
      supportedLanguages: INDIC_LANGUAGES.map((lang) => lang.code),
      maxUploadBytes: 4 * 1024 * 1024,
      paidLiveEnabled: hasSarvamKey,
      cloudSpacesEnabled: true,
      voiceAgentRelayEnabled: hostedVoiceReady || hasSarvamKey,
      hostedVoiceAgentConfig,
      contentStudioDubbingEnabled: hasSarvamKey,
      coworkScheduleEnabled: managedFollowUpReady || hasSarvamKey,
      managedFollowUpEnabled: managedFollowUpReady,
      schedulesEnabled,
      integrations,
    };

    const storage = getStorageModeInfo();
    return NextResponse.json(
      { ...payload, storageMode: storage.mode, durableStorage: storage.durable, requestId },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
