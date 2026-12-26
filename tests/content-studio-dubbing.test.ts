import assert from "node:assert/strict";
import { GET as dubbingGET, mapIndicToDubbingLang, POST as dubbingPOST } from "../src/app/api/v2/dubbing/route";

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error("       ", err instanceof Error ? err.message : err);
  }
}

function makeJsonReq(body: Record<string, unknown>): Request {
  return new Request("http://127.0.0.1:3000/api/v2/dubbing", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://127.0.0.1:3000",
    },
    body: JSON.stringify(body),
  });
}

const TINY_WAV_B64 = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00", "binary").toString("base64");

async function main() {
  console.log("Running Phase 5 Content Studio Dubbing Guardrails Suite...\n");

  await test("Odia code maps strictly from od-IN to or-IN while other Indic codes pass through", async () => {
    assert.equal(mapIndicToDubbingLang("od-IN"), "or-IN");
    assert.equal(mapIndicToDubbingLang("hi-IN"), "hi-IN");
    assert.equal(mapIndicToDubbingLang("ta-IN"), "ta-IN");
  });

  await test("Missing owned-media consent is rejected with 400 CONSENT_REQUIRED", async () => {
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "en-IN",
        targetLanguage: "hi-IN",
        clipDurationSec: 8,
        fileName: "explainer.wav",
        mimeType: "audio/wav",
        mediaBase64: TINY_WAV_B64,
        consentOwnedMedia: false,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 400);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, "CONSENT_REQUIRED");
  });

  await test("Identical source and target language is rejected with 400 SAME_LANGUAGE", async () => {
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "hi-IN",
        targetLanguage: "hi-IN",
        clipDurationSec: 8,
        fileName: "explainer.wav",
        mimeType: "audio/wav",
        mediaBase64: TINY_WAV_B64,
        consentOwnedMedia: true,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 400);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, "SAME_LANGUAGE");
  });

  await test("Clip duration above 15s is rejected with 400 CLIP_DURATION_EXCEEDED", async () => {
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "en-IN",
        targetLanguage: "hi-IN",
        clipDurationSec: 18,
        fileName: "explainer.wav",
        mimeType: "audio/wav",
        mediaBase64: TINY_WAV_B64,
        consentOwnedMedia: true,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 400);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, "CLIP_DURATION_EXCEEDED");
  });

  await test("Oversized media (> 4 MB) is rejected with 413 MEDIA_TOO_LARGE", async () => {
    const bigPayload = "A".repeat(Math.ceil((4 * 1024 * 1024 * 4) / 3) + 512);
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "en-IN",
        targetLanguage: "hi-IN",
        clipDurationSec: 8,
        fileName: "explainer.wav",
        mimeType: "audio/wav",
        mediaBase64: bigPayload,
        consentOwnedMedia: true,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 413);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, "MEDIA_TOO_LARGE");
  });

  await test("Unsupported MIME type is rejected with 400 UNSUPPORTED_MEDIA_TYPE", async () => {
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "en-IN",
        targetLanguage: "hi-IN",
        clipDurationSec: 8,
        fileName: "script.pdf",
        mimeType: "application/pdf",
        mediaBase64: TINY_WAV_B64,
        consentOwnedMedia: true,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 400);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, "UNSUPPORTED_MEDIA_TYPE");
  });

  await test("Paid opt-out saves SRT captions without calling live dubbing and reports or-IN for Odia", async () => {
    const res = await dubbingPOST(
      makeJsonReq({
        taskId: "task_studio_1",
        sourceLanguage: "en-IN",
        targetLanguage: "od-IN",
        clipDurationSec: 10,
        scriptText: "Welcome to Niptaara studio explainer.",
        fileName: "explainer.wav",
        mimeType: "audio/wav",
        mediaBase64: TINY_WAV_B64,
        consentOwnedMedia: true,
        optInPaidDub: false,
      })
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      liveSubmitted: boolean;
      providerLangPair: { src_lang: string; target_lang: string };
      job: { captionsSrt: string; status: string };
    };
    assert.equal(json.liveSubmitted, false);
    assert.equal(json.providerLangPair.src_lang, "en-IN");
    assert.equal(json.providerLangPair.target_lang, "or-IN");
    assert.ok(json.job.captionsSrt.includes("Welcome to Niptaara studio explainer."));
  });

  await test("GET poll for unknown local draft job returns 404 NOT_FOUND", async () => {
    const res = await dubbingGET(
      new Request("http://127.0.0.1:3000/api/v2/dubbing?jobId=dub_local_nonexistent")
    );
    assert.equal(res.status, 404);
  });

  console.log(`\nPhase 5 Content Studio dubbing suite complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
