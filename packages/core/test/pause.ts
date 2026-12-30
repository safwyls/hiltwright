// Runs in every core test file (vitest.config.ts). These tests run straight through without waiting for anything, so a
// file of them keeps its worker busy from start to end, and vitest's answers to it stay unread. After 60 seconds of that
// vitest calls the run failed ('Timeout calling "onTaskUpdate"') though every test passed, as a slow GitHub Windows
// runner did to the parts library. A pause after each test lets the answers in: the 60 seconds are then for one test.

import { afterEach } from 'vitest';

afterEach(() => new Promise<void>((done) => { setImmediate(done); }));
