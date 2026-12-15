// Shim of @earendil-works/pi-coding-agent for tool-ctx-forward.test.mts. Everything is
// the real package except the seven built-in tool factories, whose `execute` records
// the 5th `ctx` argument it was called with (globalThis.__piToolCtxReceived).
import * as real from "@earendil-works/pi-coding-agent";

export * from "@earendil-works/pi-coding-agent";

const received = (globalThis.__piToolCtxReceived ??= new Map());

const factories = (globalThis.__piToolFactories ??= []);

function recording(name, factory) {
	return (...factoryArgs) => {
		factories.push(name);
		return {
			...factory(...factoryArgs),
			async execute(...args) {
				received.set(name, { argc: args.length, ctx: args[4] });
				return { content: [{ type: "text", text: "" }], details: {} };
			},
		};
	};
}

export const createReadTool = recording("read", real.createReadTool);
// The pinned Pi SDK predates structured Bash output.
export const createBashTool = recording("bash", (...args) => ({
	...real.createBashTool(...args),
	outputSchema: { type: "object", properties: { output: { type: "string" } } },
}));
export const createGrepTool = recording("grep", real.createGrepTool);
export const createFindTool = recording("find", real.createFindTool);
export const createLsTool = recording("ls", real.createLsTool);
export const createWriteTool = recording("write", real.createWriteTool);
export const createEditTool = recording("edit", real.createEditTool);
