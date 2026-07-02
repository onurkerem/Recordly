import { describe, it, expect } from "vitest";
import { parseFasterWhisperCues, parseFasterWhisperWords } from "./fasterWhisperParser";

const SAMPLE_RESULT = JSON.stringify({
	segments: [
		{
			id: 0,
			start: 0.0,
			end: 2.5,
			text: "Hello world",
			words: [
				{ start: 0.0, end: 0.5, word: "Hello", probability: 0.98 },
				{ start: 0.6, end: 1.2, word: " world", probability: 0.95 },
			],
		},
		{
			id: 1,
			start: 2.5,
			end: 5.0,
			text: "This is a test",
			words: [
				{ start: 2.5, end: 2.8, word: "This", probability: 0.99 },
				{ start: 2.8, end: 3.0, word: " is", probability: 0.97 },
				{ start: 3.0, end: 3.2, word: " a", probability: 0.96 },
				{ start: 3.2, end: 3.6, word: " test", probability: 0.94 },
			],
		},
	],
	info: { language: "en", language_probability: 0.99, duration: 5.0 },
});

describe("parseFasterWhisperWords", () => {
	it("converts words with timestamp scaling (seconds to ms)", () => {
		const words = [
			{ start: 0.0, end: 0.5, word: "Hello", probability: 0.98 },
			{ start: 0.6, end: 1.2, word: " world", probability: 0.95 },
		];

		const result = parseFasterWhisperWords(words);

		expect(result).toHaveLength(2);
		expect(result[0]).toEqual({
			text: "Hello",
			startMs: 0,
			endMs: 500,
		});
		expect(result[1]).toEqual({
			text: "world",
			startMs: 600,
			endMs: 1200,
			leadingSpace: true,
		});
	});

	it("returns empty array for empty input", () => {
		expect(parseFasterWhisperWords([])).toEqual([]);
	});

	it("skips words with invalid timestamps", () => {
		const words = [
			{ start: 1.0, end: 0.5, word: "invalid", probability: 0.5 },
			{ start: 2.0, end: 3.0, word: "valid", probability: 0.9 },
		];

		const result = parseFasterWhisperWords(words);
		expect(result).toHaveLength(1);
		expect(result[0].text).toBe("valid");
	});

	it("skips empty words", () => {
		const words = [
			{ start: 0.0, end: 1.0, word: "  ", probability: 0.5 },
			{ start: 1.0, end: 2.0, word: "ok", probability: 0.9 },
		];

		const result = parseFasterWhisperWords(words);
		expect(result).toHaveLength(1);
		expect(result[0].text).toBe("ok");
	});
});

describe("parseFasterWhisperCues", () => {
	it("parses full output with word timestamps", () => {
		const cues = parseFasterWhisperCues(SAMPLE_RESULT);

		expect(cues).toHaveLength(2);

		expect(cues[0].id).toBe("caption-1");
		expect(cues[0].startMs).toBe(0);
		expect(cues[0].endMs).toBe(2500);
		expect(cues[0].text).toBe("Hello world");
		expect(cues[0].words).toHaveLength(2);
		expect(cues[0].words?.[0].text).toBe("Hello");
		expect(cues[0].words?.[1].leadingSpace).toBe(true);

		expect(cues[1].id).toBe("caption-2");
		expect(cues[1].startMs).toBe(2500);
		expect(cues[1].endMs).toBe(5000);
		expect(cues[1].words).toHaveLength(4);
	});

	it("handles segments without words", () => {
		const content = JSON.stringify({
			segments: [
				{ id: 0, start: 0.0, end: 2.0, text: "No word data here" },
			],
			info: { language: "en", language_probability: 0.99, duration: 2.0 },
		});

		const cues = parseFasterWhisperCues(content);
		expect(cues).toHaveLength(1);
		expect(cues[0].text).toBe("No word data here");
		expect(cues[0].words).toBeUndefined();
	});

	it("returns empty array for invalid JSON", () => {
		expect(parseFasterWhisperCues("not json")).toEqual([]);
	});

	it("returns empty array when segments is missing", () => {
		expect(parseFasterWhisperCues(JSON.stringify({ info: {} }))).toEqual([]);
	});

	it("skips segments with zero duration", () => {
		const content = JSON.stringify({
			segments: [
				{ id: 0, start: 1.0, end: 1.0, text: "Zero duration" },
				{ id: 1, start: 1.0, end: 2.0, text: "Valid segment" },
			],
			info: { language: "en", language_probability: 0.99, duration: 2.0 },
		});

		const cues = parseFasterWhisperCues(content);
		expect(cues).toHaveLength(1);
		expect(cues[0].text).toBe("Valid segment");
	});

	it("skips segments with empty text and no words", () => {
		const content = JSON.stringify({
			segments: [
				{ id: 0, start: 0.0, end: 1.0, text: "  " },
			],
			info: { language: "en", language_probability: 0.99, duration: 1.0 },
		});

		const cues = parseFasterWhisperCues(content);
		expect(cues).toHaveLength(0);
	});

	it("converts seconds to milliseconds correctly", () => {
		const content = JSON.stringify({
			segments: [
				{
					id: 0,
					start: 1.234,
					end: 5.678,
					text: "Timing test",
				},
			],
			info: { language: "en", language_probability: 0.99, duration: 5.678 },
		});

		const cues = parseFasterWhisperCues(content);
		expect(cues[0].startMs).toBe(1234);
		expect(cues[0].endMs).toBe(5678);
	});
});
