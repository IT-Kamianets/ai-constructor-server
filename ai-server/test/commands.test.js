import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { add, env, init, key, list, main, readRegistry, remove, scale, System, update } from '../dist/index.js';

const CATALOG = {
	agents: [{ name: 'waw-code', title: 'wawCode', package: '@wawjs/waw-code', port: 53012, description: 'A coding agent.', envPrefix: 'WAW_CODE', env: ['ANTHROPIC_API_KEY'] }],
};

/** A machine in a temporary folder: commands are recorded, npm "installs" a fake package. */
async function machine(options = {}) {
	const root = await mkdtemp(join(tmpdir(), 'ai-server-'));
	const calls = [];
	const logs = [];
	let version = options.version ?? '0.2.0';
	const runner = async (command, args) => {
		calls.push([command, ...args].join(' '));
		if (command === 'npm') {
			const prefix = args[args.indexOf('--prefix') + 1];
			const spec = args.at(-1).replace(/@latest$/, '');
			const dir = join(root, prefix, 'node_modules', spec);
			await mkdir(dir, { recursive: true });
			await writeFile(join(dir, 'package.json'), JSON.stringify({ name: spec, version, bin: options.bin ?? { 'waw-code': './dist/cli.js' } }));
		}
		if (command === 'nginx' && options.nginxFails) return { code: 1, stdout: '', stderr: 'nginx: [emerg] bad' };
		if (command === 'id') return { code: options.userExists ? 0 : 1, stdout: '', stderr: '' };
		if (command === 'systemctl' && args[0] === 'is-active') return { code: args.at(-1).endsWith('53012.service') ? 0 : 3, stdout: '', stderr: '' };
		return { code: 0, stdout: '', stderr: '' };
	};
	const fetch = async () => (options.catalogDown ? new Response('down', { status: 503 }) : Response.json(CATALOG));
	const sys = new System({ root, runner, fetch, log: (m) => logs.push(m), node: '/usr/bin/node', isRoot: options.isRoot ?? true });
	const read = (path) => readFile(join(root, path), 'utf8');
	return { root, sys, calls, logs, read, setVersion: (v) => (version = v), cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('init makes the ai user, folders, key, registry and nginx config, and can run again', async () => {
	const m = await machine();
	try {
		await init(m.sys);
		assert.ok(m.calls.includes('useradd --system --home-dir /var/lib/ai --no-create-home --shell /usr/sbin/nologin ai'));
		assert.ok(m.calls.includes('chown ai:ai /var/lib/ai') && m.calls.includes('chown ai:ai /srv/ai'));
		const serverKey = (await m.read('/etc/ai/key')).trim();
		assert.ok(serverKey.length >= 43);
		assert.ok(m.calls.includes('chown root:ai /etc/ai/key'));
		assert.deepEqual(JSON.parse(await m.read('/etc/ai/agents.json')), { schemaVersion: 1, agents: [] });
		const conf = await m.read('/etc/nginx/conf.d/ai-server.conf');
		assert.ok(conf.includes(`"~^Bearer ${serverKey}$" 1;`));
		assert.doesNotMatch(conf, /upstream/);
		assert.ok(m.calls.includes('nginx -t') && m.calls.includes('systemctl reload-or-restart nginx'));

		await init(m.sys);
		assert.equal((await m.read('/etc/ai/key')).trim(), serverKey, 'the key stays');
	} finally {
		await m.cleanup();
	}
});

test('add installs a catalog agent: package, unit, environment, nginx upstream, instances', async () => {
	const m = await machine({ userExists: true });
	try {
		await init(m.sys);
		const agent = await add(m.sys, 'waw-code', { instances: 2 });
		assert.deepEqual([agent.name, agent.version, agent.ports, agent.bin], ['waw-code', '0.2.0', [53012, 53013], 'node_modules/@wawjs/waw-code/dist/cli.js']);
		assert.ok(m.calls.includes('npm install --prefix /opt/ai/waw-code --omit=dev --no-audit --no-fund @wawjs/waw-code@latest'));

		const unit = await m.read('/etc/systemd/system/ai-waw-code@.service');
		assert.match(unit, /^User=ai$/m);
		assert.match(unit, /^Restart=on-failure$/m);
		assert.match(unit, /^WantedBy=multi-user\.target$/m);
		assert.match(unit, /^EnvironmentFile=-\/etc\/ai\/waw-code\.env$/m);
		assert.ok(unit.includes('ExecStart=/usr/bin/node /opt/ai/waw-code/node_modules/@wawjs/waw-code/dist/cli.js --serve --port %i --home /var/lib/ai/waw-code --workspaces /srv/ai/waw-code --token-file /etc/ai/key --no-setup'));

		const conf = await m.read('/etc/nginx/conf.d/ai-server.conf');
		assert.ok(conf.includes('~^/ai/agents/(?<ai_name>waw-code)/ $ai_name;'));
		assert.match(conf, /upstream ai_waw-code \{\n\thash \$ai_session consistent;\n\tserver 127\.0\.0\.1:53012 [^\n]*\n\tserver 127\.0\.0\.1:53013 /);
		assert.match(await m.read('/etc/ai/waw-code.env'), /ANTHROPIC_API_KEY/);
		assert.ok(m.calls.includes('systemctl enable --now ai-waw-code@53012.service'));
		assert.ok(m.calls.includes('systemctl enable --now ai-waw-code@53013.service'));
		assert.ok(m.logs.some((l) => l.includes('sudo ai-server env waw-code ANTHROPIC_API_KEY=...')));

		const registry = JSON.parse(await m.read('/etc/ai/agents.json'));
		assert.equal(registry.agents[0].title, 'wawCode');
		assert.ok(!JSON.stringify(registry).includes((await m.read('/etc/ai/key')).trim()), 'the registry never holds the key');

		await assert.rejects(add(m.sys, 'waw-code'), /already installed/);
	} finally {
		await m.cleanup();
	}
});

test('custom npm packages get a name and free ports; typos and bad names are refused', async () => {
	const m = await machine({ userExists: true, bin: './bin/agent.js' });
	try {
		await init(m.sys);
		await assert.rejects(add(m.sys, 'waw-cod'), /not in the catalog/);
		await assert.rejects(add(m.sys, 'Bad Name!'), /neither a catalog agent nor an npm package/);
		const own = await add(m.sys, '@acme/helper-cli');
		assert.deepEqual([own.name, own.ports, own.bin], ['helper', [53100], 'node_modules/@acme/helper-cli/bin/agent.js']);
		const second = await add(m.sys, 'plain-agent', { name: 'plain', port: 53100 });
		assert.deepEqual(second.ports, [53101], 'a taken port is skipped');
		assert.ok(m.logs.some((l) => l.includes('If it needs a model key')));
	} finally {
		await m.cleanup();
	}
});

test('when the catalog is down, a scoped package still installs', async () => {
	const m = await machine({ userExists: true, catalogDown: true });
	try {
		await init(m.sys);
		await assert.rejects(add(m.sys, 'waw-code'), /Could not read the catalog/);
		assert.equal((await add(m.sys, '@wawjs/waw-code', { name: 'waw-code' })).name, 'waw-code');
	} finally {
		await m.cleanup();
	}
});

test('a config nginx refuses is rolled back and nothing is started', async () => {
	const m = await machine({ userExists: true });
	try {
		await init(m.sys);
		const before = await m.read('/etc/nginx/conf.d/ai-server.conf');
		const failing = new System({ root: m.root, runner: async (c, a) => (c === 'nginx' ? { code: 1, stdout: '', stderr: 'nginx: [emerg] bad' } : m.sys.runner(c, a)), fetch: m.sys.fetch, log: () => {}, node: '/usr/bin/node', isRoot: true });
		await assert.rejects(add(failing, 'waw-code'), /nginx refused the new config/);
		assert.equal(await m.read('/etc/nginx/conf.d/ai-server.conf'), before);
		assert.deepEqual((await readRegistry(m.sys)).agents, []);
		assert.ok(!m.calls.some((c) => c.startsWith('systemctl enable')));
		assert.equal(await m.sys.read('/etc/systemd/system/ai-waw-code@.service'), null, 'no unit left behind');
		assert.equal(await m.sys.read('/opt/ai/waw-code/package.json'), null, 'no code left behind');
	} finally {
		await m.cleanup();
	}
});

test('scale, update, env, key and remove keep units, nginx and the registry in step', async () => {
	const m = await machine({ userExists: true });
	try {
		await init(m.sys);
		await add(m.sys, 'waw-code');
		await scale(m.sys, 'waw-code', 3);
		let agent = (await readRegistry(m.sys)).agents[0];
		assert.deepEqual(agent.ports, [53012, 53013, 53014]);
		assert.ok(m.calls.includes('systemctl enable --now ai-waw-code@53014.service'));
		await scale(m.sys, 'waw-code', 1);
		assert.ok(m.calls.includes('systemctl disable --now ai-waw-code@53013.service'));
		assert.doesNotMatch(await m.read('/etc/nginx/conf.d/ai-server.conf'), /53013/);

		m.setVersion('0.3.0');
		await update(m.sys, 'waw-code');
		agent = (await readRegistry(m.sys)).agents[0];
		assert.equal(agent.version, '0.3.0');
		assert.ok(m.logs.includes('waw-code 0.2.0 -> 0.3.0, restarted.'));

		await env(m.sys, 'waw-code', ['ANTHROPIC_API_KEY=sk-test', 'WAW_CODE_MODEL=claude-sonnet-5-5']);
		const file = await m.read('/etc/ai/waw-code.env');
		assert.match(file, /^# Environment of the waw-code agent/);
		assert.match(file, /^ANTHROPIC_API_KEY=sk-test$/m);
		assert.deepEqual(await env(m.sys, 'waw-code', []), ['ANTHROPIC_API_KEY=(set)', 'WAW_CODE_MODEL=(set)'], 'values are never printed');
		await env(m.sys, 'waw-code', [], ['WAW_CODE_MODEL']);
		assert.doesNotMatch(await m.read('/etc/ai/waw-code.env'), /WAW_CODE_MODEL=/);
		await assert.rejects(env(m.sys, 'waw-code', ['nope']), /not KEY=VALUE/);

		const listed = await list(m.sys);
		assert.deepEqual([listed[0].running, listed[0].ports.length], [1, 1]);

		const old = await key(m.sys);
		const renewed = await key(m.sys, { renew: true });
		assert.notEqual(renewed, old);
		assert.ok((await m.read('/etc/nginx/conf.d/ai-server.conf')).includes(`"~^Bearer ${renewed}$" 1;`));

		await remove(m.sys, 'waw-code');
		assert.deepEqual((await readRegistry(m.sys)).agents, []);
		assert.ok(m.calls.includes('systemctl disable --now ai-waw-code@53012.service'));
		assert.equal(await m.sys.read('/etc/systemd/system/ai-waw-code@.service'), null);
		assert.ok(await m.sys.read('/etc/ai/waw-code.env'), 'settings stay without --purge');
		await add(m.sys, 'waw-code');
		await remove(m.sys, 'waw-code', { purge: true });
		assert.equal(await m.sys.read('/etc/ai/waw-code.env'), null);
	} finally {
		await m.cleanup();
	}
});

test('the command line: help, root check, usage errors, list', async () => {
	const m = await machine({ isRoot: false });
	try {
		assert.equal(await main(['--help'], m.sys), 0);
		assert.match(m.logs[0], /^ai-server: installs AI ITKP agents/);
		await assert.rejects(main(['add', 'waw-code'], m.sys), /run it with sudo/);
		await assert.rejects(main(['scale', 'x'], m.sys), /Usage: sudo ai-server scale/);
		await assert.rejects(main(['nope'], m.sys), /Unknown command/);
		await main(['list'], m.sys);
		assert.match(m.logs.at(-1), /No agents yet/);
	} finally {
		await m.cleanup();
	}
});
