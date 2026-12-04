import { defineConfig } from 'vitest/config';

// Unit tests of the framework-free code (the agent client, the SSE parser, the transcript model).
export default defineConfig({
	test: {
		globals: true,
		environment: 'node',
		include: ['src/**/*.spec.ts'],
	},
});
