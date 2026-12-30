import type { Plugin, Rolldown } from 'vite';

/** Las direcciones que se abren desde fuera, con el archivo de su página y si es de las de acceso. */
const PAGES = [
  { name: 'sign-in', source: 'features/accounts/pages/SignInPage.tsx', isAccess: true },
  { name: 'register', source: 'features/accounts/pages/RegisterPage.tsx', isAccess: true },
  { name: 'tasks', source: 'features/tasks/pages/TasksPage.tsx', isAccess: false },
  { name: 'report', source: 'features/reports/pages/ReportPage.tsx', isAccess: false },
] as const;

const ROOT = '<div id="root">';

type Bundle = Rolldown.OutputBundle;

const chunksOf = (bundle: Bundle): readonly Rolldown.OutputChunk[] =>
  Object.values(bundle).filter((output) => output.type === 'chunk');

/** Un archivo y todos los que necesita para empezar. */
function withImports(bundle: Bundle, chunk: Rolldown.OutputChunk): ReadonlySet<Rolldown.OutputChunk> {
  const found = new Set([chunk]);
  // Un `Set` también recorre lo que se le agrega mientras tanto.
  for (const { imports } of found) {
    for (const other of chunksOf(bundle)) if (imports.includes(other.fileName)) found.add(other);
  }
  return found;
}

/** Las etiquetas que piden los archivos de una página, sin los que ya trae la primera carga. */
function preloadTags(bundle: Bundle, source: string): string {
  const [entry, page] = [
    chunksOf(bundle).find(({ isEntry }) => isEntry),
    chunksOf(bundle).find(({ facadeModuleId }) => facadeModuleId?.endsWith(source)),
  ];
  if (entry === undefined || page === undefined) throw new Error(`The build has no file for ${source}`);

  const alreadyLoaded = withImports(bundle, entry);
  const pending = [...withImports(bundle, page)].filter((chunk) => !alreadyLoaded.has(chunk));
  const styles = new Set(pending.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])]));
  return [
    ...pending.map(({ fileName }) => `<link rel="modulepreload" crossorigin href="/${fileName}">`),
    ...[...styles].map((fileName) => `<link rel="preload" as="style" crossorigin href="/${fileName}">`),
  ].join('\n    ');
}

/**
 * Escribe un HTML por página que pide sus archivos de una vez. Sin esto, el navegador los descubre recién al ejecutar
 * el código principal, y en un teléfono con red lenta esa vuelta de más se nota. Nginx entrega el de cada dirección, y
 * `index.html` para todas las demás.
 *
 * Los de acceso llevan además una clase, para que en el celular la hoja blanca espere donde va a quedar.
 */
export function preloadPages(): Plugin {
  return {
    name: 'preload-pages',
    apply: 'build',
    // Después de Vite, que en este mismo paso escribe `index.html`.
    enforce: 'post',
    generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (index?.type !== 'asset') throw new Error('The build has no index.html');
      const html = String(index.source);
      if (!html.includes(ROOT)) throw new Error(`index.html has no ${ROOT}`);
      for (const { name, source, isAccess } of PAGES) {
        const withPreload = html.replace('</head>', () => `  ${preloadTags(bundle, source)}\n  </head>`);
        this.emitFile({
          type: 'asset',
          fileName: `${name}.html`,
          source: isAccess ? withPreload.replace(ROOT, '<div id="root" class="opens-access">') : withPreload,
        });
      }
    },
  };
}
