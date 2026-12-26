import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  createSarvamClient,
  createSarvamOpenAIClient,
  mapErrorToNextResponse,
  SarvamGatewayError,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import {
  getDefaultSpeakerForLang,
  indicLangEnum,
  truncateAtSentenceBoundary,
} from "@/lib/sarvam/schemas";
import type { IndicLangCode } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_TTS_CHARS = 900;

const historyItemSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2000),
});

const personaSchema = z
  .enum(["assistant", "interview_coach", "customer_call", "study_coach"])
  .default("assistant");

function normalizeSttLang(lang: string): SarvamAI.SpeechToTextLanguage {
  if (lang === "or-IN") return "od-IN";
  if (lang === "unknown") return "unknown";
  return lang as SarvamAI.SpeechToTextLanguage;
}

function normalizeTtsLang(lang: IndicLangCode): SarvamAI.TextToSpeechLanguage {
  return lang as SarvamAI.TextToSpeechLanguage;
}

function buildSystemPrompt(
  persona: z.infer<typeof personaSchema>,
  languageCode: IndicLangCode
): string {
  const langInstruction =
    languageCode === "en-IN"
      ? "Reply in natural, warm, conversational Indian English (1 to 3 crisp spoken sentences, no markdown bullets or asterisks)."
      : `Reply naturally in the user's chosen language (${languageCode}) using its native script in 1 to 3 crisp spoken sentences (no markdown bullets or asterisks). Keep numbers, currency (₹), and proper names exact.`;

  const naturalVoiceRules =
    "You are on a live voice call. Respond directly to what the user just said. If they greet you or ask how you are, respond warmly and naturally like a real human assistant before asking what they would like to work on. Never repeat generic canned lines. Never pretend an email, payment, or booking was sent automatically.";

  switch (persona) {
    case "interview_coach":
      return `You are Niptaara's live interview coach on a voice call. Respond naturally to the user's answer, give one sharp, encouraging improvement quoting their actual words (never judge accent or personality), and ask the next realistic interview question. ${naturalVoiceRules} ${langInstruction}`;
    case "customer_call":
      return `You are Niptaara's live call rehearsal partner on a voice call. Stay in character as a realistic, thoughtful client or customer responding directly to what the user said, and add one brief practical tip at the end when helpful. ${naturalVoiceRules} ${langInstruction}`;
    case "study_coach":
      return `You are Niptaara's calm live study partner on a voice call. Help the user beat blank-page paralysis by responding directly to their topic and suggesting one easy 5-minute first step. ${naturalVoiceRules} ${langInstruction}`;
    default:
      return `You are Niptaara, a sharp, warm, intelligent Indian voice assistant on a live voice call. Talk naturally back and forth about anything the user brings up (greetings, daily tasks, client quotes, broadband or bank bills, presentations, difficult calls, or general questions) and help them turn avoided work into clear action. ${naturalVoiceRules} ${langInstruction}`;
  }
}

/**
 * Live Conversational Voice AI Turn (`POST /api/v2/voice-agent/turn`)
 * Chains Saaras v4 STT -> sarvam-105b-conversations (low-latency voice model,
 * reasoning off so content is never null) -> Bulbul v4 Flash MP3 TTS on the server.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "voice-agent"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Voice AI rate limit reached. Wait a few seconds and continue.",
        true,
        rl.retryAfterSeconds
      );
    }

    const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
    let userTranscript = "";
    let detectedLanguage: string = "en-IN";
    let languageCode: IndicLangCode = "en-IN";
    let persona: z.infer<typeof personaSchema> = "assistant";
    let speakReply = true;
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];
    let sttLatencyMs = 0;

    const client = createSarvamClient();

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const rawLang = String(form.get("languageCode") ?? "en-IN").trim();
      const parsedLang = indicLangEnum.safeParse(rawLang);
      if (parsedLang.success) {
        languageCode = parsedLang.data;
      }

      const rawPersona = String(form.get("persona") ?? "assistant").trim();
      const parsedPersona = personaSchema.safeParse(rawPersona);
      if (parsedPersona.success) {
        persona = parsedPersona.data;
      }

      speakReply = form.get("speakReply") !== "false";

      const rawHistory = form.get("history");
      if (typeof rawHistory === "string" && rawHistory.trim()) {
        try {
          const parsedHist = z
            .array(historyItemSchema)
            .max(16)
            .safeParse(JSON.parse(rawHistory));
          if (parsedHist.success) history = parsedHist.data;
        } catch {
          // Ignore malformed history
        }
      }

      const rawAudio = form.get("audio");
      const rawText = String(form.get("message") ?? "").trim();

      if (rawAudio && typeof rawAudio === "object" && "arrayBuffer" in rawAudio) {
        const audioBlob = rawAudio as Blob & { name?: string };
        if (audioBlob.size <= 0 || audioBlob.size > MAX_AUDIO_BYTES) {
          throw new SarvamGatewayError(
            400,
            "BAD_REQUEST",
            "Voice turn audio must be non-empty and under 4.0 MB.",
            false
          );
        }

        const sttStart = Date.now();
        const buffer = Buffer.from(await audioBlob.arrayBuffer());
        const filename =
          typeof audioBlob.name === "string" && audioBlob.name.trim()
            ? audioBlob.name.trim()
            : "voice-turn.wav";
        const audioMime =
          audioBlob.type.split(";")[0]?.trim().toLowerCase() || "audio/wav";

        const sttRes = await withSarvamRetry(() =>
          client.speechToText.transcribe({
            file: {
              data: buffer,
              filename,
              contentType: audioMime,
              contentLength: buffer.length,
            },
            model: "saaras:v4",
            mode: "codemix",
            language_code: normalizeSttLang(languageCode === "en-IN" ? "unknown" : languageCode),
          })
        );
        sttLatencyMs = Date.now() - sttStart;
        userTranscript = (sttRes.transcript ?? "").trim();
        detectedLanguage = sttRes.language_code ?? languageCode;
      } else if (rawText) {
        userTranscript = rawText;
        detectedLanguage = languageCode;
      }
    } else {
      const rawBody = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!rawBody) {
        throw new SarvamGatewayError(400, "BAD_REQUEST", "Expected JSON or multipart form.", false);
      }
      userTranscript = String(rawBody.message ?? "").trim();
      const parsedLang = indicLangEnum.safeParse(rawBody.languageCode ?? "en-IN");
      if (parsedLang.success) languageCode = parsedLang.data;
      const parsedPersona = personaSchema.safeParse(rawBody.persona ?? "assistant");
      if (parsedPersona.success) persona = parsedPersona.data;
      speakReply = rawBody.speakReply !== false;
      const parsedHist = z.array(historyItemSchema).max(16).safeParse(rawBody.history ?? []);
      if (parsedHist.success) history = parsedHist.data;
      detectedLanguage = languageCode;
    }

    if (!userTranscript) {
      return NextResponse.json({
        noSpeech: true,
        userTranscript: "",
        replyText: "",
        audioBase64: null,
        timings: {
          sttLatencyMs,
          llmLatencyMs: 0,
          ttsLatencyMs: 0,
          totalLatencyMs: Date.now() - startedAt,
        },
      });
    }

    // 2. Real-time conversational LLM using `sarvam-105b-conversations` (reasoning OFF -> instant non-null content!)
    const llmStart = Date.now();
    const systemPrompt = buildSystemPrompt(persona, languageCode);
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      ...history.slice(-10),
      { role: "user", content: userTranscript },
    ];

    const openaiClient = createSarvamOpenAIClient();
    let replyText = "";
    let llmModelUsed = "sarvam-105b-conversations";

    try {
      const convRes = await withSarvamRetry(() =>
        openaiClient.chat.completions.create({
          model: "sarvam-105b-conversations",
          messages,
          temperature: 0.45,
          max_tokens: 450,
        })
      );
      replyText = (convRes.choices?.[0]?.message?.content ?? "").trim();
    } catch {
      // Fallback to sarvam-105b with reasoning disabled if conversations endpoint has a transient blip
      llmModelUsed = "sarvam-105b";
      const fallbackRes = await withSarvamRetry(() =>
        openaiClient.chat.completions.create({
          model: "sarvam-105b",
          messages,
          temperature: 0.45,
          max_tokens: 600,
          ...({ reasoning_effort: null } as Record<string, unknown>),
        })
      );
      const msg = fallbackRes.choices?.[0]?.message as
        | { content?: string | null; reasoning_content?: string | null }
        | undefined;
      replyText = (msg?.content ?? "").trim();
    }

    const llmLatencyMs = Date.now() - llmStart;

    if (!replyText) {
      throw new SarvamGatewayError(
        502,
        "EMPTY_LLM_RESPONSE",
        "Sarvam conversational model returned an empty response. Please try speaking again.",
        true
      );
    }

    // Clean any accidental markdown formatting so Bulbul speaks smoothly
    const spokenClean = truncateAtSentenceBoundary(
      replyText.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim(),
      MAX_TTS_CHARS
    );

    // 3. Bulbul v4 Flash Natural Spoken Reply
    let audioBase64: string | null = null;
    let ttsLatencyMs = 0;
    let speakerUsed: string | null = null;

    if (speakReply && spokenClean.length > 0) {
      try {
        const ttsStart = Date.now();
        speakerUsed = getDefaultSpeakerForLang(languageCode);
        const ttsRes = await withSarvamRetry(() =>
          client.textToSpeech.convert({
            text: spokenClean,
            language_code: normalizeTtsLang(languageCode),
            model: "bulbul:v4-flash",
            speaker: speakerUsed as SarvamAI.TextToSpeechSpeaker,
            speech_sample_rate: 22050,
            output_audio_codec: "mp3",
            enable_preprocessing: true,
          })
        );
        ttsLatencyMs = Date.now() - ttsStart;
        audioBase64 = ttsRes.audios?.[0] ?? null;
      } catch {
        audioBase64 = null;
      }
    }

    return NextResponse.json({
      noSpeech: false,
      userTranscript,
      detectedLanguage,
      replyText,
      spokenText: spokenClean,
      audioBase64,
      audioMimeType: audioBase64 ? "audio/mpeg" : null,
      speakerUsed,
      languageCode,
      persona,
      timings: {
        sttLatencyMs,
        llmLatencyMs,
        ttsLatencyMs,
        totalLatencyMs: Date.now() - startedAt,
      },
      models: {
        stt: sttLatencyMs > 0 ? "saaras:v4" : null,
        llm: llmModelUsed,
        tts: audioBase64 ? "bulbul:v4-flash" : null,
      },
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
