import type {
	CaptionCuePayload,
	CaptionWordPayload,
	FasterWhisperResult,
	FasterWhisperWord,
} from "../types";

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

export function parseFasterWhisperWords(words: FasterWhisperWord[]): CaptionWordPayload[] {
	if (!Array.isArray(words) || words.length === 0) {
		return [];
	}

	const result: CaptionWordPayload[] = [];

	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		const wordText = typeof w.word === "string" ? w.word.trim() : "";
		if (!wordText) {
			continue;
		}

		const startMs = isFiniteNumber(w.start) ? Math.round(w.start * 1000) : null;
		const endMs = isFiniteNumber(w.end) ? Math.round(w.end * 1000) : null;
		if (startMs == null || endMs == null || endMs <= startMs) {
			continue;
		}

		const hasLeadingSpace = i > 0 && typeof w.word === "string" && w.word.startsWith(" ");

		result.push({
			text: wordText,
			startMs,
			endMs,
			...(hasLeadingSpace ? { leadingSpace: true } : {}),
		});
	}

	return result;
}

export function parseFasterWhisperCues(content: string): CaptionCuePayload[] {
	let parsed: FasterWhisperResult;
	try {
		parsed = JSON.parse(content) as FasterWhisperResult;
	} catch (error) {
		console.warn("[auto-captions] Failed to parse faster-whisper JSON output:", error);
		return [];
	}

	if (!Array.isArray(parsed.segments)) {
		return [];
	}

	return parsed.segments
		.map((segment, index) => {
			const startMs = isFiniteNumber(segment.start) ? Math.round(segment.start * 1000) : null;
			const endMs = isFiniteNumber(segment.end) ? Math.round(segment.end * 1000) : null;
			const segmentText = typeof segment.text === "string" ? segment.text.trim() : "";

			if (startMs == null || endMs == null || endMs <= startMs) {
				return null;
			}

			const words = parseFasterWhisperWords(segment.words ?? []);

			const text = words.length > 0
				? words
						.map((word, wordIndex) =>
							`${wordIndex > 0 && word.leadingSpace ? " " : ""}${word.text}`,
						)
						.join("")
						.trim()
				: segmentText;

			if (!text) {
				return null;
			}

			return {
				id: `caption-${index + 1}`,
				startMs,
				endMs,
				text,
				...(words.length > 0 ? { words } : {}),
			};
		})
		.filter((cue): cue is CaptionCuePayload => cue != null);
}
