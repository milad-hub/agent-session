process.env.TZ = 'UTC';

module.exports = {
  preset: 'ts-jest',
  testEnvironment: '<rootDir>/tests/fixtures/environment.js',
  rootDir: '..',
  roots: ['<rootDir>/tests', '<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  collectCoverageFrom: ['<rootDir>/src/**/*.ts', '!<rootDir>/src/**/*.d.ts'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: { statements: 100, branches: 98, functions: 100, lines: 100 },
    './src/webview/assets/main.js': { statements: 96, branches: 90, functions: 97, lines: 98 },
  },
  moduleFileExtensions: ['ts', 'js', 'json', 'css', 'html'],
  transform: {
    '[\\\\/]webview[\\\\/]assets[\\\\/].+$': '<rootDir>/tests/fixtures/textTransform.js',
    '^.+\\.ts$': 'ts-jest',
  },
  moduleNameMapper: {
    '^vscode$': '<rootDir>/tests/fixtures/mocks/vscode.ts',
    '^(.+)\\?text$': '$1',
  },
};
