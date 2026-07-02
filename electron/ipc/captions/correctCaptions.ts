import fs from "node:fs/promises";
import { GoogleGenAI, Type } from "@google/genai";
import type { CaptionCuePayload, CaptionWordPayload } from "../types";
import { CAPTION_SETTINGS_FILE } from "../constants";

async function getGeminiApiKey(): Promise<string | null> {
	try {
		const content = await fs.readFile(CAPTION_SETTINGS_FILE, "utf-8");
		const parsed = JSON.parse(content) as Record<string, unknown>;
		if (typeof parsed.geminiApiKey === "string" && parsed.geminiApiKey.trim()) {
			return parsed.geminiApiKey.trim();
		}
	} catch {}
	return process.env.GEMINI_API_KEY?.trim() || null;
}

function buildCorrectionPrompt(inputJson: string): string {
	return `You are a transcription correction assistant. You will receive a JSON array of caption cues from a speech-to-text engine (Whisper). Each cue has an "id" and "text".

Your job is to fix ONLY genuine misrecognitions: homophones, misheard words, garbled output, or nonsensical words in context.

Rules:
- Fix spelling and word errors that are clearly misrecognitions.
- If a cue is already correct, return it unchanged (correctedText equals original text).
- Do NOT rephrase, summarize, add words, remove words, or change meaning.
- Do NOT change capitalization or punctuation style unless it fixes a clear error.
- Preserve the same language as the input.
- Return ALL cues in the response, even unchanged ones.

Input cues:
${inputJson}`;
}

function redistributeWords(
	correctedText: string,
	startMs: number,
	endMs: number,
): CaptionWordPayload[] {
	const tokens = correctedText.match(/\S+/g) ?? [];
	if (tokens.length === 0) return [];

	const normalizedStartMs = Math.max(0, Math.round(startMs));
	const normalizedEndMs = Math.max(normalizedStartMs + 1, Math.round(endMs));
	const durationMs = normalizedEndMs - normalizedStartMs;

	return tokens.map((token, index) => {
		const wordStartMs = Math.min(
			normalizedEndMs - 1,
			Math.max(
				normalizedStartMs,
				Math.round(normalizedStartMs + (durationMs * index) / tokens.length),
			),
		);
		const nextBoundaryMs =
			index === tokens.length - 1
				? normalizedEndMs
				: Math.round(normalizedStartMs + (durationMs * (index + 1)) / tokens.length);
		const wordEndMs = Math.min(normalizedEndMs, Math.max(wordStartMs + 1, nextBoundaryMs));

		return {
			text: token,
			startMs: wordStartMs,
			endMs: wordEndMs,
			...(index > 0 ? { leadingSpace: true } : {}),
		};
	});
}

function reconstructTextFromWords(words: CaptionWordPayload[]): string {
	return words
		.map((w, i) => `${i > 0 && w.leadingSpace ? " " : ""}${w.text}`)
		.join("")
		.trim();
}

function applyCorrections(
	cues: CaptionCuePayload[],
	corrections: Array<{ id: string; correctedText: string }>,
): CaptionCuePayload[] {
	const correctionMap = new Map(corrections.map((c) => [c.id, c.correctedText]));

	return cues.map((cue) => {
		const correctedText = correctionMap.get(cue.id);
		if (correctedText === undefined || correctedText === cue.text) {
			return cue;
		}

		if (!cue.words || cue.words.length === 0) {
			return { ...cue, text: correctedText };
		}

		const newWords = redistributeWords(correctedText, cue.startMs, cue.endMs);
		return {
			...cue,
			text: reconstructTextFromWords(newWords),
			words: newWords,
		};
	});
}

export async function correctCaptionCues(
	cues: CaptionCuePayload[],
): Promise<CaptionCuePayload[]> {
	const apiKey = await getGeminiApiKey();
	if (!apiKey) {
		return cues;
	}

	const inputCues = cues.map((cue) => ({ id: cue.id, text: cue.text }));

	try {
		const ai = new GoogleGenAI({ apiKey });
		const response = await ai.models.generateContent({
			model: "gemini-3-flash-preview",
			contents: buildCorrectionPrompt(JSON.stringify(inputCues)),
			config: {
				responseMimeType: "application/json",
				responseJsonSchema: {
					type: Type.ARRAY,
					items: {
						type: Type.OBJECT,
						properties: {
							id: { type: Type.STRING, description: "The cue ID" },
							correctedText: { type: Type.STRING, description: "The corrected text" },
						},
						propertyOrdering: ["id", "correctedText"],
					},
				},
			},
		});

		const corrections: Array<{ id: string; correctedText: string }> = JSON.parse(
				response.text ?? "[]",
			);
		if (!Array.isArray(corrections)) {
			return cues;
		}

		return applyCorrections(cues, corrections);
	} catch (error) {
		console.warn("[caption-correction] LLM correction failed, using original cues:", error);
		return cues;
	}
}

export { applyCorrections, redistributeWords };
