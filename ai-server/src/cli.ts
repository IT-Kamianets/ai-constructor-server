#!/usr/bin/env node
/**
 * The ai-server command, run over SSH on the server. Nothing installs from the browser.
 */
import { UsageError } from './commands.js';
import { main } from './main.js';

main(process.argv.slice(2)).then(
	(code) => (process.exitCode = code),
	(error) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = error instanceof UsageError ? 2 : 1;
	},
);
