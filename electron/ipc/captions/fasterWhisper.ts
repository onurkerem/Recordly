import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { app } from "electron";
import { getBundledTranscribeExecutableCandidates } from "../paths/binaries";

async function isExecutableFile(filePath: string) {
	try {
		await fs.access(filePath, fsConstants.R_OK | fsConstants.X_OK);
		return true;
	} catch {
		return false;
	}
}

async function isReadableFile(filePath: string) {
	try {
		await fs.access(filePath, fsConstants.R_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * Resolve the path to the Python transcribe script inside the app bundle.
 */
function getTranscribeScriptPath() {
	const base = app.getAppPath();
	const resolved = path.join(base, "electron", "native", "transcribe", "transcribe.py");
	if (app.isPackaged) {
		return resolved.replace(/\.asar([/\\])/, ".asar.unpacked$1");
	}
	return resolved;
}

/**
 * Find a usable Python binary (python3 or python).
 */
async function findPython(): Promise<string | null> {
	const { execFileSync } = await import("node:child_process");
	for (const candidate of ["python3", "python"]) {
		try {
			const output = execFileSync(candidate, ["--version"], {
				encoding: "utf-8",
				stdio: "pipe",
				timeout: 5000,
			});
			const match = output.match(/Python (\d+)\.(\d+)/);
			if (match && Number.parseInt(match[1]) >= 3 && Number.parseInt(match[2]) >= 9) {
				return candidate;
			}
		} catch {
			// not found or too old
		}
	}
	return null;
}

export type TranscribeInvocation = {
	/** The executable to run (bundled binary or python3). */
	executable: string;
	/** Arguments to prepend before the transcribe-specific args. */
	prefixArgs: string[];
};

/**
 * Resolve how to invoke the transcribe sidecar.
 *
 * Tries in order:
 * 1. Bundled PyInstaller binary
 * 2. TRANSCRIBE_BIN_PATH env var
 * 3. Python script via `python3 transcribe.py` (dev mode fallback)
 */
export async function resolveTranscribeInvocation(): Promise<TranscribeInvocation> {
	// 1. Bundled binary
	const bundled = getBundledTranscribeExecutableCandidates();
	for (const candidate of bundled) {
		if (await isExecutableFile(candidate)) {
			return { executable: candidate, prefixArgs: [] };
		}
	}

	// 2. Env var
	const envPath = process.env["TRANSCRIBE_BIN_PATH"]?.trim();
	if (envPath && (await isExecutableFile(envPath))) {
		return { executable: envPath, prefixArgs: [] };
	}

	// 3. Python script fallback (dev mode)
	const scriptPath = getTranscribeScriptPath();
	if (await isReadableFile(scriptPath)) {
		const python = await findPython();
		if (python) {
			return { executable: python, prefixArgs: [scriptPath] };
		}
		throw new Error(
			"No transcription runtime was found. The bundled binary is not built yet, and Python 3.9+ was not found. Install Python 3.9+ with `pip install faster-whisper`, or run `npm run build:transcribe-runtime`.",
		);
	}

	throw new Error(
		"No transcription runtime was found. Run `npm run build:transcribe-runtime` to build it, or ensure Python 3.9+ with faster-whisper is available.",
	);
}
