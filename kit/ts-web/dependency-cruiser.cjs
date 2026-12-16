// `just ts-web-arch`: the dependency rules of rules/portal-flat/principle.md, read in
// place from .dev/kit/ts-web/ — never copied. The module map is the declaration: the
// fixed layout src/{ui,layouts,core,features,pages}, paths relative to <ts_web_dir>.
// Each comment is what `--output-type err-long` prints under a violation: the rule's
// why, so the failure needs no prose next to it.
module.exports = {
  forbidden: [
    {
      name: 'no-cross-feature',
      comment: 'rules/portal-flat/principle.md: a feature never imports another feature, so '
        + 'deleting a feature is deleting its directory. Cross-feature data goes through '
        + 'server state: each feature fetches what it shows.',
      severity: 'error',
      from: { path: '^src/features/([^/]+)/' },
      to: { path: '^src/features/', pathNot: '^src/features/$1/' },
    },
    {
      name: 'ui-imports-no-feature',
      comment: 'rules/portal-flat/principle.md: ui/ is pure visual, with zero business '
        + 'knowledge. A component that needs a feature belongs in that feature\'s components/.',
      severity: 'error',
      from: { path: '^src/ui/' },
      to: { path: '^src/(features|pages)/' },
    },
    {
      name: 'core-imports-no-feature',
      comment: 'rules/portal-flat/principle.md: core/ is infrastructure every feature '
        + 'consumes; importing one back makes the features depend on each other through it.',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/(features|pages)/' },
    },
    {
      name: 'generated-client-in-feature-api',
      comment: 'rules/portal-http/react.md: the generated client is reached through '
        + 'features/{domain}/api/, the one backend boundary of a feature (core/ and config/ '
        + 'hold its runtime client). Re-export from the feature\'s api/, types included.',
      severity: 'error',
      from: { pathNot: '^src/(features/[^/]+/api|core|config|api/generated)/' },
      to: { path: '^src/api/generated/' },
    },
    {
      name: 'local-import-resolves',
      comment: 'An import this check cannot resolve is one it cannot judge, and a green over '
        + 'it checked nothing. Declare the alias in tsconfig.json compilerOptions.paths.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, path: '^(\\.|@/|~/)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // A type-only import couples two modules as much as a value import does.
    tsPreCompilationDeps: true,
    // Resolves the `@/` alias the generated client is imported through.
    tsConfig: { fileName: 'tsconfig.json' },
  },
}
