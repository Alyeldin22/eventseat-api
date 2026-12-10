/** @type {import('@commitlint/types').UserConfig} */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      1,
      'always',
      [
        'config',
        'core',
        'db',
        'health',
        'errors',
        'http',
        'logger',
        'ci',
        'deps',
        'docs',
        'test',
        'auth',
        'users',
        'security',
        'scripts',
        'algorithms',
        'venues',
        'events',
        'cache',
        'bookings',
        'seats',
        'jobs',
      ],
    ],
  },
};
