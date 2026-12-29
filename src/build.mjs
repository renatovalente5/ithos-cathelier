#!/usr/bin/env node
/**
 * Builds the shop into public/.
 *
 * Zero dependencies, on purpose: this has to still build in three years, on a
 * laptop nobody has maintained, with no lockfile to rot.
 *
 *     node src/build.mjs                 build with the live address
 *     BASE_URL=http://localhost:4320 …   build for the local preview
 *     PREVIEW=yes node src/build.mjs     noindex, and no way to pay
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { page, MIRRORED, partilhaDe, etiquetasDaImagem } from './lib/shell.mjs';
import * as ithos from './lib/ithos.mjs';
import * as cath from './lib/cathelier.mjs';
import * as pages from './lib/pages.mjs';
import * as legal from './lib/legal.mjs';
import { esc, picture } from './lib/html.mjs';
import { fotosDaDona, enquadramentoDaDona } from './lib/oficina.mjs';
import { cardWidths, shapeOf } from './lib/photo.mjs';
import { REDIRECTS, MORADAS_MUDADAS } from './lib/redirects.mjs';
import { escaloes } from './lib/quantidades.mjs';
import { visiveis, destinoDe, fragmentosAntigos, lerSeparadores } from './lib/ocasioes.mjs';
import { stockDe, prateleiras } from './lib/prazos.mjs';
import { t, lingua, LOCALE, LINGUAS, ORIGEM, definirLingua, linguaDaRaiz, prefixoDe, morada, frasesPorTraduzir } from './lib/i18n.mjs';
import { aplicar, lerPaginaTraduzida, validar, RESUMO_TAMANHO } from './lib/traduziveis.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(ROOT, 'public');
const CONTENT = join(ROOT, 'content');

/* The address is read from CNAME and never guessed. Three places used to name
   the domain — the CNAME, a config and the Worker's allowed origins — and
   nothing compared them. */
const cname = existsSync(join(ROOT, 'CNAME')) ? readFileSync(join(ROOT, 'CNAME'), 'utf8').trim() : '';
/* With a prefix set, the site is NOT on its own domain, so the canonical URLs
   must not claim the domain either — a canonical pointing at a host that does
   not serve the page is worse than no canonical. */
const BASE_PATH_SET = !!process.env.BASE_PATH;
/* AND THE PREFIX, which was missing. The reasoning above was right and the
   arithmetic was not: with BASE_PATH set the site is served at
   github.io/ithos-cathelier/, and the canonical claimed github.io/contact/ --
   an address that serves nothing. It has been inert only because every build
   so far is a preview and noindex; it would have been wrong on all 94 pages
   the day the preview flag came off. The same constant feeds og:url and the
   sitemap, so all three were pointing at 404s. */
const SITE = process.env.BASE_URL
  || (BASE_PATH_SET ? `https://renatovalente5.github.io${(process.env.BASE_PATH || '').replace(/\/$/, '')}`
  : cname ? `https://${cname}` : 'http://localhost:4320');
const PREVIEW = process.env.PREVIEW === 'yes';

/* The address prefix, and it is not optional.
 *
 * On the real domain every path starts at the root and BASE is empty. Served
 * from a project page - renatovalente5.github.io/ithos-cathelier/ - every
 * absolute path has to carry that folder, or the stylesheet, the fonts and all
 * 836 photographs 404 at once and the shop renders as plain text.
 *
 * Rather than thread a helper through five page builders and hope nobody
 * forgets one, the prefix is applied HERE, to every page as it is written, and
 * scripts/check-output.mjs refuses to pass a page that still has a bare
 * absolute path in it. A rule that is only remembered is a rule that breaks. */
const BASE = (process.env.BASE_PATH || '').replace(/\/$/, '');

function prefix(html) {
  if (!BASE) return html;
  return html
    /* data-film is in this list for the same reason src is: it holds an
       address, and an address that misses the prefix is a 404 the moment the
       site is served from a subfolder. Putting it here means shop.js can
       assign the attribute verbatim and never do prefix arithmetic of its
       own -- which is the whole point of there being one place. */
    .replace(/(\s(?:href|src|content|action|data-film(?:-tall)?)=")\/(?!\/)/g, `$1${BASE}/`)
    /* E O `url=` DE UM META REFRESH, QUE A REGRA DE CIMA NÃO APANHA.
       A regra de cima exige que a barra seja o PRIMEIRO carácter a seguir às
       aspas. Num reencaminhamento o valor começa pelo atraso —
       `content="0; url=/cathelier/pieces/#christmas"` — por isso passava
       intacto e ia para o ar sem o /ithos-cathelier: o favorito de alguém
       aterrava na raiz do github.io, que é o site de outra pessoa. Não havia
       nada a apanhá-lo, porque o verificador também só olhava para atributos
       cujo valor começa por barra. Isto foi medido, não suposto. */
    .replace(/(\scontent="\d+;\s*url=)\/(?!\/)/g, `$1${BASE}/`)
    .replace(/(\ssrcset=")([^"]+)"/g, (m, head, list) =>
      head + list.replace(/(^|,\s*)\/(?!\/)/g, `$1${BASE}/`) + '"');
}

/* The stylesheet needs it too, and forgetting that cost every typeface on the
 * live site.
 *
 * The HTML rewrite above only ever looked at attributes. A CSS file has its own
 * addresses — `url('/assets/fonts/...')` in eight @font-face rules — and those
 * went out unprefixed, resolved to the root of github.io, and 404ed. Every page
 * that has been published so far rendered in the system fallback: not
 * Montserrat, not Cormorant, not Klee One, not Grandstander.
 *
 * The battery could not see it. It drives localhost, where BASE is empty and
 * the fonts load, and its "typeface loaded" check passed every time. A build
 * verified against a different address than the one it ships to is not
 * verified. */
function prefixCss(css) {
  if (!BASE) return css;
  return css.replace(/url\((['"]?)\/(?!\/)/g, `url($1${BASE}/`);
}

/* O CONTEÚDO NA LÍNGUA DO PASSO. O de origem (português) está em content/;
   numa outra língua, cada campo traduzido de content/i18n/<língua>/ vai por
   cima (ver src/lib/traduziveis.mjs). Um campo sem tradução fica em
   português; uma tradução desactualizada continua a valer até o Worker a
   refazer. As contagens ficam para o fim, para se saber o que falta. */
const resumir = (texto) => createHash('sha256').update(texto).digest('hex').slice(0, RESUMO_TAMANHO);
const faltasDeTraducao = {};
/* O catálogo volta a ler o conteúdo de cada língua (para os nomes no cesto);
   essa segunda leitura não conta, senão cada campo por traduzir contava duas
   vezes. */
let contarFaltas = true;
function lerNaLingua(p) {
  const origem = JSON.parse(readFileSync(join(CONTENT, p), 'utf8'));
  if (lingua() === ORIGEM) return origem;
  const ficheiro = join(CONTENT, 'i18n', lingua(), p);
  const traducao = existsSync(ficheiro) ? JSON.parse(readFileSync(ficheiro, 'utf8')) : null;
  const r = aplicar(`content/${p}`, origem, traducao, resumir);
  if (!contarFaltas) return r.obj;
  const c = (faltasDeTraducao[lingua()] ??= { desactualizados: 0, emFalta: 0, invalidos: [] });
  c.desactualizados += r.desactualizados; c.emFalta += r.emFalta;
  c.invalidos.push(...r.invalidos.map((x) => `${p}: ${x}`));
  return r.obj;
}
const read = (p) => lerNaLingua(p);
let identity; let shipping; let shop; let covers; let dona;

/* Which cover renditions actually exist, counted off disk rather than assumed.
   The cathelier master is an enlarged Instagram still and stops short of the
   widest size; promising a file that was never written is how 548 broken image
   references got shipped once already. */
const COVER_WIDTHS = [640, 720, 960, 1280, 1600, 2000, 2600];
const haveWidths = (stem) =>
  COVER_WIDTHS.filter((w) => existsSync(join(ROOT, 'public/media/covers', `${stem}-${w}.webp`)));

/* WHAT GOES UNDER THE FILM.
   With a film on the cover, the still under it is the film's OWN first frame,
   in both of the film's shapes -- scripts/film.sh writes the two masters and
   renditions.py the web sizes. The photographic master stays on disk and stays
   unused: deleting "film" from covers.json puts it straight back, with nothing
   else to undo. That is why the name is chosen here and not baked in. */
/* A CAPA PODE MOSTRAR UMA FOTOGRAFIA EM VEZ DO FILME (a dona, 18 out 2026:
   «os vídeos ficam muito escuros», e mandou fotografias para experimentar).
   covers.json "foto" nomeia o par de imagens paradas (photos/_covers/<foto>-
   still.jpg, alta 2:3, e -still-wide.jpg, larga 16:9 -- as mesmas formas das
   do filme) e "mostrar": "foto" escolhe-as no lugar do filme; o painel troca
   uma pela outra. */
const pedeFoto = (c) => Boolean(c && c.mostrar === 'foto' && c.foto);
const raizDaCapa = (brand) => {
  const c = covers[brand];
  return pedeFoto(c) ? c.foto : c && c.film ? c.film : null;
};
const coverArt = (brand) => {
  const c = covers[brand];
  const raiz = raizDaCapa(brand);
  const stem = raiz ? `${raiz}-still` : brand;
  const widths = haveWidths(stem);
  if (!widths.length) {
    throw new Error(`No cover renditions for ${stem}. Run `
      + (pedeFoto(c) ? `(the photo masters in photos/_covers/${c.foto}-still*.jpg) and` : c && c.film ? `scripts/film.sh ${c.film}` : 'scripts/covers.py')
      + ' then scripts/renditions.py.');
  }
  return { name: stem, widths, wideName: `${stem}-wide`, wideWidths: haveWidths(`${stem}-wide`) };
};

/* --- content -------------------------------------------------------------- */

function loadProducts(brand) {
  const dir = join(CONTENT, brand);
  if (!existsSync(dir)) return [];
  /* Os ficheiros começados por «_» não são produtos (os separadores, e as
     mudanças dos separadores apagados). */
  return readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => {
    const p = lerNaLingua(`${brand}/${f}`);
    p.slug = f.replace(/\.json$/, '');
    return p;
  }).filter((p) => p.published).sort(porOrdem);
}

/* A ORDEM DO SITE, UMA SÓ POR MARCA (21 out 2026): os em destaque primeiro,
   depois a «Ordem nas listas» de cada ficha (order). A página inicial mostra
   os em destaque na fila de cima e os primeiros 8 dos outros por baixo; a
   página de todos mostra-os pela mesma ordem. O painel ordena-os em dois
   grupos (js/destaques.js), e os números só contam dentro do grupo. As
   ordens próprias de 20-21 out (covers.json destaques/restantes) saíram:
   uma chave dessas, se ficar, não faz nada. */
export const porOrdem = (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (a.order ?? 999) - (b.order ?? 999);

let lamps; let pieces; let occasions; let counts; let shellArgs; let MARKERS;

/* Lê tudo na língua dada. O gerador chama isto no início de cada passo. */
function prepararLingua(l) {
  definirLingua(l);
  identity = read('settings/identity.json');
  shipping = read('settings/shipping.json');
  shop = read('settings/shop.json');
  covers = read('settings/covers.json');
  dona = read('settings/oficina.json');
  lamps = loadProducts('ithos');
  pieces = loadProducts('cathelier');
  /* SÓ OS QUE SE VÊEM: publicados E com pelo menos uma peça à venda
     (src/lib/ocasioes.mjs). Um separador acabado de criar no painel não tem
     peças, e o círculo dele esvaziava a lista a quem clicasse. */
  occasions = existsSync(join(CONTENT, 'cathelier/_occasions.json'))
    ? visiveis(read('cathelier/_occasions.json'), pieces)
    : [];
  counts = { lamps: lamps.length, pieces: pieces.length, occasions: occasions.length };
  /* A FOTOGRAFIA DA JANELA DA CAMPANHA: a imagem parada larga da capa de cada
     marca (o primeiro fotograma do filme), a 960 -- ou a maior que houver. */
  const campanhaFotos = Object.fromEntries(['ithos', 'cathelier'].map((m) => {
    const stem = raizDaCapa(m) ? `${raizDaCapa(m)}-still-wide` : m;
    const ws = haveWidths(stem);
    const w = ws.includes(960) ? 960 : ws.at(-1);
    return [m, w ? `/media/covers/${stem}-${w}.webp` : null];
  }));
  /* E A DE CADA CAMPANHA, quando a dona escolheu uma no painel (a dona, 22
     out 2026: «dá-me acesso à imagem da campanha»): photos/ithos/campanhas/,
     na versão INTEIRA (public/media/whole/, que o renditions.py faz de todos
     os originais) -- a versão do cartão é cortada ao alto, e a janela é larga
     (16:10, cortada pelo CSS). Sem ela (uma fotografia que ainda não passou
     pelo CI), a janela fica com a da capa: uma imagem de promoção nunca pára
     a publicação; diz-se. */
  const fotosDasCampanhas = {};
  for (const c of shipping.campaigns ?? []) {
    if (!c?.id || !c.foto) continue;
    const w = [1000, 600, 400].find((x) => existsSync(join(ROOT, 'public', 'media', 'whole', 'ithos', 'campanhas', `${c.foto}-${x}.webp`)));
    if (w) fotosDasCampanhas[c.id] = `/media/whole/ithos/campanhas/${c.foto}-${w}.webp`;
    else console.warn(`  aviso: a fotografia da campanha «${c.title || c.id}» (${c.foto}) não tem versões web: a janela usa a da capa`);
  }
  shellArgs = { site: SITE, identity, counts, preview: PREVIEW, shipping, shop, asset: ASSET, cartoes: CARTOES, campanhaFotos, fotosDasCampanhas };
  /* As peças vão para os marcadores por causa da página de cuidados da
     cathelier, que lista os avisos de cada uma (na língua do passo). */
  MARKERS = pages.markers({ identity, shop, shipping, pieces });
}

/* --- writing -------------------------------------------------------------- */

const written = [];
/* NUMA LÍNGUA QUE NÃO É A DA RAIZ, as ligações internas levam o prefixo dela.
   Só as das páginas: /assets/, /media/ e /data/ são os mesmos ficheiros para
   todas as línguas. O seletor de língua escreve moradas absolutas, e é por
   isso que escapa a esta regra. */
function comPrefixoDeLingua(html, pre) {
  return html
    .replace(/(\shref=")\/(?!\/|assets\/|media\/|data\/)/g, `$1${pre}/`)
    .replace(/(\scontent="\d+;\s*url=)\/(?!\/)/g, `$1${pre}/`);
}

function write(pathNaOrigem, html, { sitemap = true, stub = false } = {}) {
  const path = morada(pathNaOrigem);
  const pre = prefixoDe();
  if (pre) html = comPrefixoDeLingua(html, pre);
  /* DUAS ESCRITAS NA MESMA MORADA ERAM UM SUBSTITUIR SILENCIOSO.
     Sem isto, escrever um reencaminhamento em `/cathelier/pieces/` por engano
     apagava a página verdadeira e punha lá um sinal de trânsito -- e nada
     dava por ela: o ficheiro existe, todas as ligações para ele continuam a
     resolver, o canonical continua a ser dele, e a única diferença visível é
     o título. É exactamente o disfarce contra o qual os stubs são escritos,
     por isso quem os escreve é o primeiro a ter de o impedir. */
  const ja = written.find((w) => w.path === path);
  if (ja) {
    throw new Error(`two pages claim ${path}: the second would overwrite the first `
      + `(${ja.stub ? 'a redirect stub' : 'a page'} is already there)`);
  }
  const file = path === '/' ? 'index.html'
    : path.endsWith('/') ? join(path.slice(1), 'index.html')
    : path.slice(1);
  const dest = join(OUT, file);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, prefix(html));
  written.push({ path, sitemap, stub, lingua: lingua() });
}

/* --- reencaminhamentos -----------------------------------------------------
   Um stub NÃO é uma página e não passa pelo page(): não leva cabeçalho, nem
   gaveta, nem rodapé. Se levasse, cada um trazia a navegação partilhada
   inteira e as contagens de ligações internas do verificador subiam às
   centenas por causa de dez ficheiros que ninguém lê.

   O ENDEREÇO APARECE UMA VEZ SÓ ONDE A MÃO O ESCREVE.
   Há três mecanismos e os três têm de concordar; a maneira de garantir que
   concordam não é verificá-los, é não haver três. O `href` do link visível é
   o único que este ficheiro escreve por extenso e é o único que o prefix()
   sabia tratar desde sempre; o JavaScript lê-o do DOM em vez de repetir a
   morada num literal (um literal dentro de <script> nunca leva prefixo). Fica
   uma segunda cópia inevitável, a do meta refresh, que a regra nova do
   prefix() passou a cobrir e que o verificador compara com a primeira.

   `location.replace` e não `location.href`: o stub não fica no histórico, por
   isso quem carrega em Voltar sai da página em vez de ser atirado outra vez
   para a frente. O atraso é 0 pela mesma razão, e não por pressa: um refresh
   com atraso zero é uma substituição e não uma entrada nova. */
function redirectStub({ to, name }) {
  /* SEM NOME, O DESTINO É A LISTA COMPLETA: o separador desta morada está
     escondido (src/lib/ocasioes.mjs), e dizer «é agora um filtro» mentia. */
  const txt = (k) => (name ? t(`build.stub.${k}`, { nome: name }) : t(`build.stub.lista.${k}`));
  /* O nome vai sempre entre aspas e nunca é sujeito de uma frase. "Awards and
     gifts is now" e "A new baby is now" concordam mal, e um `toLowerCase()`
     dava "See the a new baby pieces". Entre aspas é um rótulo, e um rótulo
     serve os dez nomes sem excepção.
     Não há comentários nesta saída: um stub é lido por quem estiver de
     passagem durante uns milissegundos, e o que aqui vai é servido.
     O og: está cá pela mesma razão que o refresh: quem partilha a morada
     antiga no WhatsApp leva uma pré-visualização (o WhatsApp não segue um
     meta refresh). Todos estes stubs são moradas da cathelier.
     A visita conta-se aqui, antes do salto: a página nova já só veria este site
     como origem. */
  return `<!doctype html>
<html lang="${LOCALE[lingua()]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="redirect-stub">
<meta http-equiv="refresh" content="0; url=${esc(to)}">
<link rel="canonical" href="${SITE}${morada(to.split('#')[0])}">${PREVIEW ? `
<meta name="robots" content="noindex, nofollow">` : ''}
<title>${esc(txt('titulo'))}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(identity.tradingName)}">
<meta property="og:title" content="${esc(txt('titulo'))}">
<meta property="og:description" content="${esc(txt('texto'))}">
<meta property="og:url" content="${SITE}${morada(to.split('#')[0])}">
${(() => {
  const c = partilhaDe({ partilha: 'cathelier', cartoes: CARTOES });
  return `${etiquetasDaImagem(c)}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(c.url)}">
<meta name="twitter:image:alt" content="${esc(c.alt)}">`;
})()}
</head>
<body>
<p>${esc(txt('texto'))}
<a id="go" href="${esc(to)}">${esc(txt('ir'))}</a>.</p>
<script>try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) {}
var a=document.getElementById('go');if(a)location.replace(a.href)</script>
</body>
</html>
`;
}

/* --- assets ---------------------------------------------------------------
   The stylesheet is one file, concatenated in a fixed order: the skeleton
   first, then each brand's world, then the shop furniture. One request, and
   the cascade order is a property of this list rather than of whatever order
   the browser happened to finish downloading in. */
/* The stylesheet and the script carry a digest of their own contents in their
 * filename, the same protocol the catalogue already uses.
 *
 * Without it, a browser that has visited once keeps the old file: the address
 * never changes, so nothing tells it to look again. That is how a fixed
 * stylesheet reached the CDN and the page in front of me still had the broken
 * one. A hashed name makes a deploy impossible to miss and lets these be
 * cached for a year instead of ten minutes. */
const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const ASSET = { css: '', js: '', textos: {}, icone: '' };

/* --- os cartões de partilha (og:image) ---------------------------------------
   Desenhados por scripts/share.py: os três das marcas em assets/brand/ (que
   assets() copia para /assets/), e um por capa de produto em
   public/media/partilha/. Aqui só se MEDEM -- a largura e a altura saem do
   próprio ficheiro, nunca de uma constante, e o tipo é o do ficheiro.

   A MORADA MUDA QUANDO O DESENHO MUDA. A Meta guarda as imagens pela morada
   (developers.facebook.com/documentation/sharing/webmasters/images, «Updating
   images»): trocar o ficheiro com o mesmo endereço deixava o Facebook com o
   desenho velho. Por isso a morada leva `?v=` com o resumo do conteúdo. O
   nome do ficheiro fica o mesmo, e assim uma pré-visualização antiga nunca
   aponta para um 404 -- recebe o desenho novo. */
const CARTOES = {};
function medirCartao(ficheiro, caminho) {
  const { w, h } = shapeOf(ficheiro);
  return { url: `${SITE}${caminho}?v=${digest(readFileSync(ficheiro))}`, width: w, height: h, type: 'image/jpeg' };
}
function cartoes() {
  for (const tipo of ['ithos', 'cathelier', 'ithos-cathelier']) {
    const ficheiro = join(OUT, 'assets', `share-${tipo}.jpg`);
    if (!existsSync(ficheiro)) throw new Error(`assets/brand/share-${tipo}.jpg is missing — run python3 scripts/share.py`);
    CARTOES[tipo] = medirCartao(ficheiro, `/assets/share-${tipo}.jpg`);
  }
}
/* O cartão de uma ficha: o logótipo e a fotografia da capa que a página
   mostra (a mesma `cover`, lida do mesmo campo por scripts/share.py). Sem ele
   -- uma peça sem fotografia, ou uma construção local sem o share.py --, a
   ficha leva o cartão da marca, que também tem o logótipo. */
function cartaoDoProduto(brand, p) {
  if (!p.photoFolder || !p.cover) return null;
  const caminho = `/media/partilha/${brand}/${p.photoFolder}/${p.cover}.jpg`;
  const ficheiro = join(OUT, caminho);
  if (!existsSync(ficheiro)) return null;
  return { ...medirCartao(ficheiro, caminho),
    alt: t(brand === 'ithos' ? 'shell.partilha.candeeiro' : 'shell.partilha.peca', { nome: p.name }) };
}

function assets() {
  const css = ['styles/base.css', 'styles/brands/ithos.css', 'styles/brands/cathelier.css', 'styles/shop.css']
    .filter((f) => existsSync(join(HERE, f)))
    .map((f) => `/* ===== ${f} ===== */\n${readFileSync(join(HERE, f), 'utf8')}`)
    /* O botão do Livro de Reclamações, com o CSS da legal-comum (que confere
       o contraste e pára aqui se não chegar a 4,5:1). */
    .concat(`/* ===== legal-comum (livroCss) ===== */\n${legal.livroEstilos()}`)
    .join('\n\n');
  mkdirSync(join(OUT, 'assets'), { recursive: true });
  const cssOut = prefixCss(css);
  ASSET.css = `styles.${digest(cssOut)}.css`;
  writeFileSync(join(OUT, 'assets', ASSET.css), cssOut);

  cpSync(join(HERE, 'fonts'), join(OUT, 'assets', 'fonts'), { recursive: true });
  cpSync(join(ROOT, 'assets', 'brand'), join(OUT, 'assets'), { recursive: true });
  /* O resumo dos ícones vai no endereço deles (?v=, no shell.mjs): sem isso, quem já cá esteve ficava uma semana com o
     ícone antigo no separador. */
  ASSET.icone = digest(Buffer.concat(['favicon.ico', 'favicon.svg', 'apple-touch-icon.png'].map((f) => readFileSync(join(ROOT, 'assets', 'brand', f)))));
  /* O aviso harmonizado da garantia legal, nos ficheiros oficiais da Comissão
     (SVG a cores e o PDF A4), para a página /legal/guarantee/. Não são
     obra-de-arte da loja e por isso não vivem em assets/brand. */
  cpSync(join(ROOT, 'assets', 'legal'), join(OUT, 'assets', 'legal'), { recursive: true });
  /* As notas que vivem ao lado da obra-de-arte não são conteúdo do site.
     Apagam-se DEPOIS de copiar, uma a uma e pelo nome, e não com um filtro no
     `cpSync`: um filtro que recusa uma pasta deita fora a subárvore toda em
     silêncio, o que já custou caro noutro projecto. */
  for (const nota of ['assets/pay/LEIA.md', 'assets/legal/LEIA.md']) {
    rmSync(join(OUT, nota), { force: true });
  }

  /* AS FRASES DO shop.js, UMA FICHEIRO POR LÍNGUA. O shop.js é um só para o
     site todo; o que ele escreve no ecrã vem de window.TEXTOS, que este
     ficheiro enche antes dele. Sai de src/i18n/<língua>/js.json, com a origem
     por baixo para o que ainda não estiver traduzido. */
  const jsOrigem = join(ROOT, 'src', 'i18n', ORIGEM, 'js.json');
  for (const l of LINGUAS) {
    const f = join(ROOT, 'src', 'i18n', l, 'js.json');
    if (!existsSync(f) && !existsSync(jsOrigem)) continue;
    const ler = (x) => (existsSync(x) ? JSON.parse(readFileSync(x, 'utf8')) : {});
    const junto = Object.fromEntries(Object.entries({ ...ler(jsOrigem), ...ler(f) })
      .filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, typeof v === 'object' && v ? v.t : v]));
    const corpo = `window.TEXTOS=${JSON.stringify(junto)};\n`;
    ASSET.textos[l] = `textos.${l}.${digest(corpo)}.js`;
    writeFileSync(join(OUT, 'assets', ASSET.textos[l]), corpo);
  }

  if (existsSync(join(HERE, 'js', 'shop.js'))) {
    const API = (process.env.API_URL || '').replace(/\/$/, '');
    const { vivas, mudadas } = lerSeparadores(CONTENT);
    const MAPA_ANTIGOS = JSON.stringify(fragmentosAntigos(REDIRECTS, vivas, mudadas));
    const js = readFileSync(join(HERE, 'js', 'shop.js'), 'utf8')
      .replace("const BASE = '';", `const BASE = '${BASE}';`)
      .replace("const API = '';", `const API = '${API}';`)
      /* OS FRAGMENTOS ANTIGOS, tirados da MESMA tabela dos reencaminhamentos.
         Um /cathelier/pieces/#home partilhado no WhatsApp antes de 25 set 2026
         abria a lista inteira sem aviso, porque o filtro «home» deixou de
         existir. O mapa é derivado de REDIRECTS -- de cada `from` cujo slug
         não é o do `to` -- e não escrito à mão segunda vez: uma lista só.
         Juntam-se-lhe os separadores que a dona apagou no painel (o #natal
         de um separador apagado leva ao que ficou com as peças dele), e cada
         destino segue as mudanças até um separador que se veja
         (src/lib/ocasioes.mjs). */
      .replace('const FRAGMENTOS_ANTIGOS = {};', `const FRAGMENTOS_ANTIGOS = ${MAPA_ANTIGOS};`);
    /* Um replace que não encontra a linha não dá erro nenhum: devolve o texto
       como estava, e os links antigos voltam a abrir a lista inteira sem
       ninguém saber. Como o BASE, falha alto. */
    if (MAPA_ANTIGOS !== '{}' && !js.includes(`const FRAGMENTOS_ANTIGOS = ${MAPA_ANTIGOS};`)) {
      throw new Error('shop.js has no FRAGMENTOS_ANTIGOS line to fill in — old #home and #fathers-day links would open the whole list');
    }
    ASSET.js = `shop.${digest(js)}.js`;
    if (BASE && !js.includes(`const BASE = '${BASE}'`)) {
      throw new Error('shop.js has no BASE line to fill in — every fetch in it would miss the prefix');
    }
    writeFileSync(join(OUT, 'assets', ASSET.js), js);
  }
  /* O SITE VIVE NA CLOUDFLARE desde 26 set 2026 (wrangler.jsonc). O public/CNAME
     era o que dizia ao GitHub Pages em que domínio servir; já não se escreve
     (ficava publicado como lixo). O endereço continua a ler-se de ROOT/CNAME. */
  /* O que a Cloudflare NÃO publica quando serve esta pasta: a bateria de
     browser, que se copia para aqui só para correr. */
  writeFileSync(join(OUT, '.assetsignore'), '_battery.js\n_drive.html\n.DS_Store\n');
  /* OS CABEÇALHOS QUE A CLOUDFLARE JUNTA (public/_headers, que ela lê e não
     serve — developers.cloudflare.com/workers/static-assets/headers/).
     · Os ficheiros com o resumo do conteúdo no nome não mudam nunca: um ano,
       immutable. Sem isto saíam com max-age=0 e cada página voltava a
       perguntar pela folha de estilo (que bloqueia a pintura) — 19 pedidos
       condicionais por navegação, medidos a 26 set 2026. O
       catalogue-current.txt e o HTML NÃO entram (têm de revalidar sempre:
       são eles que dizem qual é o resumo actual).
     · As tipografias não têm resumo no nome: um dia.
     · Em tudo: sem adivinhar tipos, e nenhum site de fora mete estas páginas
       num iframe (o 'self' deixa a bateria, que as abre na mesma origem).
     Duas regras que apanhem o mesmo ficheiro JUNTAM os valores: por isso a
     de /* não leva Cache-Control. */
  const imutavel = 'Cache-Control: public, max-age=31536000, immutable';
  /* AS MORADAS QUE MUDARAM (src/lib/redirects.mjs, MORADAS_MUDADAS): 301 a
     sério, pela Cloudflare, em todas as línguas e com e sem a barra do fim. */
  writeFileSync(join(OUT, '_redirects'), MORADAS_MUDADAS.flatMap(({ de, para }) => LINGUAS.flatMap((l) => {
    const p = l === linguaDaRaiz() ? '' : `/${l}`;
    return [`${p}${de} ${p}${para} 301`, `${p}${de.replace(/\/$/, '')} ${p}${para} 301`];
  })).join('\n') + '\n');
  writeFileSync(join(OUT, '_headers'), [
    '/assets/styles.*.css', `  ${imutavel}`,
    '/assets/shop.*.js', `  ${imutavel}`,
    '/assets/textos.*.js', `  ${imutavel}`,
    '/data/catalogue.*.json', `  ${imutavel}`,
    '/assets/fonts/*', '  Cache-Control: public, max-age=86400',
    '/*', '  X-Content-Type-Options: nosniff', '  X-Frame-Options: SAMEORIGIN',
    "  Content-Security-Policy: frame-ancestors 'self'",
    /* COM A LOJA ABERTA, HSTS: o browser passa a ir sempre por HTTPS, mesmo
       quando alguém escreve o endereço sem ele. Curto no início (um dia), como
       se recomenda: se alguma coisa do domínio precisar de HTTP, não fica
       presa durante meses. Sobe-se depois de umas semanas sem problemas. */
    ...(PREVIEW ? [] : ['  Strict-Transport-Security: max-age=86400']),
    '',
  ].join('\n'));
}

/* --- the catalogue the Worker prices against -----------------------------
   Named by the hash of its own contents and therefore immutable, with a
   pointer file beside it. The browser is never trusted with a price: the
   basket carries ids and quantities, and the Worker reprices from this. */
/* O ARTIGO DE PROVA, que existe só aqui.
 *
 * Para confirmar que um pagamento verdadeiro percorre a cadeia toda é preciso
 * comprar alguma coisa -- e expor um produto de um euro à loja é convidar
 * alguém a comprá-lo. Este entra APENAS no catálogo que o Worker usa para
 * calcular preços; nenhum gerador de páginas lhe toca, por isso não há listagem
 * nem ficha nem mapa do site onde ele possa aparecer. Quem o quiser comprar tem
 * de saber o nome dele de cor.
 *
 * O prefixo `zz-` é a convenção: o Worker deixa passar uma encomenda feita SÓ
 * de artigos `zz-` mesmo com a loja fechada, e é isso que permite ensaiar um
 * pagamento sem abrir as portas a ninguém.
 *
 * Fica. Custa uma linha no JSON, não aparece em lado nenhum, e serve outra vez
 * no dia em que se mexer nos pagamentos. */
const ARTIGO_DE_PROVA = ['zz-prova', {
  brand: 'ithos',
  name: 'Internal payment test — not for sale',
  price: 1,
  made: 'in_stock',
  photo: '',
  options: [],
}];

function catalogueFile(nomesNasLinguas = {}) {
  const body = {
    ...(Object.keys(nomesNasLinguas).length ? { i18n: nomesNasLinguas } : {}),
    preview: PREVIEW || !shop.open,
    /* Vendas em pausa (o painel, «Vendas online»): o shop.js diz até quando. */
    ...(!PREVIEW && !shop.open ? { pausa: { ate: /^\d{4}-\d{2}-\d{2}$/.test(shop.pausa?.ate ?? '') ? shop.pausa.ate : null } } : {}),
    currency: 'EUR',
    lead: { inStockDays: shop.lead.inStockDays, toOrderWeeks: shop.lead.toOrderWeeks },
    /* AS PRATELEIRAS DO STOCK, com o nome que a dona reconhece. Os números não
       estão aqui -- este ficheiro é público, e a dona quer que só os
       revendedores os vejam. Vivem no Worker; aqui diz-se só QUE prateleiras
       existem, para o Worker recusar um nome mal escrito quando ela acerta. */
    stock: { skus: prateleiras(lamps) },
    shipping,
    /* QUEM VENDE VIAJA COM O CATÁLOGO, para os emails não o escreverem à mão.
     * O Worker escreve duas mensagens por encomenda -- a folha de trabalho e a
     * confirmação do artigo 6.º do DL 24/2014 -- e ambas têm de identificar o
     * vendedor, dizer o prazo de livre resolução e apontar para a entidade de
     * resolução de litígios. Se esses valores forem escritos no Worker, o dia
     * em que a morada fiscal ou o CNIACC mudarem no site deixa os emails a
     * mentir, sem um erro em lado nenhum -- foi exactamente o que aconteceu
     * com a morada antiga do CNIACC, publicada durante meses.
     * Vai daqui, de content/settings/, que é o único sítio onde se edita. */
    /* O prazo da referência viaja com o catálogo pela mesma razão que o
       vendedor: é o Worker que o manda para a ifthenpay ao gerar a referência,
       e é a página de agradecimento que o escreve ao comprador. Dois sítios a
       dizer o mesmo número, e um único ficheiro a decidi-lo. */
    payment: { referenceDays: shop.payment.referenceDays },
    seller: {
      legalName: identity.legalName,
      tradingName: identity.tradingName,
      taxNumber: identity.taxNumber,
      email: identity.email,
      phone: identity.phoneText || identity.phone,
      address: [identity.street, [identity.postcode, identity.town].filter(Boolean).join(' '), identity.country].filter(Boolean),
      complaintsBook: identity.complaintsBook,
      adr: identity.adr,
      coolingOffDays: shop.returns.coolingOffDays,
      warrantyYears: shop.returns.warrantyYears,
    },
    /* The options travel WHOLE, as an array, and not flattened to a price map.
     * The Worker has to do three things with them and only the full shape
     * allows all three: refuse a value the catalogue never offered, price the
     * one it did, and know which of them PERSONALISE — because an order
     * carrying an engraved name loses the right to cancel, and that is a legal
     * fact the shop has to be able to state on the invoice. */
    /* O artigo de prova vai em ÚLTIMO, e isso não é arrumação.
       Posto em primeiro, passou a ser «o primeiro produto do catálogo» -- e
       sete testes que compram o primeiro produto passaram a comprá-lo,
       atravessando o travão da loja fechada que é exactamente o que eles
       existem para verificar. Uma peça de andaime não pode mudar o que os
       testes vêem primeiro. */
    products: Object.fromEntries([...[...lamps, ...pieces].map((p) => [p.slug, {
      brand: lamps.includes(p) ? 'ithos' : 'cathelier',
      name: p.name,
      price: p.price,
      made: p.made || 'to_order',
      /* Os preços por quantidade (src/lib/quantidades.mjs): o Worker cobra
         por eles, e o cesto mostra-os. */
      ...(escaloes(p).length ? { quantityPrices: escaloes(p).map((t) => ({ from: t.from, price: t.price })) } : {}),
      /* Só os candeeiros têm stock. As peças da cathelier são sempre feitas
         por encomenda, e não levam o campo. */
      ...(lamps.includes(p) ? { stock: stockDe(p) } : {}),
      photo: p.photoFolder && p.cover
        ? `${lamps.includes(p) ? 'ithos' : 'cathelier'}/${p.photoFolder}/${p.cover}` : '',
      options: (p.options || []).map((o) => ({ ...(o.type === 'text'
        ? { id: o.id, name: o.name, type: 'text', required: !!o.required,
            personalises: !!o.personalises, max: o.max || 40, extra: o.extra || 0 }
        /* Uma fotografia do comprador (o Worker guarda-a: src/fotografias.js).
           Personaliza sempre. */
        : o.type === 'photo'
          ? { id: o.id, name: o.name, type: 'photo', required: !!o.required, personalises: true, extra: o.extra || 0 }
        : { id: o.id, name: o.name, type: 'choice', required: !!o.required,
            personalises: !!o.personalises,
            /* `available` travels. Without it the shop could refuse a choice in
               the browser and accept it at the till: the Worker prices from
               THIS file and knows nothing the file does not say. A disabled
               radio is a courtesy to the reader, never a control. */
            values: o.values.map((v) => ({
              id: v.id, name: v.name, extra: v.extra || 0,
              ...(v.available === false ? { available: false } : {}),
              /* UM CONJUNTO (`pieces`, 21 nov 2026): quantas peças leva esta
                 escolha -- «O conjunto dos 12» são 12. Conta como 12 peças nos
                 portes das encomendas pequenas, e o desconto de revendedor
                 vale também para o que o conjunto soma ao preço (o Worker,
                 catalogue.js, e o cesto, shop.js). */
              ...(Number.isInteger(v.pieces) && v.pieces >= 2 ? { pieces: v.pieces } : {}),
            })) }),
        /* Um campo condicional diz de que escolha depende: o Worker exige-o
           ou ignora-o pela mesma regra (catalogue.js, condicaoCumprida). */
        ...(o.onlyWith ? { onlyWith: { option: String(o.onlyWith.option), values: (o.onlyWith.values || []).map(String) } } : {}) })),
    }]), ARTIGO_DE_PROVA]),
  };
  const json = JSON.stringify(body);
  const hash = createHash('sha256').update(json).digest('hex').slice(0, 12);
  mkdirSync(join(OUT, 'data'), { recursive: true });
  writeFileSync(join(OUT, 'data', `catalogue.${hash}.json`), json);
  writeFileSync(join(OUT, 'data', 'catalogue-current.txt'), hash + '\n');
  return { hash, count: Object.keys(body.products).length };
}


/* O QUE O GOOGLE MOSTRA NO SEPARADOR COMPRAS (o Renato, 28 out 2026: «podes
   mostrar os produtos no separador do Google»). As fichas de comerciante (os
   dados estruturados de cada produto) e a lista que o Merchant Center vai
   buscar (/feeds/google.xml) dizem o mesmo que a ficha:
   · o preço é o que a ficha mostra ao abrir -- a escolha mais barata que se
     pode comprar (fromPrice), a mesma que vem marcada;
   · «InStock»: tudo se pode encomendar já. Era «MadeToOrder», que o Google
     não aceita nas fichas de comerciante, e só 4 produtos lhe serviam; quanto
     demora diz-se no envio (os dias de preparação, na lista) e na ficha. Com
     as vendas em pausa, «OutOfStock»;
   · devoluções: a política da marca (os dias de desistência, pelo correio),
     e uma peça cuja personalização é obrigatória não tem devolução (as
     condições do site). Quem paga o envio de volta as condições não dizem,
     e por isso também não se diz aqui. */
const disponivel = () => (shop.open === false ? 'OutOfStock' : 'InStock');
const precoAoAbrir = (p) => ithos.fromPrice(p).low;
const semDevolucao = (p) => (p.options ?? []).some((o) => o.personalises && o.required);
const nomeDaMarca = (marca) => (marca === 'ithos' ? 'Ithos' : 'Cathelier');
function fotosDoProduto(marca, p, max = 6) {
  if (!p.photoFolder || !p.cover) return [];
  return [p.cover, ...(p.photos ?? []).filter((n) => n !== p.cover)].slice(0, max)
    .map((n) => `${SITE}/media/${marca}/${p.photoFolder}/${n}-${Math.max(...cardWidths(`${marca}/${p.photoFolder}`, n))}.webp`);
}
const politicaDeDevolucao = () => ({
  '@type': 'MerchantReturnPolicy', applicableCountry: 'PT',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: Number(shop.returns?.coolingOffDays) || 14,
  returnMethod: 'https://schema.org/ReturnByMail',
});
function produtoParaOGoogle(marca, p, { nome, url }) {
  const fotos = fotosDoProduto(marca, p);
  return {
    '@context': 'https://schema.org', '@type': 'Product',
    name: nome, description: p.summary, sku: p.slug,
    ...(fotos.length ? { image: fotos } : {}),
    brand: { '@type': 'Brand', name: nomeDaMarca(marca) },
    offers: {
      '@type': 'Offer', price: precoAoAbrir(p).toFixed(2), priceCurrency: 'EUR',
      availability: `https://schema.org/${disponivel()}`, itemCondition: 'https://schema.org/NewCondition', url,
      ...(semDevolucao(p) ? { hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'PT', returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted' } } : {}),
    },
  };
}

/* A LISTA PARA O MERCHANT CENTER (RSS 2.0 com o espaço g: do Google), só na
   língua de origem: os mesmos produtos, preços e fotografias das fichas. Os
   portes ficam no Merchant Center, por loja (`shipping_label`), porque as
   campanhas de portes grátis contam a encomenda e não o artigo. Os dias de
   preparação: num candeeiro, do mais rápido (em stock) ao mais lento (feito
   por encomenda); numa peça da cathelier, que está sempre em stock (22 nov
   2026), só os dias do stock. */
function escreverListaParaOGoogle() {
  const x = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const texto = (p) => [p.summary, String(p.text ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim()]
    .filter(Boolean).join(' — ').slice(0, 4900);
  const lead = shop.lead ?? {};
  const minDias = Array.isArray(lead.inStockDays) ? lead.inStockDays[0] : Number(lead.inStockDays) || 3;
  const maxEmStock = Array.isArray(lead.inStockDays) ? lead.inStockDays[1] : Number(lead.inStockDays) || 5;
  const maxDias = (marca) => (marca === 'cathelier' ? maxEmStock
    : Array.isArray(lead.toOrderWeeks) ? lead.toOrderWeeks[1] * 5 : 20);
  const item = (marca, p, nomeDado, caminho, tipo) => {
    /* O nome como o Google o mostra: sem espaços nas pontas (um «Carro »
       gravado no painel dava «Carro , em madeira» no separador Compras). */
    const nome = String(nomeDado ?? '').replace(/\s+/g, ' ').trim();
    const fotos = fotosDoProduto(marca, p, 11);
    const preco = precoAoAbrir(p);
    if (!fotos.length || !(preco > 0)) return '';
    return ['    <item>',
      `      <g:id>${x(`${marca}-${p.slug}`)}</g:id>`,
      `      <g:title>${x(nome)}</g:title>`,
      `      <g:description>${x(texto(p))}</g:description>`,
      `      <g:link>${x(`${SITE}${caminho}`)}</g:link>`,
      `      <g:image_link>${x(fotos[0])}</g:image_link>`,
      ...fotos.slice(1).map((f) => `      <g:additional_image_link>${x(f)}</g:additional_image_link>`),
      `      <g:availability>${disponivel() === 'InStock' ? 'in_stock' : 'out_of_stock'}</g:availability>`,
      `      <g:price>${preco.toFixed(2)} EUR</g:price>`,
      `      <g:brand>${x(nomeDaMarca(marca))}</g:brand>`,
      '      <g:condition>new</g:condition>',
      '      <g:identifier_exists>no</g:identifier_exists>',
      `      <g:product_type>${x(tipo)}</g:product_type>`,
      `      <g:shipping_label>${marca}</g:shipping_label>`,
      `      <g:min_handling_time>${minDias}</g:min_handling_time>`,
      `      <g:max_handling_time>${maxDias(marca)}</g:max_handling_time>`,
      '    </item>'].join('\n');
  };
  const itens = [
    ...lamps.map((p) => item('ithos', p, t('build.candeeiro.nomeProduto', { nome: p.name }), `/lamps/${p.slug}/`, 'Candeeiros de presença')),
    ...pieces.map((p) => item('cathelier', p, p.name, `/cathelier/pieces/${p.slug}/`, 'Peças personalizadas')),
  ].filter(Boolean);
  mkdirSync(join(OUT, 'feeds'), { recursive: true });
  writeFileSync(join(OUT, 'feeds', 'google.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Ithos e Cathelier</title>
    <link>${SITE}/</link>
    <description>Candeeiros de presença ithos e peças personalizadas cathelier, feitos à mão em Castelo Branco.</description>
${itens.join('\n')}
  </channel>
</rss>
`);
  return itens.length;
}

function buildIthos() {
  write('/', page({
    ...shellArgs, brand: 'ithos', path: '/',
    title: t('build.inicio.titulo'),
    description: t('build.inicio.descricao', { n: lamps.length }),
    /* A ENTRADA LEVA AS DUAS MARCAS. É a morada que se partilha quando se
       partilha «o site» (ithos-cathelier.pt), e o domínio é das duas. */
    partilha: 'ithos-cathelier',
    cover: true,
    body: ithos.home({ products: lamps, identity, cover: covers.ithos, coverArt: coverArt('ithos'), dona }),
    /* QUEM PESQUISA «ITHOS» (o Renato, 22 out 2026: «só aparece se as pessoas
       escreverem ithos cathelier»). O WebSite dá ao Google o nome do site
       (o que aparece por cima do resultado, em vez de «ithos-cathelier.pt»),
       e a Organization diz que «ithos» é esta loja, com o logótipo e as redes
       que já a mostram (sameAs). */
    schema: [{
      '@context': 'https://schema.org', '@type': 'WebSite',
      name: 'Ithos', alternateName: ['ithos', 'Ithos Cathelier', 'ithos-cathelier.pt'],
      url: `${SITE}/`, inLanguage: LOCALE[lingua()],
    }, {
      '@context': 'https://schema.org', '@type': 'Organization',
      name: 'Ithos', alternateName: ['ithos', 'ithos woodenlamp'],
      url: prefixoDe() ? `${SITE}${prefixoDe()}/` : `${SITE}/`, logo: `${SITE}/assets/ithos-wordmark.svg`,
      email: identity.email, telephone: identity.phone,
      sameAs: [identity.instagramIthos, identity.facebookIthos].filter(Boolean),
      address: { '@type': 'PostalAddress', addressLocality: identity.town, addressCountry: 'PT' },
      hasMerchantReturnPolicy: politicaDeDevolucao(),
    }],
  }));

  write('/lamps/', page({
    ...shellArgs, brand: 'ithos', path: '/lamps/',
    title: t('build.candeeiros.titulo', { n: lamps.length }),
    description: t('build.candeeiros.descricao', { n: lamps.length }),
    crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: t('build.migalha.candeeiros') }],
    body: ithos.catalogue({ products: lamps }),
  }));

  for (const p of lamps) {
    /* As imagens para o Google (os dados estruturados) são as MAIORES versões
       que existem -- não um -1000 fixo: a coruja (540 px) nunca o teve, e a
       página apontava para um ficheiro que dava 404 (fotosDoProduto). A das
       redes (og:image) é o cartão da ficha, com o logótipo: ver
       cartaoDoProduto(). */
    write(`/lamps/${p.slug}/`, page({
      ...shellArgs, brand: 'ithos', path: `/lamps/${p.slug}/`,
      title: t('build.candeeiro.titulo', { nome: p.name }),
      description: p.summary,
      partilha: cartaoDoProduto('ithos', p),
      crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: t('build.migalha.candeeiros'), href: '/lamps/' }, { name: p.name }],
      body: ithos.product({ p, all: lamps, shop, identity, shipping }),
      schema: [produtoParaOGoogle('ithos', p, { nome: t('build.candeeiro.nomeProduto', { nome: p.name }), url: `${SITE}${morada(`/lamps/${p.slug}/`)}` })],
    }));
  }
}

function buildCathelier() {
  write('/cathelier/', page({
    ...shellArgs, brand: 'cathelier', path: '/cathelier/',
    title: t('build.cathelier.titulo'),
    description: t('build.cathelier.descricao', { n: pieces.length, m: occasions.length }),
    cover: true,
    body: cath.home({ occasions, pieces, cover: covers.cathelier, coverArt: coverArt('cathelier'), dona }),
    schema: [{
      '@context': 'https://schema.org', '@type': 'Organization',
      name: 'Cathelier', alternateName: ['cathelier'],
      url: `${SITE}${prefixoDe()}/cathelier/`, logo: `${SITE}/assets/cathelier.svg`,
      email: identity.email, telephone: identity.phone,
      sameAs: [identity.instagramCathelier].filter(Boolean),
      address: { '@type': 'PostalAddress', addressLocality: identity.town, addressCountry: 'PT' },
      hasMerchantReturnPolicy: politicaDeDevolucao(),
    }],
  }));

  /* E NO LUGAR DELAS, DEZ SINAIS DE TRÂNSITO.
     As moradas estiveram no ar, e quem as tenha guardado merece chegar ao
     sítio para onde o conteúdo foi em vez de bater num 404 (no GitHub Pages
     era pior: havia UM 404 só, o da raiz, vestido de ithos; na Cloudflare já
     há o /cathelier/404.html, mas um 404 continua a não ser o conteúdo).
     A lista está em src/lib/redirects.mjs e é história, não conteúdo. */
  /* Só na raiz: são moradas que existiram, e existiram antes de haver línguas. */
  /* O DESTINO DE HOJE, e não o de quando a lista foi escrita: o separador
     para onde um stub apontava pode ter sido apagado (vai-se para o que ficou
     com as peças dele) ou escondido (vai-se para a lista completa). Ver
     src/lib/ocasioes.mjs; o check-output faz a mesma conta. */
  const { vivas, mudadas } = lerSeparadores(CONTENT);
  for (const r of lingua() === linguaDaRaiz() ? REDIRECTS : []) {
    const to = destinoDe(r.to, vivas, mudadas);
    const o = occasions.find((x) => x.slug === to.split('#')[1]);
    write(r.from, redirectStub({ to, name: o ? o.name : null }),
      { sitemap: false, stub: true });
  }

  /* AS DEZ PAGINAS DE OCASIAO DEIXARAM DE SE ESCREVER.
     Cada uma listava `pieces` filtradas por `o.slug` -- exactamente o mesmo
     predicado que o filtro de /cathelier/pieces/ aplica no browser, com as
     mesmas contagens. Eram uma segunda morada para a mesma lista: duplicavam
     o conteudo aos olhos de quem indexa e obrigavam quem visita a escolher
     entre duas formas de fazer a mesma coisa. Os circulos da home levam agora
     a /cathelier/pieces/#<slug>, e o sitemap, os canonicals e as migalhas
     seguem sozinhos porque saem todos de `written`. */

  write('/cathelier/pieces/', page({
    ...shellArgs, brand: 'cathelier', path: '/cathelier/pieces/',
    title: t('build.pecas.titulo', { n: pieces.length }),
    description: t('build.pecas.descricao', { n: pieces.length }),
    crumbs: [{ name: 'cathelier', href: '/cathelier/' }, { name: t('build.migalha.todasPecas') }],
    body: cath.all({ pieces, occasions }),
  }));

  for (const p of pieces) {
    write(`/cathelier/pieces/${p.slug}/`, page({
      ...shellArgs, brand: 'cathelier', path: `/cathelier/pieces/${p.slug}/`,
      title: t('build.peca.titulo', { nome: p.name }),
      description: p.summary,
      crumbs: [{ name: 'cathelier', href: '/cathelier/' },
               { name: t('build.migalha.todasPecas'), href: '/cathelier/pieces/' }, { name: p.name }],
      body: cath.piece({ p, all: pieces, shop, occasions, identity }),
      partilha: cartaoDoProduto('cathelier', p),
      /* The 41 cathelier pieces emitted no structured data at all while the 26
         lamps did. Same shop, same basket, same law — and to a search engine
         only half of it was a shop. Availability as for the lamps (see
         produtoParaOGoogle); since 22 Nov 2026 the pieces are always in stock. */
      schema: [produtoParaOGoogle('cathelier', p, { nome: p.name, url: `${SITE}${morada(`/cathelier/pieces/${p.slug}/`)}` })],
    }));
  }
}

/* --- the pages both shops share ------------------------------------------ */

const readPage = (f) => {
  const origem = readFileSync(join(CONTENT, 'pages', f), 'utf8');
  if (lingua() === ORIGEM) return origem;
  const tr = join(CONTENT, 'i18n', lingua(), 'pages', f);
  const lida = existsSync(tr) ? lerPaginaTraduzida(readFileSync(tr, 'utf8')) : null;
  const c = (faltasDeTraducao[lingua()] ??= { desactualizados: 0, emFalta: 0, invalidos: [] });
  if (!lida) { c.emFalta++; return origem; }
  /* Como nos campos: uma página traduzida com outras ligações ou outros
     títulos que a original não entra, e fica a original. */
  const porque = validar(origem, lida.texto, { pagina: true });
  if (porque) { c.emFalta++; c.invalidos.push(`pages/${f}: ${porque}`); return origem; }
  if (lida.h !== resumir(origem)) c.desactualizados++;
  return lida.texto;
};

function prose(path, file, { brand = 'ithos', title, description, crumbs, both = false, bloco = '', fora = true }) {
  /* render() e não markdown(fill()): as peças da legal-comum ({{RAL}},
     {{DESTINATARIOS}}…) são HTML feito e entram depois do Markdown. */
  const html = pages.comBloco(pages.render(readPage(file), MARKERS), bloco);
  /* UMA PÁGINA DA CATHELIER FICA NA CATHELIER, também nas ligações que a dona
     escreve no texto. Quem escreve «[garantia legal](/legal/guarantee/)» na
     página de cuidados da cathelier escreve a morada que conhece -- e sem isto
     o leitor saltava para a cópia vestida de ithos a meio de uma frase. É o
     mesmo que o mirror() faz à cópia de uma página partilhada. */
  const body = pages.prosePage(brand === 'cathelier' ? dressBody(html) : html);
  if (both) { mirror(path, { title, description, crumbs, body, fora }); return; }
  write(path, page({
    ...shellArgs, brand, path, title, description, crumbs,
    noindex: false, foraDoGoogle: fora, body,
  }), { sitemap: !fora });
}

/* Writes a shared page TWICE: at its own address wearing ithos, and under
   /cathelier/ wearing cathelier. Same body, same title, same description --
   the copy differs only in the navbar, the menu and the footer, which is what
   was asked for. The copy's canonical points home, it carries no structured
   data and it is not in the sitemap, so the two are never in competition. */
/** Rewrite every link to a shared page so it stays inside cathelier. Exact
 *  paths only, with an optional fragment -- never a prefix match, or
 *  /legal/terms-of-hire/ would be caught by /legal/terms/. */
function dressBody(html) {
  let out = String(html);
  for (const m of MIRRORED) {
    out = out.replace(new RegExp(`href="${m}(#[^"]*)?"`, 'g'), (_, hash) => `href="/cathelier${m}${hash || ''}"`);
  }
  /* Os cuidados não são uma página espelhada: cada marca tem a sua. Numa cópia
     da cathelier (as perguntas frequentes dos contactos, por exemplo), a
     ligação vai para a da cathelier e não para o manual dos candeeiros. */
  out = out.replace(/href="\/care-and-safety\/(#[^"]*)?"/g, (_, hash) => `href="/cathelier/care-and-safety/${hash || ''}"`);
  return out;
}

function mirror(path, { title, description, crumbs, body, schema = [], noindex = false, fora = false }) {
  const common = { ...shellArgs, path, title, description, body, noindex, foraDoGoogle: fora };
  /* A cópia ithos é a canónica das DUAS lojas (o og:url da cópia cathelier
     aponta para ela, e o Facebook e o Messenger vão buscar a imagem à morada
     do og:url): leva o cartão das duas marcas. A cópia cathelier leva o seu,
     que é o que o WhatsApp mostra -- ele lê a página que recebe. */
  write(path, page({ ...common, brand: 'ithos', crumbs, schema, partilha: 'ithos-cathelier' }),
    { sitemap: !noindex && !fora });
  write(`/cathelier${path}`, page({
    ...common, brand: 'cathelier', path: `/cathelier${path}`, canonicalPath: path,
    /* And the links INSIDE the words, not just the ones in the frame. The
       cancellation page points at the cancellation form, the delivery page
       points back at the cancellation page, and the FAQ answers point at three
       more -- every one of them a trapdoor out of cathelier and into the ithos
       wordmark, in the middle of a sentence. The body is rendered once and
       dressed here, before the address prefix is applied, because that is the
       one place that knows which shop this copy belongs to. */
    body: dressBody(body),
    /* The trail starts in the shop the reader is standing in. */
    crumbs: crumbs && [{ name: 'cathelier', href: '/cathelier/' }, ...crumbs.slice(1)],
  }), { sitemap: false });
}

function buildShared() {
  /* «SOBRE NÓS» E OS CONTACTOS VOLTAM AO GOOGLE (o Renato, 22 out 2026, a
     ver os sitelinks da roomGAGA: «Sobre nós» e «Contactos» são os que o
     Google mostra por baixo da marca). As políticas e os cuidados continuam
     fora. */
  prose('/about/', 'about.md', { fora: false, title: t('build.oficina.titulo'), crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: t('build.migalha.oficina') }],
    description: t('build.oficina.descricao'),
    bloco: `<div class="frame oficina__foto"${enquadramentoDaDona.sobre}>${picture({ dir: 'ithos/oficina', name: fotosDaDona.sobre, alt: dona?.textos?.fotoSobre || t('build.oficina.foto'), sizes: '(min-width: 40rem) 22rem, 100vw' })}</div>` });

  prose('/cathelier/about/', 'cathelier/about.md', { brand: 'cathelier', fora: false,
    title: t('build.oficinaCath.titulo'), crumbs: [{ name: 'cathelier', href: '/cathelier/' }, { name: t('build.migalha.oficina') }],
    description: t('build.oficinaCath.descricao') });

  prose('/care-and-safety/', 'care-and-safety.md', { title: t('build.cuidados.titulo'),
    crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: t('build.migalha.cuidados') }],
    description: t('build.cuidados.descricao') });

  /* A PÁGINA DE CUIDADOS DA CATHELIER É OUTRA PÁGINA, e não uma cópia da de
     cima vestida de cathelier: aquela é o manual dos candeeiros (pilhas AA, o
     cabo fora do berço, o pinho maciço), e vestida da outra marca passava a ser
     a única página de segurança que o leitor das peças via -- sobre um produto
     sem electricidade nenhuma. Os avisos vêm dos dados (shop.json e o ficheiro
     de cada peça), pelos marcadores {{SAFETY_LIST_CATHELIER}} e
     {{SAFETY_BY_PIECE}}. */
  prose('/cathelier/care-and-safety/', 'cathelier/care-and-safety.md', { brand: 'cathelier',
    title: t('build.cuidadosCath.titulo'),
    crumbs: [{ name: 'cathelier', href: '/cathelier/' }, { name: t('build.migalha.cuidados') }],
    description: t('build.cuidadosCath.descricao') });

  /* Os blocos que não podem ser texto da dona: o botão da função de
     retratação na página do direito de livre resolução, o aviso oficial da
     garantia legal e o formulário de retratação (ver src/lib/pages.mjs). */
  const blocos = {
    cancellation: pages.botaoRetratar(),
    guarantee: pages.avisoGarantia(),
    withdraw: pages.formularioRetratacao(),
  };
  for (const nome of ['terms', 'privacy', 'cancellation', 'returns-form', 'shipping-and-returns', 'identification',
    'guarantee', 'withdraw']) {
    const title = t(`build.legal.${nome}`);
    prose(`/legal/${nome}/`, `legal/${nome}.md`, { both: true, title: `${title} — ${identity.tradingName}`,
      description: t(`build.legal.${nome}.descricao`, { dias: shop.returns.coolingOffDays }), bloco: blocos[nome],
      crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: title }] });
  }

  /* AS CONDIÇÕES DE VENDA EM TEXTO, para o Worker as pôr INTEIRAS no PDF da
     confirmação (DL 7/2004, art. 31.º; DL 24/2014, art. 6.º): o comprador
     guarda os termos tal como estavam no dia da compra, e não uma ligação.
     Um ficheiro por língua, em /data/ (que é o mesmo para todas). */
  const abs = (u) => (/^\//.test(u) ? `${SITE}${morada(u)}` : u);
  mkdirSync(join(OUT, 'data'), { recursive: true });
  writeFileSync(join(OUT, 'data', `condicoes-${lingua()}.txt`),
    pages.textoSimples(readPage('legal/terms.md'), { ...MARKERS, ...pages.markersTexto({ shop, abs }) }, { abs }));

  /* As perguntas, da página que a dona escreve (src/lib/pages.mjs, perguntas). */
  const faq = pages.perguntas(pages.fill(readPage('faq.md'), MARKERS));
  /* As páginas de informação (cuidados, políticas, orçamento) ficam FORA DO
     GOOGLE (prose e mirror com `fora`): no Google as duas lojas, as listas,
     os produtos, «Sobre nós» e os contactos (o Renato, 22 out 2026). */
  mirror('/contact/', {
    title: t('build.contactos.titulo'),
    description: t('build.contactos.descricao'),
    crumbs: [{ name: t('build.migalha.inicio'), href: '/' }, { name: t('build.migalha.contactos') }],
    body: pages.contact({ identity, shop, faq }),
    schema: [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: faq.itens.map(([q, a]) => ({
        '@type': 'Question', name: q,
        acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() },
      })),
    }],
  });

  write('/cathelier/quote/', page({
    ...shellArgs, brand: 'cathelier', path: '/cathelier/quote/',
    title: t('build.orcamento.titulo'),
    description: t('build.orcamento.descricao'),
    crumbs: [{ name: 'cathelier', href: '/cathelier/' }, { name: t('build.migalha.orcamento') }],
    body: pages.quote({ identity }),
    foraDoGoogle: true,
  }), { sitemap: false });

  /* The basket is the worst of them and the one nobody would have listed: its
     icon is in the header AND the drawer of every page, so a cathelier reader
     used to change shop by clicking the most-used control on the site. */
  mirror('/cart/', {
    noindex: true,
    title: t('build.cesto.titulo'),
    description: t('build.cesto.descricao'),
    body: pages.basket({ shipping, shop }),
  });

  mirror('/resellers/', {
    noindex: true,
    title: t('build.revendedores.titulo'),
    description: t('build.revendedores.descricao'),
    body: pages.resellers(),
  });

  for (const [path, chave, body] of [
    ['/pay/', 'pagar', pages.payPage(shop)],
    ['/thank-you/', 'obrigado', pages.thankYou(shop)],
    ['/order-cancelled/', 'cancelada', pages.orderCancelled()],
    ['/email/', 'email', pages.emailPage()],
  ]) {
    const title = t(`build.${chave}.titulo`);
    const description = t(`build.${chave}.descricao`);
    write(path, page({
      ...shellArgs, brand: 'ithos', path, noindex: true, partilha: 'ithos-cathelier',
      title: `${title} — ithos · cathelier`, description, body,
    }), { sitemap: false });
  }

  /* A CLOUDFLARE SERVE O 404.html MAIS PRÓXIMO (not_found_handling: 404-page):
     uma morada perdida em /en/ recebe o /en/404.html, uma em /cathelier/ o
     /cathelier/404.html, com a roupa da cathelier. No GitHub Pages havia UM
     404, o da raiz, e quem se perdia em inglês ou na cathelier via a página
     portuguesa da ithos (e o botão EN dela dava outra vez 404). */
  for (const [marca, onde] of [['ithos', '/404.html'], ['cathelier', '/cathelier/404.html']]) {
    write(onde, page({
      ...shellArgs, brand: marca, path: onde, noindex: true, semMorada: true,
      partilha: marca === 'cathelier' ? 'cathelier' : 'ithos-cathelier',
      title: t(marca === 'cathelier' ? 'build.naoEncontrada.tituloCathelier' : 'build.naoEncontrada.titulo'),
      description: t(marca === 'cathelier' ? 'build.naoEncontrada.descricaoCathelier' : 'build.naoEncontrada.descricao'),
      body: pages.notFound(),
    }), { sitemap: false });
  }
}

/* --- run ------------------------------------------------------------------ */

const media = join(OUT, 'media');
const keepMedia = existsSync(media);
if (keepMedia) cpSync(media, join(ROOT, '.media-cache'), { recursive: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
if (keepMedia) { cpSync(join(ROOT, '.media-cache'), media, { recursive: true }); rmSync(join(ROOT, '.media-cache'), { recursive: true, force: true }); }

assets();
cartoes();
/* UM PASSO POR LÍNGUA. A primeira vai para a raiz; as outras para /<língua>/. */
let produtosNaLista = 0;
for (const l of LINGUAS) {
  prepararLingua(l);
  buildIthos();
  buildCathelier();
  buildShared();
  if (l === ORIGEM) produtosNaLista = escreverListaParaOGoogle();
}
/* O catálogo é UM só, na língua de origem: é dele que o Worker tira preços e
   nomes para os emails. Leva os nomes nas outras línguas para o cesto os
   mostrar na língua de quem compra. */
const nomesNasLinguas = {};
contarFaltas = false;
for (const l of LINGUAS.filter((x) => x !== ORIGEM)) {
  prepararLingua(l);
  nomesNasLinguas[l] = Object.fromEntries([...lamps, ...pieces].map((p) => [p.slug, {
    name: p.name,
    options: Object.fromEntries((p.options || []).map((o) => [o.id, {
      name: o.name, ...(o.values ? { values: Object.fromEntries(o.values.map((v) => [v.id, v.name])) } : {}),
    }])),
  }]));
}
prepararLingua(ORIGEM);
const cat = catalogueFile(nomesNasLinguas);

/* EM PREVIEW o site fica fora dos motores de pesquisa (o noindex continua nas
   páginas) -- mas o «Disallow: /» para toda a gente fechava também a porta ao
   robô que faz as pré-visualizações da Meta: a página dos robôs dela trata o
   robots.txt como a forma de os bloquear, e o facebookexternalhit, sem grupo
   próprio, cai no «*». Sem ele não há pré-visualização no Facebook, no
   Messenger nem no Instagram.
   (developers.facebook.com/documentation/sharing/webmasters/web-crawlers)
   O WhatsApp lê a página a partir do telemóvel de quem envia, com o
   User-Agent «WhatsApp/2.x» (…/business-messaging/whatsapp/link-previews/);
   se respeita o robots.txt não está escrito em lado nenhum, por isso entra
   também pelo nome. Um robô com grupo próprio obedece só ao seu e deixa de ler
   o «*» (RFC 9309, 2.2.1): estes dois entram, os motores de pesquisa não.
   O meta-externalagent NÃO entra: é o robô com que a Meta treina modelos de
   IA, não o das pré-visualizações. */
const ROBOTS_PREVIEW = [
  'User-agent: facebookexternalhit', 'Allow: /', '',
  'User-agent: WhatsApp', 'Allow: /', '',
  'User-agent: *', 'Disallow: /', '',
].join('\n');
writeFileSync(join(OUT, 'robots.txt'),
  PREVIEW ? ROBOTS_PREVIEW : `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
  /* The copies are not in here, and neither is anything noindex. A sitemap
     entry for a page that carries a canonical pointing elsewhere is two
     contradictory signals about the same document; one for a noindex page is
     the same mistake, and this build has been making it since it was written
     (the basket, the thank-you page, the 404 were all listed). */
  + written.filter((w) => w.sitemap).map((w) => `  <url><loc>${SITE}${w.path}</loc></url>`).join('\n') + '\n</urlset>\n');

console.log(`  ${SITE}${PREVIEW ? '   (preview: noindex, no checkout)' : ''}`);
/* CONTAR FICHEIROS NÃO PROVA PÁGINAS, e um stub está ao mesmo nível de uma
   página no disco. Se esta linha somasse os dois, dizia 104 sobre uma loja de
   94 -- que é precisamente a forma como um sinal de trânsito se faz passar
   por destino. Saem separados, aqui e no verificador. */
const stubs = written.filter((w) => w.stub).length;
console.log(`  ${written.length - stubs} pages · ${lamps.length} lamps · ${pieces.length} pieces`
  + (stubs ? ` · ${stubs} redirect stubs (they are not pages)` : ''));
console.log(`  catalogue.${cat.hash}.json (${cat.count} products)`);
console.log(`  feeds/google.xml (${produtosNaLista} products for Google Shopping)`);
/* AS FRASES DO CÓDIGO CONTAM TAMBÉM. Uma frase nova em src/i18n/pt/ sem a
   tradução dela sai em português nas outras línguas -- é o t() que o faz, em
   silêncio --, e o Worker traduz o dicionário como traduz o conteúdo. Contá-las
   aqui é o que diz que estão por traduzir; antes, só o conteúdo contava. */
for (const [l, chaves] of Object.entries(frasesPorTraduzir())) {
  const c = (faltasDeTraducao[l] ??= { desactualizados: 0, emFalta: 0, invalidos: [] });
  c.frases = chaves;
}
for (const [l, c] of Object.entries(faltasDeTraducao)) {
  const frases = c.frases?.length ?? 0;
  if (c.emFalta || frases || c.desactualizados) {
    console.log(`  ${l}: ${c.emFalta + frases} textos por traduzir`
      + (frases ? ` (${c.emFalta} do conteúdo, ${frases} frase${frases > 1 ? 's' : ''} do código)` : '')
      + `, ${c.desactualizados} desactualizados (o Worker trata deles)`);
  }
  if (frases) console.log(`  ${l}: frases do código ainda em ${ORIGEM}: ${c.frases.slice(0, 8).join(', ')}${frases > 8 ? ', …' : ''}`);
  if (c.invalidos?.length) console.log(`  ${l}: ${c.invalidos.length} traduç${c.invalidos.length > 1 ? 'ões recusadas' : 'ão recusada'} (fica o português): ${c.invalidos.slice(0, 5).join('; ')}`);
}
