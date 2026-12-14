// Model renderer lookup separately from registration: a historical row needs no active tool.
export function toolRegistry({ modern }) {
	const tools = new Map();
	const resolvers = [];
	const registration = {
		registerTool: tool => tools.set(tool.name, tool),
		...(modern && { registerToolRenderer: resolver => resolvers.push(resolver) }),
	};
	function rendererFor(name) {
		const resolve = index => index < resolvers.length
			? resolvers[index](name, () => resolve(index + 1))
			: tools.get(name);
		return resolve(0);
	}
	return { tools, resolvers, registration, rendererFor };
}
