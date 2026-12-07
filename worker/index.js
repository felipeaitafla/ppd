/* Roteador do pedeprodindo.com.br: o que existe no site novo sai dos arquivos
   estáticos; todo o resto vai para o Framer, onde moram as landing pages. Uma
   página publicada lá aparece no domínio sozinha, sem mexer aqui. Só vale para
   os dois hosts das rotas (raiz e www), não para os outros subdomínios. */

const FRAMER = 'regular-process-177170.framer.app';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    /* Quem levava `http://` para `https://` era o Framer; com o Worker na
       frente, a tarefa é dele. */
    if (url.protocol === 'http:' && url.hostname.endsWith('pedeprodindo.com.br')) {
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }

    /* O sitemap vem do Framer, que lista a home e todas as landings (o do site
       novo só conhece a home). Envio (POST etc.) também: o site novo é só
       leitura, e consultar os arquivos antes gastaria o corpo do pedido. */
    const leitura = request.method === 'GET' || request.method === 'HEAD';
    if (url.pathname === '/sitemap.xml' || !leitura) return doFramer(request, url);

    const resposta = url.pathname.startsWith('/video/')
      ? await doVideo(request, env)
      : await env.ASSETS.fetch(request);
    if (resposta.status === 404) return doFramer(request, url);
    return comHsts(resposta);
  },

  /* Rebuild diário (`triggers.crons` no wrangler.jsonc): a grade do Instagram é
     buscada no build e os endereços das fotos vencem em poucos dias.
     `DEPLOY_HOOK_URL` é um secret do Worker, cadastrado no painel; quem tiver a
     URL consegue disparar builds, por isso ela não fica no repositório. Os
     erros são lançados para a execução aparecer como falha no painel. */
  async scheduled(_evento, env) {
    if (!env.DEPLOY_HOOK_URL) throw new Error('Secret DEPLOY_HOOK_URL não cadastrado.');
    const resposta = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' });
    if (!resposta.ok) throw new Error(`Deploy Hook respondeu ${resposta.status}.`);
    console.log('Rebuild diário disparado.');
  },
};

/* O mesmo HSTS que o Framer já mandava neste domínio (e segue mandando nas
   landings): sem `includeSubDomains`, para não alcançar os subdomínios. */
function comHsts(resposta) {
  const saida = new Response(resposta.body, resposta);
  saida.headers.set('strict-transport-security', 'max-age=31536000');
  return saida;
}

/* Os arquivos estáticos do Worker ignoram o header `Range` e devolvem o vídeo
   inteiro; o Safari (iPhone) precisa do 206 para tocar. Um intervalo só, que é
   o que os players pedem; qualquer outra coisa recebe o arquivo inteiro. */
async function doVideo(request, env) {
  const resposta = await env.ASSETS.fetch(request);
  if (resposta.status !== 200) return resposta;

  const headers = new Headers(resposta.headers);
  headers.set('accept-ranges', 'bytes');
  const inteiro = () => new Response(resposta.body, { status: 200, headers });

  const pedido = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (request.method !== 'GET' || !pedido || (!pedido[1] && !pedido[2])) return inteiro();

  const dados = await resposta.arrayBuffer();
  const total = dados.byteLength;
  /* `bytes=-500` são os últimos 500; `bytes=500-` vai do 500 ao fim. */
  const inicio = pedido[1] ? Number(pedido[1]) : Math.max(total - Number(pedido[2]), 0);
  const fim = pedido[1] && pedido[2] ? Math.min(Number(pedido[2]), total - 1) : total - 1;

  if (inicio > fim) {
    headers.set('content-range', `bytes */${total}`);
    headers.delete('content-length');
    return new Response(null, { status: 416, headers });
  }

  headers.set('content-range', `bytes ${inicio}-${fim}/${total}`);
  headers.set('content-length', String(fim - inicio + 1));
  return new Response(dados.slice(inicio, fim + 1), { status: 206, headers });
}

async function doFramer(request, urlPublica) {
  const destino = new URL(urlPublica);
  destino.protocol = 'https:';
  destino.hostname = FRAMER;
  destino.port = '';

  /* `new Request(destino, request)` mantém método, headers e corpo; o `Host`
     passa a ser o do destino. `manual`: redirecionamento volta ao visitante. */
  const resposta = await fetch(new Request(destino, request), { redirect: 'manual' });
  const headers = new Headers(resposta.headers);

  /* O Framer manda `noindex` em tudo o que é pedido pelo endereço
     `.framer.app`. No domínio oficial as landings precisam ser indexáveis. */
  headers.delete('x-robots-tag');

  const publico = (valor) => valor.replaceAll(`https://${FRAMER}`, urlPublica.origin);

  const location = headers.get('location');
  if (location) headers.set('location', publico(location));

  const saida = new Response(resposta.body, {
    status: resposta.status,
    statusText: resposta.statusText,
    headers,
  });

  if (!headers.get('content-type')?.includes('text/html')) return saida;

  const reescrever = (atributo) => ({
    element(el) {
      const valor = el.getAttribute(atributo);
      if (valor) el.setAttribute(atributo, publico(valor));
    },
  });

  return new HTMLRewriter()
    .on('link[rel="canonical"]', reescrever('href'))
    .on('meta[property="og:url"]', reescrever('content'))
    .transform(saida);
}
