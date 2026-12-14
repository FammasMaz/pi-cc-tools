import assert from "node:assert/strict";
import rows from "./rows.json" with { type: "json" };
import test from "node:test";
import { root, tui, extensionPath, rendererFor } from "./host.mjs";

process.env.COLORTERM = "truecolor";
const { loadExtensions } = await import(`${root}/dist/core/extensions/loader.js`);
const { initTheme } = await import(`${root}/dist/modes/interactive/theme/theme.js`);
const { ToolExecutionComponent } = await import(`${root}/dist/modes/interactive/components/index.js`);
const { Container } = await import(`${tui}/dist/index.js`);
const sdk = await import(`${root}/dist/index.js`);
assert.equal(ToolExecutionComponent, sdk.ToolExecutionComponent);
initTheme("dark", false);
const { extensions, errors } = await loadExtensions([extensionPath], process.cwd());
assert.deepEqual(errors, []);
const [extension] = extensions;
const cases = [
	["read", { path: "sample.txt" }, "one\ntwo"],
	["grep", { pattern: "needle" }, "a.txt:1: needle\nb.txt:1: needle"],
	["find", { pattern: "*.txt" }, "a.txt\nb.txt"],
	["ls", { path: "src" }, "a.txt\nb.txt"],
] as const;

for (const [name, args, text] of cases) {
	test(`${name} Claude row, dark theme at 80 columns`, () => {
		const renderer = rendererFor(extensions, name);
		assert.deepEqual(Object.keys(renderer).sort(), ["renderCall", "renderResult"]);
		const row = new ToolExecutionComponent(name, name, args, undefined, renderer, { requestRender() {} }, "/other");
		assert.ok(row instanceof Container);
		row.setArgsComplete();
		row.updateResult({ content: [{ type: "text", text }], isError: false }, false);
		const collapsed = row.render(80);
		row.setExpanded(true);
		const expanded = row.render(80);
		assert.deepEqual({ collapsed, expanded }, rows[name]);
	});
}

test("only enhanced tools are registered; exact names respect resolver order", () => {
	assert.deepEqual([...extension.tools.keys()].sort(), ["bash", "edit", "write"]);
	assert.equal(extension.toolRenderers.length, 1);
	const sentinel = { renderShell: "self" };
	let calls = 0;
	const other = { toolRenderers: [() => { calls++; return sentinel; }] };
	for (const [name] of cases) {
		assert.equal(rendererFor([extension, other], name), rendererFor(extensions, name));
		assert.equal(calls, 0);
		assert.equal(rendererFor([other, extension], name), sentinel);
		assert.equal(calls, 1);
		calls = 0;
	}
	for (const name of ["Read", "mcp__s__read", "constructor", "__proto__", "bash", "write", "edit"]) {
		for (const value of [sentinel, undefined]) {
			assert.equal(rendererFor(extensions, name, () => { calls++; return value; }), value);
			assert.equal(calls, 1);
			calls = 0;
		}
	}
});

for (const [name, title] of [["grep", "Grep"], ["find", "Find"]]) {
	test(`${name} keeps its Claude header when path streams before pattern`, () => {
		const row = new ToolExecutionComponent(name, name, {}, undefined, rendererFor(extensions, name), { requestRender() {} }, "/other");
		const frame = () => row.render(80).join("").replace(/\x1b\[[0-9;]*m/g, "").trim();
		// Pi catches renderer exceptions and falls back to the raw tool name.
		assert.equal(frame(), `● ${title}`);
		row.updateArgs({ path: "src" });
		assert.equal(frame(), `● ${title}`);
		row.updateArgs({ path: "src", pattern: "needle" });
		row.setArgsComplete();
		row.updateResult({ content: [{ type: "text", text: "src/demo" }], isError: false }, false);
		assert.ok(frame().startsWith(`● ${title} "needle" in src`));
	});
}

test("streamed historical rows use the display scrubber without changing stored content", () => {
	for (const [name, args, text] of cases) {
		const row = new ToolExecutionComponent(name, name, {}, undefined, rendererFor(extensions, name), { requestRender() {} }, "/other");
		row.render(80);
		row.updateArgs(args);
		row.setArgsComplete();
		const result = { content: [{ type: "text", text: `§42§ ${text}` }], isError: false };
		row.updateResult(result, false);
		row.setExpanded(true);
		assert.deepEqual(row.render(80), rows[name].expanded);
		assert.equal(result.content[0].text, `§42§ ${text}`);
	}
});

test("reloading twice gives each new instance one resolver", async () => {
	for (let i = 0; i < 2; i++) {
		const loaded = await loadExtensions([extensionPath], process.cwd());
		assert.deepEqual(loaded.errors, []);
		const [fresh] = loaded.extensions;
		assert.notEqual(fresh, extension);
		assert.equal(fresh.toolRenderers.length, 1);
		assert.deepEqual([...fresh.tools.keys()].sort(), ["bash", "edit", "write"]);
		for (const [name] of cases) assert.ok(rendererFor([fresh], name)?.renderResult);
	}
});
