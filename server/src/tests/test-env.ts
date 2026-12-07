// Must be imported before any module that reads the environment.
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.DATA_DIR = path.join(os.tmpdir(), `sitewatch-tests-${process.pid}`);
process.env.COOKIE_SECURE = 'false';
process.env.ALLOW_PRIVATE_TARGETS = 'false';
