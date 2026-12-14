import assert from "node:assert/strict";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import { fileURLToPath } from "node:url";

// Load the actual legacy extension API, not a modern-capable test double.
const { ToolExecutionComponent } = await import("@earendil-works/pi-coding-agent");
const { loadExtensions } = await import("../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js");
const { initTheme } = await import("../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js");
initTheme("dark", false);
const path = fileURLToPath(new URL("../extensions/index.ts", import.meta.url));
const { extensions, errors } = await loadExtensions([path], process.cwd());
assert.deepEqual(errors, []);
const [extension] = extensions;
assert.deepEqual([...extension.tools.keys()], ["read", "bash", "grep", "find", "ls", "write", "edit"]);

for (const [name, args, summary, preview] of [
	["read", { path: "demo.txt", limit: 2 }, "2 lines loaded", "second line"],
	["grep", { pattern: "needle", path: "src" }, "2 matches", "demo.txt:2: needle"],
	["find", { pattern: "*.txt" }, "2 files", "second.txt"],
	["ls", { path: "src" }, "2 entries", "second.txt"],
] as const) {
	test(`legacy ${name}: registered renderer reveals the preview only when expanded`, () => {
		const { definition } = extension.tools.get(name);
		const row = new ToolExecutionComponent(name, name, args, undefined, definition, { requestRender() {} }, process.cwd());
		row.setArgsComplete();
		row.updateResult({ content: [{ type: "text", text: `first\n§42§ ${preview}` }], isError: false }, false);
		const frame = () => stripVTControlCharacters(row.render(80).join("\n"));
		const collapsed = frame();
		assert.ok(collapsed.includes(summary), collapsed);
		assert.ok(!collapsed.includes(preview), collapsed);
		row.setExpanded(true);
		const expanded = frame();
		assert.ok(expanded.includes(preview), expanded);
		assert.ok(!expanded.includes("§42§"), expanded);
	});
}
