// Quién puede usar a quién: app → features → shared, y una feature entra a otra solo por su index.ts.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'features-talk-through-their-index',
      comment: 'Una feature usa otra solo por su index.ts.',
      severity: 'error',
      from: { path: '^src/features/([^/]+)/' },
      to: { path: '^src/features/([^/]+)/', pathNot: ['^src/features/$1/', '^src/features/[^/]+/index\\.ts$'] },
    },
    {
      name: 'app-uses-the-index-of-each-feature',
      severity: 'error',
      from: { path: '^src/(app|tests)/' },
      to: { path: '^src/features/', pathNot: '^src/features/[^/]+/index\\.ts$' },
    },
    {
      name: 'nobody-uses-app',
      severity: 'error',
      from: { path: '^src/(features|shared)/', pathNot: '/tests/' },
      to: { path: '^src/app/' },
    },
    {
      name: 'shared-ignores-features',
      severity: 'error',
      from: { path: '^src/shared/' },
      to: { path: '^src/features/' },
    },
    {
      name: 'model-is-pure',
      comment: 'Las reglas del negocio no conocen React, la API ni el navegador.',
      severity: 'error',
      from: { path: '/model/', pathNot: '/tests/' },
      to: { pathNot: '/(model|types)/' },
    },
    {
      name: 'components-and-pages-do-not-call-the-api',
      severity: 'error',
      from: { path: '/(components|pages)/', pathNot: '/tests/' },
      to: { path: '(\\.service\\.ts|/http-client\\.ts)$' },
    },
    {
      name: 'services-ignore-react',
      severity: 'error',
      from: { path: '/services/', pathNot: '/tests/' },
      to: { path: 'node_modules/(react|react-dom|react-router|@tanstack)/' },
    },
    {
      name: 'no-test-code-in-production',
      severity: 'error',
      from: { path: '^src/', pathNot: '/tests/' },
      to: { path: '/tests/' },
    },
    {
      name: 'no-dev-dependencies-in-production',
      comment: 'Los íconos no cuentan: quedan dibujados dentro del código al construir.',
      severity: 'error',
      from: { path: '^src/', pathNot: ['/tests/', '\\.d\\.ts$'] },
      to: {
        dependencyTypes: ['npm-dev'],
        dependencyTypesNot: ['type-only'],
        pathNot: 'node_modules/(@phosphor-icons/core|@types)/',
      },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: ['^vite/client$', '\\.svg\\?react$'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.app.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'browser', 'default', 'types'] },
  },
};
