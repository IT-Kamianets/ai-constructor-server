import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ua from '../../../i18n/ua.json';
import { addCommand, notInstalled, ServerKeyError } from './server.interface';

const installed = (name: string, pkg: string) => ({
	name,
	package: pkg,
	version: '1.0.0',
	ports: [53012],
	addedAt: '',
	updatedAt: '',
});

describe('the catalog on the agents page', () => {
	it('lists only agents that are not installed, by name or package', () => {
		const catalog = [
			{ name: 'waw-code', package: '@wawjs/waw-code' },
			{ name: 'open-unity', package: '@wawjs/open-unity' },
			{ name: 'other', package: '@acme/other' },
		];
		const left = notInstalled(catalog, [installed('waw-code', '@wawjs/waw-code'), installed('mine', '@acme/other')]);
		expect(left.map((agent) => agent.name)).toEqual(['open-unity']);
		expect(addCommand('open-unity')).toBe('sudo ai-server add open-unity');
	});
});

/** Every file under a folder, recursively. */
function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
	);
}

/** U+2014, written as a code so this file does not contain it. */
const EM_DASH = String.fromCharCode(0x2014);

describe('translations', () => {
	const translations = ua as Record<string, string>;
	const sources = files(join(__dirname, '../..')).filter((file) => /\.(ts|html)$/.test(file) && !file.endsWith('.spec.ts'));

	it('every string the pages translate has Ukrainian', () => {
		const missing = new Set<string>();
		for (const file of sources) {
			const text = readFileSync(file, 'utf8');
			// <tag ... translate>Text</tag> and translate>Text</a (wrapped by the formatter)
			for (const match of text.matchAll(/\stranslate\s*>\s*([^<{]+?)\s*<\//g)) missing.add(match[1].replace(/\s+/g, ' '));
			for (const match of text.matchAll(/\b_?t\('([^']+)'\)/g)) missing.add(match[1]);
			for (const match of text.matchAll(/translate\('([^']+)'\)/g)) missing.add(match[1]);
			for (const match of text.matchAll(/\slabel="([^"]+)"/g)) missing.add(match[1]);
		}
		for (const message of [new ServerKeyError().message]) missing.add(message);
		expect(missing.size).toBeGreaterThan(40);
		expect([...missing].filter((text) => !translations[text])).toEqual([]);
	});

	it('no text uses the em dash', () => {
		for (const [key, value] of Object.entries(translations)) expect(`${key}${value}`).not.toContain(EM_DASH);
		for (const file of sources) expect(readFileSync(file, 'utf8')).not.toContain(EM_DASH);
	});
});
