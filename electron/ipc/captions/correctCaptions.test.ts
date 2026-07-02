import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { CaptionCuePayload } from "../types";

vi.mock("electron", () => ({
	app: {
		getPath: vi.fn(() => "/tmp/test-user-data"),
		isPackaged: false,
		getAppPath: vi.fn(() => "/tmp/test-app"),
	},
}));

vi.mock("../constants", () => ({
	CAPTION_SETTINGS_FILE: "/tmp/test-caption-settings.json",
}));

describe("redistributeWords", () => {
	it("distributes tokens evenly across the cue duration", async () => {
		const { redistributeWords } = await import("./correctCaptions");
		const words = redistributeWords("hello world", 0, 1000);
		expect(words).toHaveLength(2);
		expect(words[0]).toEqual({
			text: "hello",
			startMs: 0,
			endMs: 500,
		});
		expect(words[1]).toEqual({
			text: "world",
			startMs: 500,
			endMs: 1000,
			leadingSpace: true,
		});
	});

	it("gives last token the exact endMs", async () => {
		const { redistributeWords } = await import("./correctCaptions");
		const words = redistributeWords("a b c", 100, 700);
		expect(words).toHaveLength(3);
		expect(words[2].endMs).toBe(700);
	});

	it("first word has no leadingSpace, rest do", async () => {
		const { redistributeWords } = await import("./correctCaptions");
		const words = redistributeWords("one two three", 0, 3000);
		expect(words[0].leadingSpace).toBeUndefined();
		expect(words[1].leadingSpace).toBe(true);
		expect(words[2].leadingSpace).toBe(true);
	});

	it("returns empty array for empty text", async () => {
		const { redistributeWords } = await import("./correctCaptions");
		expect(redistributeWords("", 0, 1000)).toEqual([]);
	});

	it("handles single word", async () => {
		const { redistributeWords } = await import("./correctCaptions");
		const words = redistributeWords("hello", 200, 800);
		expect(words).toHaveLength(1);
		expect(words[0]).toEqual({
			text: "hello",
			startMs: 200,
			endMs: 800,
		});
	});
});

describe("applyCorrections", () => {
	it("returns cues unchanged when no corrections match", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Hello world" },
		];
		const result = applyCorrections(cues, []);
		expect(result).toEqual(cues);
	});

	it("returns same object when text is identical", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cue: CaptionCuePayload = {
			id: "caption-1",
			startMs: 0,
			endMs: 1000,
			text: "Hello world",
		};
		const result = applyCorrections([cue], [
			{ id: "caption-1", correctedText: "Hello world" },
		]);
		expect(result[0]).toBe(cue);
	});

	it("updates text-only cue without adding words", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Helo world" },
		];
		const result = applyCorrections(cues, [
			{ id: "caption-1", correctedText: "Hello world" },
		]);
		expect(result[0].text).toBe("Hello world");
		expect(result[0].words).toBeUndefined();
	});

	it("redistributes words when cue has word-level timings", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{
				id: "caption-1",
				startMs: 0,
				endMs: 1000,
				text: "Helo wrld",
				words: [
					{ text: "Helo", startMs: 0, endMs: 500 },
					{ text: "wrld", startMs: 500, endMs: 1000, leadingSpace: true },
				],
			},
		];
		const result = applyCorrections(cues, [
			{ id: "caption-1", correctedText: "Hello world" },
		]);
		expect(result[0].text).toBe("Hello world");
		expect(result[0].words).toHaveLength(2);
		expect(result[0].words?.[0].text).toBe("Hello");
		expect(result[0].words?.[1].text).toBe("world");
	});

	it("handles fewer words after correction", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{
				id: "caption-1",
				startMs: 0,
				endMs: 900,
				text: "a b c",
				words: [
					{ text: "a", startMs: 0, endMs: 300 },
					{ text: "b", startMs: 300, endMs: 600, leadingSpace: true },
					{ text: "c", startMs: 600, endMs: 900, leadingSpace: true },
				],
			},
		];
		const result = applyCorrections(cues, [
			{ id: "caption-1", correctedText: "hello" },
		]);
		expect(result[0].words).toHaveLength(1);
		expect(result[0].words?.[0].text).toBe("hello");
		expect(result[0].words?.[0].startMs).toBe(0);
		expect(result[0].words?.[0].endMs).toBe(900);
	});

	it("handles more words after correction", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{
				id: "caption-1",
				startMs: 0,
				endMs: 1000,
				text: "hi",
				words: [{ text: "hi", startMs: 0, endMs: 1000 }],
			},
		];
		const result = applyCorrections(cues, [
			{ id: "caption-1", correctedText: "hello there friend" },
		]);
		expect(result[0].words).toHaveLength(3);
		expect(result[0].words?.map((w) => w.text)).toEqual(["hello", "there", "friend"]);
	});

	it("only corrects matching cues and leaves others unchanged", async () => {
		const { applyCorrections } = await import("./correctCaptions");
		const cue1: CaptionCuePayload = {
			id: "caption-1",
			startMs: 0,
			endMs: 1000,
			text: "Helo",
		};
		const cue2: CaptionCuePayload = {
			id: "caption-2",
			startMs: 1000,
			endMs: 2000,
			text: "world",
		};
		const result = applyCorrections([cue1, cue2], [
			{ id: "caption-1", correctedText: "Hello" },
		]);
		expect(result[0].text).toBe("Hello");
		expect(result[1]).toBe(cue2);
	});
});

describe("correctCaptionCues", () => {
	const originalEnv = process.env.GEMINI_API_KEY;

	beforeEach(() => {
		vi.resetModules();
	});

	afterEach(() => {
		if (originalEnv !== undefined) {
			process.env.GEMINI_API_KEY = originalEnv;
		} else {
			delete process.env.GEMINI_API_KEY;
		}
		vi.restoreAllMocks();
	});

	it("returns original cues when no API key is set", async () => {
		delete process.env.GEMINI_API_KEY;
		const { correctCaptionCues } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Hello" },
		];
		const result = await correctCaptionCues(cues);
		expect(result).toBe(cues);
	});

	it("calls LLM and applies corrections when API key is set", async () => {
		process.env.GEMINI_API_KEY = "test-key";

		const mockGenerateContent = vi.fn().mockResolvedValue({
			text: JSON.stringify([
				{ id: "caption-1", correctedText: "Hello world" },
			]),
		});

		vi.doMock("@google/genai", () => ({
			GoogleGenAI: vi.fn().mockImplementation(function () {
				this.models = { generateContent: mockGenerateContent };
			}),
			Type: {
				STRING: "STRING",
				ARRAY: "ARRAY",
				OBJECT: "OBJECT",
			},
		}));

		const { correctCaptionCues } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Helo wrld" },
		];
		const result = await correctCaptionCues(cues);
		expect(result[0].text).toBe("Hello world");
		expect(mockGenerateContent).toHaveBeenCalledOnce();
	});

	it("returns original cues when LLM throws", async () => {
		process.env.GEMINI_API_KEY = "test-key";

		const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

		vi.doMock("@google/genai", () => ({
			GoogleGenAI: vi.fn().mockImplementation(function () {
				this.models = {
					generateContent: vi.fn().mockRejectedValue(new Error("API error")),
				};
			}),
			Type: { STRING: "STRING", ARRAY: "ARRAY", OBJECT: "OBJECT" },
		}));

		const { correctCaptionCues } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Hello" },
		];
		const result = await correctCaptionCues(cues);
		expect(result).toBe(cues);
		expect(consoleWarnSpy).toHaveBeenCalledWith(
			"[caption-correction] LLM correction failed, using original cues:",
			expect.any(Error),
		);
	});

	it("returns original cues when LLM returns non-array", async () => {
		process.env.GEMINI_API_KEY = "test-key";

		vi.doMock("@google/genai", () => ({
			GoogleGenAI: vi.fn().mockImplementation(function () {
				this.models = {
					generateContent: vi.fn().mockResolvedValue({
						text: JSON.stringify({ not: "an array" }),
					}),
				};
			}),
			Type: { STRING: "STRING", ARRAY: "ARRAY", OBJECT: "OBJECT" },
		}));

		const { correctCaptionCues } = await import("./correctCaptions");
		const cues: CaptionCuePayload[] = [
			{ id: "caption-1", startMs: 0, endMs: 1000, text: "Hello" },
		];
		const result = await correctCaptionCues(cues);
		expect(result).toBe(cues);
	});
});
