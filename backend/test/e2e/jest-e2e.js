/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>'],
  testMatch: ['**/*.e2e-spec.ts'],
  testTimeout: 180000,
  transform: {
    '^.+\\.ts$': ['ts-jest', { isolatedModules: true }],
  },
  maxWorkers: 1,
};
