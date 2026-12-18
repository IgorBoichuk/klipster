/**
 * Шаблони структури XML-прайсу (кожен маркетплейс хоче свої теги). Синтаксис — підмножина Handlebars:
 *   {{name}}                 — значення, екрановане для XML
 *   {{{name}}}               — значення як є (без екранування)
 *   {{cdata description}}    — значення в <![CDATA[…]]>
 *   {{#each offers}}…{{/each}}, {{@index}}, {{@first}}, {{@last}}, {{this}}
 *   {{#if oldPrice}}…{{else}}…{{/if}}, {{#unless …}}…{{/unless}}
 *   {{! коментар }}
 * Код не виконується — шаблон лише підставляє дані, тому його безпечно зберігати й редагувати в адмінці.
 */

type Node =
	| { type: 'text'; value: string }
	| { type: 'var'; path: string; mode: 'escape' | 'raw' | 'cdata'; line: number }
	| { type: 'each'; path: string; body: Node[]; inverse: Node[]; line: number }
	| { type: 'if'; path: string; negate: boolean; body: Node[]; inverse: Node[]; line: number };

export class TemplateError extends Error {}

export const MAX_TEMPLATE_LENGTH = 200_000;
const MAX_DEPTH = 20;
const PATH = /^(?:@index|@first|@last|this(?:\.[A-Za-z_]\w*)*|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/;

interface Token {
	kind: 'text' | 'tag';
	value: string;
	raw?: boolean; // {{{…}}}
	line: number;
}

const tokenize = (source: string): Token[] => {
	const tokens: Token[] = [];
	const pattern = /\{\{\{([\s\S]*?)\}\}\}|\{\{(!--[\s\S]*?--|[\s\S]*?)\}\}/g;
	let last = 0;
	let line = 1;
	const advance = (text: string) => {
		for (const char of text) if (char === '\n') line++;
	};
	for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
		const text = source.slice(last, match.index);
		tokens.push({ kind: 'text', value: text, line });
		advance(text);
		tokens.push({ kind: 'tag', value: (match[1] ?? match[2]).trim(), raw: match[1] !== undefined, line });
		advance(match[0]);
		last = match.index + match[0].length;
	}
	const tail = source.slice(last);
	const open = tail.indexOf('{{');
	if (open !== -1) throw new TemplateError(`Рядок ${line + (tail.slice(0, open).match(/\n/g)?.length ?? 0)}: «{{» не закрито «}}»`);
	tokens.push({ kind: 'text', value: tail, line });
	return tokens;
};

const isBlockTag = (token: Token) => !token.raw && /^(?:[#/!]|else$)/.test(token.value);

// Блоковий тег сам у рядку ({{#each …}}, {{/if}}, {{else}}) не лишає по собі порожнього рядка — як у Handlebars
const stripStandalone = (tokens: Token[]) => {
	// Спершу визначаємо всі такі теги за початковим текстом, потім обрізаємо: інакше два блоки в сусідніх
	// рядках ({{/if}}, а під ним {{#each}}) «з'їдають» перенос рядка один в одного
	const last = tokens.length - 1;
	const standalone: number[] = [];
	for (let i = 1; i < last; i += 2) {
		if (!isBlockTag(tokens[i])) continue;
		const before = tokens[i - 1].value;
		const after = tokens[i + 1].value;
		const lineStart = i === 1 ? /(^|\n)[ \t]*$/.test(before) : /\n[ \t]*$/.test(before);
		const lineEnd = i + 1 === last ? /^[ \t]*(\r?\n|$)/.test(after) : /^[ \t]*\r?\n/.test(after);
		if (lineStart && lineEnd) standalone.push(i);
	}
	for (const i of standalone) {
		tokens[i - 1].value = tokens[i - 1].value.replace(/[ \t]*$/, '');
		tokens[i + 1].value = tokens[i + 1].value.replace(/^[ \t]*(\r?\n)?/, '');
	}
};

const checkPath = (path: string, line: number) => {
	if (!PATH.test(path)) throw new TemplateError(`Рядок ${line}: незрозумілий вираз «${path}»`);
	return path;
};

export const compileTemplate = (source: string): Node[] => {
	if (source.length > MAX_TEMPLATE_LENGTH)
		throw new TemplateError(`Шаблон задовгий (більше ${MAX_TEMPLATE_LENGTH.toLocaleString('uk-UA')} символів)`);
	const tokens = tokenize(source);
	stripStandalone(tokens);

	interface Frame {
		node: Extract<Node, { type: 'each' | 'if' }> | null;
		name: string;
		target: Node[];
		line: number;
	}
	const root: Node[] = [];
	const stack: Frame[] = [{ node: null, name: '', target: root, line: 0 }];
	const top = () => stack[stack.length - 1];

	for (const token of tokens) {
		if (token.kind === 'text') {
			if (token.value) top().target.push({ type: 'text', value: token.value });
			continue;
		}
		const { value, line } = token;
		if (token.raw) {
			top().target.push({ type: 'var', path: checkPath(value, line), mode: 'raw', line });
			continue;
		}
		if (value.startsWith('!')) continue;
		const block = /^#(each|if|unless)\s+(\S+)$/.exec(value);
		if (block) {
			if (stack.length > MAX_DEPTH) throw new TemplateError(`Рядок ${line}: забагато вкладених блоків`);
			const path = checkPath(block[2], line);
			const node: Extract<Node, { type: 'each' | 'if' }> =
				block[1] === 'each'
					? { type: 'each', path, body: [], inverse: [], line }
					: { type: 'if', path, negate: block[1] === 'unless', body: [], inverse: [], line };
			top().target.push(node);
			stack.push({ node, name: block[1], target: node.body, line });
			continue;
		}
		if (/^#/.test(value)) throw new TemplateError(`Рядок ${line}: невідомий блок «{{${value}}}» (є #each, #if, #unless)`);
		if (value === 'else') {
			const frame = top();
			if (!frame.node || frame.target === frame.node.inverse) throw new TemplateError(`Рядок ${line}: {{else}} поза блоком #if / #unless / #each`);
			frame.target = frame.node.inverse;
			continue;
		}
		const close = /^\/(\w+)$/.exec(value);
		if (close) {
			const frame = top();
			if (!frame.node) throw new TemplateError(`Рядок ${line}: {{/${close[1]}}} без відкриття`);
			if (frame.name !== close[1])
				throw new TemplateError(`Рядок ${line}: очікувався {{/${frame.name}}} (блок відкрито в рядку ${frame.line}), а не {{/${close[1]}}}`);
			stack.pop();
			continue;
		}
		const helper = /^cdata\s+(\S+)$/.exec(value);
		if (helper) {
			top().target.push({ type: 'var', path: checkPath(helper[1], line), mode: 'cdata', line });
			continue;
		}
		top().target.push({ type: 'var', path: checkPath(value, line), mode: 'escape', line });
	}
	if (stack.length > 1) {
		const frame = top();
		throw new TemplateError(`Рядок ${frame.line}: блок {{#${frame.name}}} не закрито {{/${frame.name}}}`);
	}
	return root;
};

// ---------- виконання ----------

interface Scope {
	value: unknown;
	index?: number;
	first?: boolean;
	last?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
// Лише власні поля даних — до прототипів (constructor, __proto__) шаблон не дістається
const own = (value: unknown, key: string) => (isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined);

const lookup = (scopes: Scope[], path: string, missing: Set<string>): unknown => {
	if (path.startsWith('@')) {
		const frame = [...scopes].reverse().find(scope => scope.index !== undefined);
		if (!frame) return undefined;
		return path === '@index' ? frame.index : path === '@first' ? frame.first : frame.last;
	}
	const parts = path.split('.');
	let value: unknown;
	if (parts[0] === 'this') {
		value = scopes[scopes.length - 1].value;
		parts.shift();
	} else {
		// Як у Mustache: шукаємо від поточного рівня вгору — у товарі видно і {{name}} товару, і {{shop.url}}
		const scope = [...scopes].reverse().find(item => isRecord(item.value) && Object.hasOwn(item.value, parts[0]));
		if (!scope) {
			missing.add(path);
			return undefined;
		}
		value = scope.value;
	}
	for (const part of parts) {
		if (!isRecord(value) || !Object.hasOwn(value, part)) {
			missing.add(path);
			return undefined;
		}
		value = own(value, part);
	}
	return value;
};

const toText = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '');
const escapeXml = (text: string) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const cdata = (text: string) => `<![CDATA[${text.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
const truthy = (value: unknown) => (Array.isArray(value) ? value.length > 0 : Boolean(value));

const renderNodes = (nodes: Node[], scopes: Scope[], out: string[], missing: Set<string>) => {
	for (const node of nodes) {
		if (node.type === 'text') out.push(node.value);
		else if (node.type === 'var') {
			const text = toText(lookup(scopes, node.path, missing));
			out.push(node.mode === 'raw' ? text : node.mode === 'cdata' ? cdata(text) : escapeXml(text));
		} else if (node.type === 'if') {
			const value = truthy(lookup(scopes, node.path, missing));
			renderNodes(value !== node.negate ? node.body : node.inverse, scopes, out, missing);
		} else {
			const list = lookup(scopes, node.path, missing);
			if (!Array.isArray(list) || list.length === 0) {
				renderNodes(node.inverse, scopes, out, missing);
				continue;
			}
			list.forEach((item, index) => {
				renderNodes(node.body, [...scopes, { value: item, index, first: index === 0, last: index === list.length - 1 }], out, missing);
			});
		}
	}
};

/** Підставляє дані в шаблон. missing — назви змінних, яких немає в даних (для підказки в адмінці) */
export const renderTemplate = (nodes: Node[], data: Record<string, unknown>) => {
	const out: string[] = [];
	const missing = new Set<string>();
	renderNodes(nodes, [{ value: data }], out, missing);
	return { text: out.join(''), missing: [...missing] };
};
