// La regla de dependencias: las capas de afuera conocen a las de adentro, nunca al revés.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'domain-is-pure',
      comment: 'El dominio no conoce la base, el servidor ni ninguna librería.',
      severity: 'error',
      from: { path: '/domain/', pathNot: '/tests/' },
      to: { pathNot: '/domain/' },
    },
    {
      name: 'application-depends-on-ports',
      comment: 'Un caso de uso conoce el dominio y sus puertos. Quien los implementa está afuera.',
      severity: 'error',
      from: { path: '/application/', pathNot: '/tests/' },
      to: { pathNot: '/(domain|application)/' },
    },
    {
      name: 'presentation-does-not-touch-infrastructure',
      severity: 'error',
      from: { path: '/presentation/', pathNot: '/tests/' },
      to: { path: '/infrastructure/' },
    },
    {
      name: 'infrastructure-does-not-touch-presentation',
      severity: 'error',
      from: { path: '/infrastructure/', pathNot: '/tests/' },
      to: { path: '/presentation/' },
    },
    {
      name: 'features-talk-through-their-index',
      comment: 'Una feature usa otra solo por su index.ts.',
      severity: 'error',
      from: { path: '^src/features/([^/]+)/' },
      to: { path: '^src/features/([^/]+)/', pathNot: ['^src/features/$1/', '^src/features/[^/]+/index\\.ts$'] },
    },
    {
      name: 'core-and-shared-ignore-features',
      severity: 'error',
      from: { path: '^src/(core|shared)/' },
      to: { path: '^src/(features/|commands/|[^/]+\\.ts$)' },
    },
    {
      name: 'shared-ignores-core',
      severity: 'error',
      from: { path: '^src/shared/' },
      to: { path: '^src/core/' },
    },
    {
      name: 'entry-points-use-the-index',
      severity: 'error',
      from: { path: '^src/(commands/)?[^/]+\\.ts$', pathNot: '/tests/' },
      to: { path: '^src/features/', pathNot: '^src/features/[^/]+/index\\.ts$' },
    },
    {
      name: 'no-test-code-in-production',
      severity: 'error',
      from: { path: '^src/', pathNot: '/tests/' },
      to: { path: '(/tests/|^tests/)' },
    },
    {
      name: 'no-dev-dependencies-in-production',
      severity: 'error',
      from: { path: '^src/', pathNot: '/tests/' },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only'] },
    },
    { name: 'no-unresolvable', severity: 'error', from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'node', 'default', 'types'] },
  },
};
