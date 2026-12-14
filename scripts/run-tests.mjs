import { mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL(".", import.meta.url));
const suite = process.argv[2] ?? "legacy";
const suites = ["legacy", "modern", "fullscreen-mouse", "fullscreen-copy"];
if (!suites.includes(suite)) {
	console.error(`Unknown test suite: ${suite}. Expected one of: ${suites.join(", ")}`);
	process.exit(1);
}
if (process.argv.length > 3) {
	console.error(`Unexpected argument: ${process.argv[3]}. This launcher only runs complete suites.`);
	process.exit(1);
}
const dir = suite === "modern" ? join(scripts, "modern") : scripts;
const files = suite.startsWith("fullscreen-")
	? [join(scripts, `${suite}.test.mjs`)]
	: readdirSync(dir).filter(name => /\.test\.m?ts$/.test(name)).sort().map(name => join(dir, name));
if (!files.length) throw new Error(`No tests in ${dir}`);

const temp = mkdtempSync(join(tmpdir(), "pi-cc-tests-"));
try {
	const cwd = join(temp, "project");
	const home = join(temp, "home");
	const agent = join(temp, "agent");
	for (const path of [cwd, home, agent]) mkdirSync(path);
	const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...files], {
		cwd, stdio: "inherit", env: { ...process.env, HOME: home, PI_CODING_AGENT_DIR: agent },
	});
	if (result.error) throw result.error;
	process.exitCode = result.status ?? 1;
} finally {
	rmSync(temp, { recursive: true, force: true });
}
