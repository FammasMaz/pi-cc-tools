import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Copy only the entry point: never write settings or failing tests into the checkout.
function fixture(t: test.TestContext) {
	const cwd = mkdtempSync(join(tmpdir(), "pi-launcher-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const home = join(cwd, "home");
	const agent = join(home, ".pi", "agent");
	const project = join(cwd, ".pi");
	const scripts = join(cwd, "scripts");
	for (const path of [agent, project, join(scripts, "modern")]) mkdirSync(path, { recursive: true });
	copyFileSync(new URL("./run-tests.mjs", import.meta.url), join(scripts, "run-tests.mjs"));
	// Nested --test would otherwise exit successfully without running any files.
	const env = { ...process.env, NODE_TEST_CONTEXT: undefined, HOME: home, PI_CODING_AGENT_DIR: agent };
	const run = (...args: string[]) => spawnSync(process.execPath, args, { cwd, encoding: "utf8", env });
	return { cwd, agent, project, scripts, run, env };
}

for (const source of ["agent", "project"] as const) {
	test(`launcher ignores ${source} settings and nested tests`, t => {
		const f = fixture(t);
		writeFileSync(join(f[source], "settings.json"), '{"groupToolCalls":false}');
		writeFileSync(join(f.scripts, "modern", "nested.test.ts"), 'throw Error("recursive discovery")');
		for (const name of ["theme-switch", "mcp-running-row"]) {
			const url = new URL(`./${name}.test.mts`, import.meta.url);
			writeFileSync(join(f.scripts, `${name}.test.mts`), `import ${JSON.stringify(url.href)};`);
		}
		const result = f.run("scripts/run-tests.mjs");
		assert.equal(result.status, 0, result.stdout + result.stderr);
		assert.match(result.stdout, /grouped rows repaint after a theme switch/);
		assert.match(result.stdout, /a group of direct MCP tools/);
	});
}

test("launcher and npm test preserve node --test failure status", t => {
	const { cwd, scripts, run, env } = fixture(t);
	copyFileSync(new URL("../package.json", import.meta.url), join(cwd, "package.json"));
	writeFileSync(join(scripts, "failure.test.ts"), 'import assert from "node:assert/strict"; assert.fail("sentinel");');
	const direct = run("--experimental-strip-types", "--test", "scripts/failure.test.ts");
	assert.ok(direct.status);
	const npm = process.env.npm_execpath
		? run(process.env.npm_execpath, "test")
		: spawnSync("npm", ["test"], { cwd, encoding: "utf8", env });
	for (const result of [run("scripts/run-tests.mjs"), npm]) {
		assert.match(result.stdout + result.stderr, /sentinel/);
		assert.equal(result.status, direct.status);
	}
});

test("unknown suite names fail before running any tests", t => {
	const { scripts, run } = fixture(t);
	for (const file of ["legacy.test.ts", "fullscreen-typo.test.mjs"]) {
		writeFileSync(join(scripts, file), 'console.log("unexpected suite ran");');
	}
	for (const suite of ["modren", "fullscreen-typo"]) {
		const result = run("scripts/run-tests.mjs", suite);
		assert.ok(result.status, `${suite} must exit with a nonzero status`);
		assert.ok(result.stderr.includes(`Unknown test suite: ${suite}`));
		assert.doesNotMatch(result.stdout, /unexpected suite ran/);
	}
});

test("extra arguments fail instead of silently running an unfiltered suite", t => {
	const { scripts, run } = fixture(t);
	writeFileSync(join(scripts, "modern", "sample.test.mts"), 'console.log("unexpected suite ran");');
	const result = run("scripts/run-tests.mjs", "modern", "--test-name-pattern", "foo");
	assert.equal(result.status, 1);
	assert.match(result.stderr, /Unexpected argument: --test-name-pattern/);
	assert.doesNotMatch(result.stdout, /unexpected suite ran/);
});
