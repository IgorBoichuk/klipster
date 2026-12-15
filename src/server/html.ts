// OpenCart зберігає назви й описи з HTML-сутностями (&lt;p&gt;, &quot; …).

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	laquo: '«',
	raquo: '»',
	ndash: '–',
	mdash: '—',
	hellip: '…',
	deg: '°',
	times: '×',
	plusmn: '±',
	copy: '©',
	reg: '®',
	trade: '™',
	bull: '•',
	middot: '·',
	rsquo: '’',
	lsquo: '‘',
	rdquo: '”',
	ldquo: '“',
	bdquo: '„',
};

// Декодує один рівень сутностей: "&lt;p&gt;" → "<p>", "&amp;quot;" → "&quot;"
export const decodeEntities = (text: string): string =>
	text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
		if (entity[0] === '#') {
			const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
		}
		return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
	});

// Назва товару — простий текст: декодуємо до кінця (у базі трапляється подвійне кодування)
export const decodeText = (text: string | null | undefined): string => {
	let result = text ?? '';
	for (let i = 0; i < 3 && /&(#x?[0-9a-f]+|[a-z]+);/i.test(result); i++) {
		result = decodeEntities(result);
	}
	return result.trim();
};

/**
 * Опис товару — HTML з адмінки. Він вставляється на сторінку як є,
 * тому прибираємо все, що може виконати код: скрипти, iframe, обробники on*, javascript:-посилання.
 */
export const sanitizeHtml = (html: string): string =>
	html
		.replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base)\b[\s\S]*?(<\/\1\s*>|\/?>)/gi, '')
		.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
		.replace(/\s+(href|src|xlink:href|action|formaction)\s*=\s*("|')?\s*(javascript|vbscript|data):[^"'>\s]*\2?/gi, '')
		.replace(/\s+style\s*=\s*("[^"]*expression\([^"]*"|'[^']*expression\([^']*')/gi, '');

export const descriptionToHtml = (raw: string | null | undefined): string => sanitizeHtml(decodeEntities(raw ?? '')).trim();
