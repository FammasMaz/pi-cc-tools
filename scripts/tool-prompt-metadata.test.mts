import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Issue #27: an override that drops Pi's promptSnippet/promptGuidelines silently removes the
// tool's entry and rules from the default system prompt.
const pi = await import("@earendil-works/pi-coding-agent");
const { loadExtensions } = await import("../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js");
const path = fileURLToPath(new URL("../extensions/index.ts", import.meta.url));
const { extensions, errors } = await loadExtensions([path], process.cwd());
assert.deepEqual(errors, []);
const [extension] = extensions;

const nativeDefinitions = {
	bash: pi.createBashToolDefinition,
	read: pi.createReadToolDefinition,
	grep: pi.createGrepToolDefinition,
	find: pi.createFindToolDefinition,
	ls: pi.createLsToolDefinition,
	write: pi.createWriteToolDefinition,
	edit: pi.createEditToolDefinition,
};

for (const [name, createDefinition] of Object.entries(nativeDefinitions)) {
	test(`${name} override keeps Pi's system prompt metadata`, () => {
		const native = createDefinition(process.cwd());
		const { definition } = extension.tools.get(name);
		assert.ok(native.promptSnippet, `Pi defines a ${name} prompt snippet`);
		assert.equal(definition.promptSnippet, native.promptSnippet);
		if (name === "bash" && "displaySummary" in definition.parameters.properties) {
			assert.match(definition.promptGuidelines.at(-1), /include displaySummary/);
			assert.deepEqual(definition.promptGuidelines.slice(0, -1), native.promptGuidelines ?? []);
		} else {
			assert.deepEqual(definition.promptGuidelines, native.promptGuidelines);
		}
	});
}
