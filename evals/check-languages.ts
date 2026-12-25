import fs from "node:fs";
import path from "node:path";
import type { SarvamAI } from "sarvamai";
import {
  SarvamGatewayError,
  createSarvamClient,
  getSarvamApiKey,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import {
  INDIC_LANGUAGES,
  type IndicLangCode,
  type LanguageHealthResult,
  type LanguageOption,
} from "@/types/case";

const SAMPLE_BRIEFING_EN =
  "Your telecom dispute for Rs 4,299 is verified and ready for Nodal Officer escalation within 3 days.";

const FALLBACK_TTS_SPEAKER = "shubh_enhi_ads" as const;
const CONCURRENCY_LIMIT = 2;

function loadEnvFallback(): void {
  if (process.env.SARVAM_API_KEY?.trim()) {
    return;
  }

  const candidateFiles = [".env.local", ".env"];
  for (const fileName of candidateFiles) {
    const filePath = path.resolve(process.cwd(), fileName);
    if (!fs.existsSync(filePath)) continue;

    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const eqIndex = trimmed.indexOf("=");
      if (eqIndex <= 0) continue;

      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (!(key in process.env) || !process.env[key]?.trim()) {
        process.env[key] = value;
      }
    }

    if (process.env.SARVAM_API_KEY?.trim()) {
      return;
    }
  }
}

function isInvalidSpeakerError(err: unknown): boolean {
  if (!(err instanceof SarvamGatewayError)) return false;
  if (err.status !== 400) return false;
  return /speaker|voice/i.test(err.message);
}

function isValidMp3Buffer(buf: Buffer): boolean {
  if (buf.byteLength <= 1000) return false;
  const isId3 =
    buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
  const isMpegSync =
    buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isMpegSync;
}

async function checkSingleLanguage(
  lang: LanguageOption,
  client: ReturnType<typeof createSarvamClient>
): Promise<LanguageHealthResult> {
  const startedAt = Date.now();
  let translateOk = false;
  let nativeScriptValid = false;
  let ttsOk = false;
  let audioBytes = 0;
  let mp3HeaderValid = false;
  let translatedSample = "";

  try {
    const targetCode = lang.code as SarvamAI.TranslateTargetLanguage;
    let translationRes: SarvamAI.TranslationResponse;

    try {
      translationRes = await withSarvamRetry(() =>
        client.text.translate({
          input: SAMPLE_BRIEFING_EN,
          source_language_code: "en-IN",
          target_language_code: targetCode,
          model: "mayura:v1",
          mode: "formal",
          output_script: "fully-native",
        })
      );
    } catch (mayuraErr) {
      if (mayuraErr instanceof SarvamGatewayError && mayuraErr.status === 402) {
        throw mayuraErr;
      }
      translationRes = await withSarvamRetry(() =>
        client.text.translate({
          input: SAMPLE_BRIEFING_EN,
          source_language_code: "en-IN",
          target_language_code: targetCode,
          model: "sarvam-translate:v1",
          mode: "formal",
        })
      );
    }

    translatedSample = (translationRes.translated_text ?? "").trim();
    translateOk = translatedSample.length > 0;
    nativeScriptValid = translateOk && lang.scriptRegex.test(translatedSample);

    if (!translateOk) {
      return {
        code: lang.code,
        englishName: lang.englishName,
        nativeName: lang.nativeName,
        translateOk: false,
        nativeScriptValid: false,
        ttsOk: false,
        audioBytes: 0,
        mp3HeaderValid: false,
        translatedSample: "",
        latencyMs: Date.now() - startedAt,
        error: "Translation returned empty text.",
      };
    }

    const synthesize = (speakerId: string) =>
      withSarvamRetry(() =>
        client.textToSpeech.convert({
          text: translatedSample.slice(0, 2490),
          language_code: lang.code as SarvamAI.TextToSpeechLanguage,
          model: "bulbul:v4-flash",
          speaker: speakerId as SarvamAI.TextToSpeechSpeaker,
          output_audio_codec: "mp3",
          speech_sample_rate: 22050,
          enable_preprocessing: true,
        })
      );

    let ttsRes: SarvamAI.TextToSpeechResponse;
    try {
      ttsRes = await synthesize(lang.defaultSpeaker);
    } catch (ttsErr) {
      if (
        isInvalidSpeakerError(ttsErr) &&
        lang.defaultSpeaker !== FALLBACK_TTS_SPEAKER
      ) {
        ttsRes = await synthesize(FALLBACK_TTS_SPEAKER);
      } else {
        throw ttsErr;
      }
    }

    const audioBase64 = ttsRes.audios?.[0] ?? "";
    if (!audioBase64) {
      return {
        code: lang.code,
        englishName: lang.englishName,
        nativeName: lang.nativeName,
        translateOk,
        nativeScriptValid,
        ttsOk: false,
        audioBytes: 0,
        mp3HeaderValid: false,
        translatedSample,
        latencyMs: Date.now() - startedAt,
        error: "Bulbul TTS returned empty audio payload.",
      };
    }

    const decoded = Buffer.from(audioBase64, "base64");
    audioBytes = decoded.byteLength;
    mp3HeaderValid = isValidMp3Buffer(decoded);
    ttsOk = audioBytes > 1000;

    return {
      code: lang.code,
      englishName: lang.englishName,
      nativeName: lang.nativeName,
      translateOk,
      nativeScriptValid,
      ttsOk,
      audioBytes,
      mp3HeaderValid,
      translatedSample,
      latencyMs: Date.now() - startedAt,
      ...(!nativeScriptValid
        ? { error: "Translated output did not match expected native script range." }
        : !mp3HeaderValid
          ? { error: `Invalid or too small MP3 buffer (${audioBytes} bytes).` }
          : {}),
    };
  } catch (err) {
    if (err instanceof SarvamGatewayError && err.status === 402) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    return {
      code: lang.code,
      englishName: lang.englishName,
      nativeName: lang.nativeName,
      translateOk,
      nativeScriptValid,
      ttsOk,
      audioBytes,
      mp3HeaderValid,
      translatedSample,
      latencyMs: Date.now() - startedAt,
      error: message,
    };
  }
}

export async function runSingleLanguageSmokeCheck(
  languageCode: IndicLangCode
): Promise<LanguageHealthResult> {
  loadEnvFallback();
  getSarvamApiKey();

  const client = createSarvamClient();
  const targetLang =
    INDIC_LANGUAGES.find((l) => l.code === languageCode && l.code !== "en-IN") ??
    INDIC_LANGUAGES[0];
  return checkSingleLanguage(targetLang, client);
}

export async function runLanguageSmokeChecks(): Promise<LanguageHealthResult[]> {
  loadEnvFallback();
  getSarvamApiKey();

  const client = createSarvamClient();
  const targetLanguages = INDIC_LANGUAGES.filter((l) => l.code !== "en-IN");
  const results = new Array<LanguageHealthResult>(targetLanguages.length);

  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (nextIndex < targetLanguages.length) {
      const idx = nextIndex;
      nextIndex += 1;
      const lang = targetLanguages[idx];
      if (!lang) return;
      results[idx] = await checkSingleLanguage(lang, client);
    }
  }

  const workerCount = Math.min(CONCURRENCY_LIMIT, targetLanguages.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return results;
}

function isCliEntrypoint(): boolean {
  if (typeof process === "undefined" || !Array.isArray(process.argv) || !process.argv[1]) {
    return false;
  }
  const normalized = process.argv[1].replace(/\\/g, "/");
  return (
    normalized.endsWith("/evals/check-languages.ts") ||
    normalized === "evals/check-languages.ts"
  );
}

async function runCli(): Promise<void> {
  console.log("\nRunning Live 10-Language Smoke Verification (Mayura + Bulbul v4 Flash)...");
  const results = await runLanguageSmokeChecks();

  console.table(
    results.map((r) => ({
      Code: r.code,
      Language: r.englishName,
      Translate: r.translateOk ? "PASS" : "FAIL",
      NativeScript: r.nativeScriptValid ? "PASS" : "FAIL",
      TTS: r.ttsOk ? "PASS" : "FAIL",
      MP3Header: r.mp3HeaderValid ? "PASS" : "FAIL",
      AudioBytes: r.audioBytes,
      LatencyMs: r.latencyMs,
      Status:
        r.translateOk && r.nativeScriptValid && r.ttsOk && r.mp3HeaderValid
          ? "PASS"
          : `FAIL (${r.error ?? "check failed"})`,
    }))
  );

  const passing = results.filter(
    (r) => r.translateOk && r.nativeScriptValid && r.ttsOk && r.mp3HeaderValid
  ).length;
  console.log(`\nLanguages Passing: ${passing}/${results.length}`);

  if (passing !== results.length) {
    process.exit(1);
  }
}

if (isCliEntrypoint()) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Language smoke verification failed: ${message}`);
    process.exit(1);
  });
}
