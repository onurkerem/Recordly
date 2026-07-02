import { execFileSync, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const projectRoot = process.cwd();
const transcribeVersion = "1.0.0";
const nativeRoot = path.join(projectRoot, "electron", "native");
const cacheRoot = path.join(projectRoot, ".tmp", "transcribe-runtime");

function getHostArch() {
	return process.arch === "arm64" ? "arm64" : "x64";
}

function getNativeArchTag(platform, arch) {
	if (platform === "darwin") {
		return arch === "arm64" ? "darwin-arm64" : "darwin-x64";
	}
	if (platform === "win32") {
		return arch === "arm64" ? "win32-arm64" : "win32-x64";
	}
	if (platform === "linux") {
		return arch === "arm64" ? "linux-arm64" : "linux-x64";
	}
	throw new Error(`[build-transcribe-runtime] Unsupported platform: ${platform}/${arch}`);
}

function getRequestedArchitectures() {
	const hostArch = getHostArch();
	const configured = process.env.TRANSCRIBE_RUNTIME_ARCHS?.trim();
	if (!configured) {
		return [hostArch];
	}
	if (configured === "all") {
		return ["arm64", "x64"];
	}
	const supported = new Set(["arm64", "x64"]);
	const requested = configured
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean);
	if (requested.length === 0) {
		return [hostArch];
	}
	const invalid = requested.filter((arch) => !supported.has(arch));
	if (invalid.length > 0) {
		throw new Error(
			`[build-transcribe-runtime] Unsupported architecture request: ${invalid.join(", ")}`,
		);
	}
	return [...new Set(requested)];
}

function findPython() {
	const candidates = ["python3", "python"];
	for (const candidate of candidates) {
		try {
			const output = execSync(`${candidate} --version`, { encoding: "utf-8", stdio: "pipe" });
			const match = output.match(/Python (\d+)\.(\d+)/);
			if (match && Number.parseInt(match[1]) >= 3 && Number.parseInt(match[2]) >= 9) {
				console.log(`[build-transcribe-runtime] Found ${candidate}: ${output.trim()}`);
				return candidate;
			}
		} catch {
			// not found
		}
	}
	return null;
}

async function shouldSkipBuild(outputDir, arch) {
	const manifestPath = path.join(outputDir, "transcribe-runtime.json");
	if (!existsSync(manifestPath)) {
		return false;
	}
	try {
		const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
		const binaryName = process.platform === "win32" ? "transcribe.exe" : "transcribe";
		const binaryPath = path.join(outputDir, binaryName);
		return manifest.version === transcribeVersion && manifest.arch === arch && existsSync(binaryPath);
	} catch {
		return false;
	}
}

async function main() {
	const python = findPython();
	if (!python) {
		throw new Error(
			"[build-transcribe-runtime] Python 3.9+ is required to build the transcription runtime.",
		);
	}

	const architectures = getRequestedArchitectures();
	const sourceScript = path.join(nativeRoot, "transcribe", "transcribe.py");

	if (!existsSync(sourceScript)) {
		throw new Error(`[build-transcribe-runtime] Source script not found: ${sourceScript}`);
	}

	console.log(
		`[build-transcribe-runtime] Target architectures for ${process.platform}: ${architectures.join(", ")}`,
	);

	for (const arch of architectures) {
		const archTag = getNativeArchTag(process.platform, arch);
		const outputDir = path.join(nativeRoot, "bin", archTag);
		const buildRoot = path.join(cacheRoot, `build-${archTag}`);
		const venvDir = path.join(buildRoot, "venv");

		if (await shouldSkipBuild(outputDir, arch)) {
			console.log(
				`[build-transcribe-runtime] Transcribe runtime ${transcribeVersion} already staged for ${archTag}.`,
			);
			continue;
		}

		console.log(`[build-transcribe-runtime] Creating virtual environment for ${archTag}...`);
		await rm(buildRoot, { recursive: true, force: true });
		await mkdir(buildRoot, { recursive: true });
		execFileSync(python, ["-m", "venv", venvDir], { stdio: "inherit", timeout: 60000 });

		const isWin = process.platform === "win32";
		const pip = isWin ? path.join(venvDir, "Scripts", "pip.exe") : path.join(venvDir, "bin", "pip");
		const pyinstaller = isWin
			? path.join(venvDir, "Scripts", "pyinstaller.exe")
			: path.join(venvDir, "bin", "pyinstaller");

		console.log(`[build-transcribe-runtime] Installing dependencies for ${archTag}...`);
		const requirementsPath = path.join(nativeRoot, "transcribe", "requirements.txt");
		execFileSync(pip, ["install", "-r", requirementsPath], {
			stdio: "inherit",
			timeout: 600000,
		});

		console.log(`[build-transcribe-runtime] Building PyInstaller binary for ${archTag}...`);
		const distDir = path.join(buildRoot, "dist");
		execFileSync(
			pyinstaller,
			[
				"--onefile",
				"--name",
				"transcribe",
				"--distpath",
				distDir,
				"--workpath",
				path.join(buildRoot, "build"),
				"--specpath",
				buildRoot,
				"--noconfirm",
				sourceScript,
			],
			{ stdio: "inherit", timeout: 600000 },
		);

		const binaryName = isWin ? "transcribe.exe" : "transcribe";
		const builtBinary = path.join(distDir, binaryName);
		if (!existsSync(builtBinary)) {
			throw new Error(
				`[build-transcribe-runtime] Built binary not found at ${builtBinary}`,
			);
		}

		await mkdir(outputDir, { recursive: true });
		await cp(builtBinary, path.join(outputDir, binaryName), { force: true });
		if (!isWin) {
			await chmod(path.join(outputDir, binaryName), 0o755).catch(() => undefined);
		}

		const manifestPath = path.join(outputDir, "transcribe-runtime.json");
		await writeFile(
			manifestPath,
			JSON.stringify(
				{
					version: transcribeVersion,
					platform: process.platform,
					arch,
					binary: binaryName,
				},
				null,
				2,
			),
			"utf8",
		);

		console.log(`[build-transcribe-runtime] Staged transcribe runtime -> ${outputDir}`);
	}

	console.log("[build-transcribe-runtime] Done.");
}

await main();
