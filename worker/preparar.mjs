/* Copia o build do Astro (`dist/`) para a pasta que o Worker publica, deixando
   de fora o que pertence ao subdomínio black.pedeprodindo.com.br. O
   `_redirects` de lá tem a regra `/  /black  200`: se fosse junto, a home
   passaria a mostrar a LP da Black. */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { basename, relative, sep } from 'node:path';

const ORIGEM = 'dist';
const DESTINO = 'node_modules/.cache/cf-site';

const foraDoSite = (caminho) => {
  const rel = relative(ORIGEM, caminho).split(sep).join('/');
  return (
    rel === '_redirects' ||
    rel === 'black' ||
    rel === 'assets/black-sb-logo.svg' ||
    rel === 'assets/logo-ppd-footer-stacked.svg' ||
    (rel.startsWith('_astro/') && /^black[.-]/.test(basename(rel)))
  );
};

if (!existsSync(`${ORIGEM}/index.html`)) {
  throw new Error(`${ORIGEM}/index.html não existe: o build do Astro falhou?`);
}
rmSync(DESTINO, { recursive: true, force: true });
cpSync(ORIGEM, DESTINO, { recursive: true, filter: (caminho) => !foraDoSite(caminho) });
console.log(`Site pronto em ${DESTINO}`);
