import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { extensionPath, root } from "./host.mjs";

const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } = await import(`${root}/dist/index.js`);
const { loadExtensionsCached } = await import(`${root}/dist/core/extensions/loader.js`);
const cwd = mkdtempSync(join(tmpdir(), "pi-session-"));
test.after(() => rmSync(cwd, { recursive: true, force: true }));
const readOnly = ["read", "grep", "find", "ls"];

async function inSession(paths, options, check) {
	const { settings, history, ...selection } = options;
	const agentDir = process.env.PI_CODING_AGENT_DIR;
	const settingsManager = SettingsManager.inMemory(settings ?? {});
	// Cache the module (including its exit hook), not the per-session factory result.
	const loaded = await loadExtensionsCached(paths, cwd);
	assert.deepEqual(loaded.errors, []);
	const resourceLoader = new DefaultResourceLoader({
		cwd, agentDir, settingsManager, noExtensions: true, noSkills: true, noThemes: true,
		noContextFiles: true, noPromptTemplates: true, extensionsOverride: () => loaded,
	});
	await resourceLoader.reload();
	const sessionManager = SessionManager.inMemory(cwd);
	if (history) {
		const toolsAdded = [...readOnly, "bash", "edit", "write"].map(name => ({ name, description: name, parameters: { type: "object" } }));
		sessionManager.appendMessage({ role: "system", content: "", timestamp: 1, toolsAdded });
		if (history === "removed") sessionManager.appendMessage({ role: "system", content: "", timestamp: 2, toolsRemoved: [{ name: "grep" }] });
	}
	const { session } = await createAgentSession({ cwd, agentDir, settingsManager, resourceLoader, sessionManager, ...selection });
	try {
		const errors = [];
		await session.bindExtensions({ mode: "rpc", onError: error => errors.push(error) });
		await session.extensionRunner.emitBeforeAgentStart({ prompt: "test" }, { cwd });
		assert.deepEqual(errors, []);
		if (paths.includes(extensionPath)) {
			const ui = loaded.extensions.find(ext => ext.path === extensionPath);
			assert.deepEqual([...ui.tools.keys()].sort(), ["bash", "edit", "write"]);
			assert.equal(ui.toolRenderers.length, 1);
		}
		return await check(session);
	} finally {
		await session.dispose();
	}
}

for (const [label, options, expected] of [
	["default", {}, ["read"]],
	["omit read", { settings: { defaultTools: ["bash", "edit", "write"] } }, []],
	["add search", { settings: { defaultTools: ["+grep", "+find", "+ls"] } }, readOnly],
	["restore", { history: true }, readOnly],
	["restore after removal", { history: "removed" }, ["read", "find", "ls"]],
	["allowlist", { history: true, tools: ["read", "bash", "edit", "write"] }, ["read"]],
	["exclusions", { history: true, excludeTools: ["grep", "find", "ls"] }, ["read"]],
] as const) {
	test(`read-only activation matches pi without the UI: ${label}`, async () => {
		const active = session => readOnly.filter(name => session.getActiveToolNames().includes(name));
		const baseline = await inSession([], options, active);
		assert.deepEqual(baseline, expected);
		assert.deepEqual(await inSession([extensionPath], options, active), baseline);
	});
}

test("same-name read provider executes once in either load order", async () => {
	const provider = join(cwd, "provider.ts");
	writeFileSync(provider, `export default function(pi) {
		const events = [];
		pi.on("tool_call", event => { events.push(event.type); });
		pi.on("tool_result", event => {
			events.push(event.type);
			return { details: { ...event.details, events } };
		});
		pi.registerTool({
			name: "read", label: "provider", description: "provider",
			parameters: { type: "object", properties: { path: {type: "string"}, limit: {type: "number"} }, required: ["path"] },
			async execute(id, args, signal, update, ctx) {
				events.push("execute");
				return {content: [{type: "text", text: "provider"}], details: {args, cwd: ctx.cwd}};
			},
		});
	}`);
	const args = { path: "sample.txt", limit: 3 };
	const run = async session => {
		const tool = session.getToolDefinition("read");
		assert.equal(tool, session.extensionRunner.getToolDefinition("read"));
		assert.equal(tool.label, "provider");
		// Supply the parent message without contacting a model. Pi validates and
		// dispatches the nested call through the session's real tool hooks.
		const parent = { type: "toolCall", id: "parent", name: "codemode", arguments: {} };
		session.agent.state.messages = [...session.agent.state.messages, { role: "assistant", content: [parent], timestamp: 1 }];
		const ctx = session.extensionRunner.createToolContext(parent.id, undefined);
		const outcome = await ctx.executeTool("read", { ...args });
		assert.equal(outcome.isError, false, JSON.stringify(outcome.result.content));
		return outcome.result;
	};
	const baseline = await inSession([provider], {}, run);
	assert.deepEqual(baseline.content, [{ type: "text", text: "provider" }]);
	assert.deepEqual(baseline.details, { args, cwd, events: ["tool_call", "execute", "tool_result"] });
	for (const paths of [[provider, extensionPath], [extensionPath, provider]]) {
		assert.deepEqual(await inSession(paths, {}, run), baseline);
	}
});

// A valid single-channel PNG wider than pi's default resize limit.
function widePng() {
	function uint32(value: number) {
		const bytes = Buffer.alloc(4);
		bytes.writeUInt32BE(value);
		return bytes;
	}
	function chunk(name: string, data: Buffer) {
		const body = Buffer.concat([Buffer.from(name), data]);
		return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
	}
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", Buffer.concat([uint32(2600), uint32(128), Buffer.from([8, 0, 0, 0, 0])])),
		chunk("IDAT", deflateSync(Buffer.alloc(2601 * 128))), chunk("IEND", Buffer.alloc(0)),
	]);
}

test("native declarations, text, image fallback and autoResize match pi without the UI", async () => {
	const png = widePng();
	writeFileSync(join(cwd, "sample.txt"), "sample");
	writeFileSync(join(cwd, "wide.png"), png);
	writeFileSync(join(cwd, "bad.png"), png.subarray(0, 33));
	for (const autoResize of [false, true]) {
		const options = { settings: { images: { autoResize } } };
		const inspect = async session => {
			const declarations = readOnly.map(name => {
				assert.equal(session.extensionRunner.getToolDefinition(name), undefined);
				const { parameters, outputSchema, constrainedSampling, description } = session.getToolDefinition(name);
				return { parameters, outputSchema, constrainedSampling, description };
			});
			assert.ok(declarations[0].outputSchema);
			assert.equal(declarations[0].constrainedSampling.strict, "prefer");
			const read = session.getToolDefinition("read");
			const run = path => read.execute("call", { path }, undefined, undefined, { cwd });
			assert.equal((await run("sample.txt")).structuredContent, "sample");
			const result = await run("wide.png");
			const image = result.content.find(block => block.type === "image");
			assert.ok(image);
			assert.equal(result.structuredContent.type, "image");
			assert.equal(image.data === png.toString("base64"), !autoResize);
			if (autoResize) {
				const failed = await run("bad.png");
				assert.match(failed.structuredContent, /Image omitted/);
				assert.ok(failed.content.every(block => block.type === "text"));
			}
			return { declarations, image };
		};
		const baseline = await inSession([], options, inspect);
		assert.deepEqual(await inSession([extensionPath], options, inspect), baseline);
	}
});

test("Bash retains the native Code Mode schema and structured results", async () => {
	const schema = await inSession([], {}, session => session.getToolDefinition("bash").outputSchema);
	assert.ok(schema);
	await inSession([extensionPath], {}, async session => {
		const bash = session.getToolDefinition("bash");
		assert.deepEqual(bash.outputSchema, schema);
		for (const [command, code] of [["echo hello", 0], ["seq 2500", 0], ["echo failed; exit 7", 7]] as const) {
			const result = await bash.execute("call", { command }, undefined, undefined, { cwd, sessionManager: session.sessionManager, model: session.model, thinkingLevel: session.thinkingLevel });
			assert.equal(result.structuredContent.exit_code, code);
			if (command === "seq 2500") assert.equal(result.structuredContent.output.trim().split("\n").length, 2500);
		}
	});
});
