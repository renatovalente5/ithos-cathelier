#!/usr/bin/env node
/**
 * The guards. They run before the build and they are allowed to kill it.
 *
 * A shop published without the seller's legal identification on it is worse
 * than a shop that does not publish: the first is an offence, the second is a
 * Tuesday. On another project the back office quietly emptied the address
 * field and CI published anyway.
 *
 * With PREVIEW=yes, and only then, the checks that are waiting on the owner
 * become warnings instead of deaths. Everything else still kills.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { avisosProprios } from '../src/lib/avisos.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = join(ROOT, 'content');
const { shapeOf, rungs, CARD_RATIO, webpShape } = await import('../src/lib/photo.mjs');
const PREVIEW = process.env.PREVIEW === 'yes';

const deaths = [];
const esgotados = new Map();
const warnings = [];
const die = (m) => deaths.push(m);
const pending = (m) => (PREVIEW ? warnings.push(m) : deaths.push(m));

const read = (p) => JSON.parse(readFileSync(join(CONTENT, p), 'utf8'));

/* --- who is selling ------------------------------------------------------- */
const identity = read('settings/identity.json');
for (const field of ['legalName', 'taxNumber', 'email', 'phone', 'town', 'country']) {
  if (!identity[field]) die(`identity.json: "${field}" is empty — required by DL 7/2004 art. 10`);
}
for (const field of ['street', 'postcode']) {
  if (!identity[field]) pending(`identity.json: "${field}" is empty — required by DL 7/2004 art. 10`);
}
/* O NOME LEGAL É UM NOME. Apagado letra a letra no painel, sobrava «C» -- não
   vazio, e passava a guarda de cima: o site saía com a vendedora identificada
   por uma letra. Nome e apelido, pelo menos. */
{
  const nome = String(identity.legalName || '').trim();
  if (nome && (nome.split(/\s+/).length < 2 || nome.length < 5)) {
    die(`identity.json: "legalName" is «${nome}» — the seller's full legal name (first name and surname) is required by DL 7/2004 art. 10`);
  }
}

/* --- shipping ------------------------------------------------------------- */
const shipping = read('settings/shipping.json');
if (!shipping.zones?.length) die('shipping.json: no zones');
if (!shipping.active?.length) die('shipping.json: no country is switched on, so nobody can buy');
for (const c of shipping.active) {
  if (!shipping.zones.some((z) => z.countries.includes(c))) {
    die(`shipping.json: "${c}" is on sale but belongs to no zone, so it has no price`);
  }
}

/* A CAMPANHA DE PORTES GRÁTIS, que a dona gere no painel. As datas comparam-se
   como texto AAAA-MM-DD no carrinho e no Worker: noutro formato, «hoje» deixava
   de as poder comparar e a campanha valia ou não valia ao acaso. */
{
  /* Agora uma lista (src/lib/campanhas.mjs): cada uma conferida, e os ids
     únicos -- são eles que ligam a tradução do título à campanha certa. */
  const lista = Array.isArray(shipping.campaigns) ? shipping.campaigns : (shipping.campaign ? [shipping.campaign] : []);
  const ids = new Set();
  for (const [i, c] of lista.entries()) {
    const nome = `campanha ${c?.nome || c?.title ? `«${c.nome || c.title}»` : i + 1}`;
    if (Array.isArray(shipping.campaigns)) {
      if (!/^[a-z0-9-]{1,40}$/.test(String(c?.id ?? ''))) die(`shipping.json: a ${nome} não tem id (letras minúsculas, algarismos e hífenes)`);
      else if (ids.has(c.id)) die(`shipping.json: duas campanhas com o id «${c.id}»`);
      ids.add(c?.id);
    }
    for (const k of ['from', 'to']) {
      if (c?.[k] && !/^\d{4}-\d{2}-\d{2}$/.test(c[k])) die(`shipping.json: ${nome}: ${k} is "${c[k]}" — it has to be AAAA-MM-DD, or the basket and the Worker cannot compare it with today`);
    }
    if (c?.faixa !== undefined && typeof c.faixa !== 'boolean') die(`shipping.json: ${nome}: faixa tem de ser true ou false`);
    if (c?.tipo !== undefined && !['portes', 'aviso'].includes(c.tipo)) die(`shipping.json: ${nome}: tipo «${c.tipo}» — só «portes» ou «aviso»`);
    if (c?.frase !== undefined && (typeof c.frase !== 'string' || c.frase.length > 120)) die(`shipping.json: ${nome}: a frase tem de ser texto até 120 letras`);
    if (c?.nome !== undefined && (typeof c.nome !== 'string' || c.nome.length > 60)) die(`shipping.json: ${nome}: o nome (só do painel) tem de ser texto até 60 letras`);
    if (c?.active && c.tipo === 'aviso' && !String(c.frase ?? '').trim()) warnings.push(`shipping.json: a ${nome} é um aviso ligado sem frase — o site não mostra nada`);
    if (c?.active && c.tipo !== 'aviso' && !(c.freeOver > 0) && c.sempre !== true) warnings.push(`shipping.json: a ${nome} está ligada sem valor — nada fica grátis, e o site não mostra janela nem faixa`);
    if (c?.marca !== undefined && !['ithos', 'cathelier'].includes(c.marca)) die(`shipping.json: ${nome}: a marca é «${c.marca}» — só «ithos», «cathelier» ou nenhuma (as duas)`);
    if (c?.segundos !== undefined && !(Number.isInteger(c.segundos) && c.segundos >= 0 && c.segundos <= 300)) die(`shipping.json: ${nome}: segundos «${c.segundos}» — um número inteiro de 0 a 300`);
    /* O código de um cupão, mostrado na janela com «Copiar» (a promoção de Ano
       Novo, 29 dez 2026): a forma dos códigos do Worker (src/cupoes.js,
       normalizarCodigo), já em maiúsculas. Vai para o HTML de todas as páginas. */
    if (c?.codigo !== undefined && c.codigo !== '' && (typeof c.codigo !== 'string' || !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(c.codigo))) die(`shipping.json: ${nome}: o código «${c.codigo}» — de 3 a 24 letras maiúsculas sem acento, algarismos e hífenes`);
    if (c?.from && c?.to && c.to < c.from) warnings.push(`shipping.json: a ${nome} acaba (${c.to}) antes de começar (${c.from}) — nunca está em vigor`);
  }
}

/* AS ENCOMENDAS PEQUENAS (a Cathia, 20 nov 2026: «2,50 € até 3 peças»; «os
   candeeiros não»; «ilhas igual»). O cesto e o Worker fazem a mesma conta
   (shop.js e catalogue.js, portesDaZona): um valor mal escrito mostrava uns
   portes no cesto e cobrava outros. */
{
  const pq = shipping.encomendasPequenas;
  if (pq !== undefined) {
    if (typeof pq !== 'object' || pq === null || Array.isArray(pq)) die('shipping.json: encomendasPequenas tem de ser um objeto');
    else {
      if (typeof pq.active !== 'boolean') die('shipping.json: encomendasPequenas: active tem de ser true ou false');
      if (!(typeof pq.price === 'number' && pq.price >= 0 && pq.price <= 100)) die(`shipping.json: encomendasPequenas: os portes são «${pq.price}» — um número de 0 a 100`);
      if (!(Number.isInteger(pq.ate) && pq.ate >= 1 && pq.ate <= 50)) die(`shipping.json: encomendasPequenas: «até» é «${pq.ate}» — um número inteiro de peças, de 1 a 50`);
      if (pq.marca !== undefined && !['ithos', 'cathelier'].includes(pq.marca)) die(`shipping.json: encomendasPequenas: a marca é «${pq.marca}» — só «ithos», «cathelier» ou nenhuma (as duas)`);
      if (!Array.isArray(pq.zones) || !pq.zones.length) die('shipping.json: encomendasPequenas: falta a lista das zonas onde vale');
      for (const id of Array.isArray(pq.zones) ? pq.zones : []) {
        const z = shipping.zones.find((x) => x.id === id);
        if (!z) die(`shipping.json: encomendasPequenas: a zona «${id}» não existe em «Envios»`);
        else if (pq.active && pq.price >= z.price) warnings.push(`shipping.json: encomendasPequenas: em «${z.name}» os portes de uma encomenda pequena (${pq.price} €) não ficam mais baratos do que os da zona (${z.price} €)`);
      }
    }
  }
}

/* --- the lead times -------------------------------------------------------- */
/* Two numbers, and every sentence about delivery is made from them
   (src/lib/prazos.mjs, and the Worker's emails). A number that is not one
   would print "within undefined working days" on every lamp. */
{
  const lead = read('settings/shop.json').lead ?? {};
  const d = lead.inStockDays;
  if (!Array.isArray(d) || d.length !== 2 || !d.every((n) => Number.isInteger(n) && n >= 1 && n <= 30) || d[0] > d[1]) {
    die('shop.json: lead.inStockDays must be [fewest, most] working days, like [3, 5]');
  }
  const w = lead.toOrderWeeks;
  if (!Array.isArray(w) || w.length !== 2 || !w.every((n) => Number.isInteger(n) && n >= 1 && n <= 26) || w[0] > w[1]) {
    die('shop.json: lead.toOrderWeeks must be [fewest, most] whole weeks, like [3, 4]');
  }
}

/* THE CATHELIER PIECES NEED SAFETY WARNINGS OF THEIR OWN. The lamp manual
   (safetyIthos) talks about AA cells and a mains cable, and says nothing about
   small parts, magnets or a candle. The GPSR (Reg. (EU) 2023/988, art. 19)
   asks for the warnings in the online offer; the words have to come from the
   owner, so until she writes them this is a warning, not a death. */
{
  const s = read('settings/shop.json');
  if (!Array.isArray(s.safetyCathelier) || !s.safetyCathelier.filter((x) => String(x).trim()).length) {
    pending('shop.json: safetyCathelier is empty — the cathelier pieces show no safety warnings (GPSR art. 19); the owner has to write them');
  }
}

/* --- the products --------------------------------------------------------- */
const seenNames = new Map();

function checkProduct(brand, slug, p) {
  const where = `${brand}/${slug}.json`;
  if (!p.name) die(`${where}: no name`);
  if (typeof p.price !== 'number' || p.price <= 0) die(`${where}: price is not a positive number`);
  if (!p.summary) pending(`${where}: no summary — it is the description search engines show`);

  const name = String(p.name).toLowerCase();
  if (seenNames.has(name)) die(`${where}: same name as ${seenNames.get(name)}`);
  seenNames.set(name, where);

  /* OS VÍDEOS (o painel junta-os): nomes do painel, no máximo seis, e cada um
     com o ficheiro e a capa em public/media/video/<marca>/<pasta>/, abaixo dos
     25 MiB que o site serve por ficheiro. */
  if (p.videos !== undefined) {
    if (!Array.isArray(p.videos) || p.videos.length > 6) die(`${where}: videos tem de ser uma lista de até 6 vídeos`);
    else {
      for (const n of p.videos) {
        if (!/^v[a-z0-9]{4,40}\.(mp4|webm)$/.test(String(n))) { die(`${where}: o vídeo «${n}» não tem um nome do painel`); continue; }
        const base = join(ROOT, 'public', 'media', 'video', brand, String(p.photoFolder), String(n));
        if (!existsSync(base)) { die(`${where}: o vídeo ${n} não está em public/media/video/${brand}/${p.photoFolder}/`); continue; }
        if (statSync(base).size > 24 * 1024 * 1024) die(`${where}: o vídeo ${n} tem mais de 24 MB — o site não o serve`);
        if (!existsSync(base.replace(/\.(mp4|webm)$/, '.jpg'))) die(`${where}: o vídeo ${n} não tem a capa (${String(n).replace(/\.(mp4|webm)$/, '.jpg')})`);
      }
    }
  }
  if (p.videoFirst !== undefined && typeof p.videoFirst !== 'boolean') die(`${where}: videoFirst é sim ou não (true/false)`);
  /* OS PREÇOS POR QUANTIDADE (src/lib/quantidades.mjs): só nas peças da
     cathelier (é lá que a ficha os mostra), a partir de 2 unidades, por
     ordem, e cada escalão mais barato do que o de antes -- um «desconto» que
     sobe o preço era um engano a cobrar mais. */
  if (p.quantityPrices !== undefined) {
    const q = p.quantityPrices;
    if (brand !== 'cathelier') die(`${where}: quantityPrices só nas peças da cathelier`);
    else if (!Array.isArray(q) || q.length > 10) die(`${where}: quantityPrices tem de ser uma lista de até 10 escalões`);
    else {
      let antes = { from: 1, price: p.price };
      for (const t of q) {
        if (!Number.isInteger(t?.from) || t.from < 2 || t.from > 1000) { die(`${where}: um escalão começa em ${t?.from} — tem de ser um número inteiro de 2 a 1000`); break; }
        if (typeof t.price !== 'number' || !(t.price > 0)) { die(`${where}: o escalão de ${t.from} não tem um preço`); break; }
        if (t.from <= antes.from) { die(`${where}: os escalões têm de ir por ordem (${t.from} depois de ${antes.from})`); break; }
        if (t.price >= antes.price) { die(`${where}: a partir de ${t.from} custa ${t.price} €, que não é menos do que ${antes.price} €`); break; }
        antes = t;
      }
    }
  }
  /* OS CAMPOS CONDICIONAIS (`onlyWith`): dependem de uma escolha da MESMA
     peça, que vem antes, e de valores que ela tem -- senão o campo nunca
     aparecia, ou aparecia sempre. Só na cathelier (é lá que a ficha os
     desenha). */
  for (const o of p.options || []) {
    if (o.onlyWith === undefined) continue;
    const c = o.onlyWith;
    const dono = (p.options || []).find((x) => x.id === c?.option);
    if (brand !== 'cathelier') die(`${where}: «${o.name}» é condicional, e isso só existe nas peças da cathelier`);
    else if (!dono || dono.type !== 'choice' || dono === o) die(`${where}: «${o.name}» depende de «${c?.option}», que não é uma escolha desta peça`);
    else if ((p.options || []).indexOf(dono) > (p.options || []).indexOf(o)) die(`${where}: «${o.name}» depende de «${dono.name}», que vem depois dele — ponha a escolha antes`);
    else if (!Array.isArray(c.values) || !c.values.length || c.values.some((v) => !dono.values.some((x) => String(x.id) === String(v)))) die(`${where}: «${o.name}» depende de valores que «${dono.name}» não tem`);
  }
  for (const o of p.options || []) {
    if (!o.id || !o.name) die(`${where}: an option has no id or no name`);
    /* OS TIPOS QUE O SITE E O WORKER CONHECEM. Um tipo novo que só um dos
       lados soubesse ler saía como escolha sem valores (build.mjs) e o Worker
       recusava a compra. A fotografia do comprador só existe na cathelier. */
    if (!['choice', 'text', 'photo'].includes(o.type)) die(`${where}: option "${o.id}" has type "${o.type}", which is not choice, text or photo`);
    if (o.type === 'photo' && brand !== 'cathelier') die(`${where}: «${o.name}» pede uma fotografia, e isso só existe nas peças da cathelier`);
    if (o.type === 'choice') {
      if (!o.values?.length) die(`${where}: option "${o.id}" offers nothing to choose`);
      const ids = new Set();
      for (const v of o.values) {
        if (ids.has(v.id)) die(`${where}: option "${o.id}" has two values called "${v.id}"`);
        ids.add(v.id);
        /* The colour is optional -- most variants are sizes, and a size has no
           colour -- but if it is there it has to be a colour, because it goes
           straight into a style attribute. Anything else paints nothing and
           leaves the empty square this field exists to stop. */
        if ('colour' in v && !/^#[0-9A-Fa-f]{6}$/.test(String(v.colour))) {
          die(`${where}: option "${o.id}" value "${v.id}" has colour "${v.colour}", `
            + `which is not a six-digit hex like #B32920`);
        }
      }
      /* A REQUIRED CHOICE WITH NOTHING LEFT TO CHOOSE IS A PRODUCT NOBODY CAN
         BUY, and it would not look broken: the page would draw every option
         greyed, the form would refuse to submit, and the shop would go on
         advertising a price. Marking the last value unavailable has to stop
         the build and say which product it was. */
      const aVenda = o.values.filter((v) => v.available !== false);
      if (o.required && !aVenda.length) {
        die(`${where}: every value of required option "${o.id}" is unavailable — `
          + `nobody could buy this. Unpublish the product instead.`);
      }
      /* Counted, not listed. "Mains cable with remote" is out of stock on all
         26 lamps at once, and 26 identical warning lines would bury the two
         that matter (the address the owner has still to fill in). One line
         per option says the same thing and can still be read. */
      /* `stockFrom` SAYS A CHOICE IS MADE OF OTHER CHOICES -- the acorn's
         "Both together" uses one Large and one Small from the shelf. It must
         name real values of the same option, none of them combinations
         themselves, and only on a lamp: a name that points nowhere would make
         the Worker ask for a shelf that does not exist, and the pair would
         never be "in stock" whatever the owner counted. */
      for (const v of o.values.filter((x) => 'stockFrom' in x)) {
        const de = v.stockFrom;
        if (brand !== 'ithos' || o.id !== 'variant') {
          die(`${where}: "${v.id}" has stockFrom, but only a lamp's "variant" option has stock`);
        } else if (!Array.isArray(de) || de.length < 2) {
          die(`${where}: "${v.id}" stockFrom must list at least two models, like ["1", "2"]`);
        } else {
          for (const id of de) {
            const alvo = o.values.find((x) => String(x.id) === String(id));
            if (!alvo) die(`${where}: "${v.id}" stockFrom names "${id}", which is not a model of this lamp`);
            else if (alvo === v || alvo.stockFrom) die(`${where}: "${v.id}" stockFrom names "${id}", which is itself a combination`);
          }
        }
      }
      for (const v of o.values.filter((x) => x.available === false)) {
        const chave = `${o.name} — ${v.name}`;
        esgotados.set(chave, (esgotados.get(chave) || 0) + 1);
      }
      // The price on the card is the lowest the product can be bought for, so
      // some choice at zero surcharge has to exist. A required option whose
      // cheapest value carries a surcharge makes the card advertise a price
      // the product page then refuses to honour. It happened once.
      if (o.required && Math.min(...o.values.map((v) => v.extra || 0)) !== 0) {
        die(`${where}: option "${o.id}" is required and every choice costs extra, `
          + 'so the advertised price cannot be paid');
      }
    }
  }

  if (p.published && brand === 'ithos') {
    if (!p.photos?.length) die(`${where}: published with no photographs`);
    if (!p.photos.includes(p.cover)) die(`${where}: cover "${p.cover}" is not in the photo list`);
  }
}

let counted = { ithos: 0, cathelier: 0 };
for (const brand of ['ithos', 'cathelier']) {
  const dir = join(CONTENT, brand);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
    const p = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!p.published) continue;
    counted[brand]++;
    checkProduct(brand, f.replace(/\.json$/, ''), p);
  }
}

/* --- occasions ------------------------------------------------------------ */
const SEP = await import('../src/lib/ocasioes.mjs');
if (existsSync(join(CONTENT, 'cathelier/_occasions.json'))) {
  const occ = read('cathelier/_occasions.json');
  const slugs = new Set();
  if (!Array.isArray(occ) || !occ.length) die('_occasions.json: there are no occasions at all');
  for (const o of Array.isArray(occ) ? occ : []) {
    /* O endereço vai para um href="#…" e para um data-filter: com outra forma
       (um espaço, uma maiúscula, «all», que é o filtro «Todas»), o chip e o
       fragmento deixavam de casar. O painel gera-o do nome, e nunca assim. */
    if (!SEP.FORMA_DO_SLUG.test(String(o.slug ?? '')) || SEP.RESERVADOS.has(o.slug)) {
      die(`_occasions.json: "${o.slug}" is not a usable address (lower-case letters, digits and hyphens; not "all")`);
    }
    if (typeof o.name !== 'string' || !o.name.trim()) die(`_occasions.json: the occasion "${o.slug}" has no name`);
    if (slugs.has(o.slug)) die(`_occasions.json: two occasions share the address "${o.slug}"`);
    slugs.add(o.slug);
    if (!o.summary) pending(`_occasions.json: "${o.name}" has no summary`);
  }
  // A piece pointing at an occasion that does not exist would vanish from the
  // shop without a word.
  const conta = new Map([...slugs].map((s) => [s, 0]));
  for (const f of readdirSync(join(CONTENT, 'cathelier')).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
    const p = JSON.parse(readFileSync(join(CONTENT, 'cathelier', f), 'utf8'));
    for (const s of [p.occasion, ...(p.alsoIn || [])].filter(Boolean)) {
      if (!slugs.has(s)) die(`cathelier/${f}: occasion "${s}" does not exist`);
      if (p.published !== false) conta.set(s, conta.get(s) + 1);
    }
  }
  /* UMA OCASIÃO VAZIA PIOROU DE CONSEQUÊNCIA, E DEPOIS DEIXOU DE SE VER.
     Enquanto teve página própria, uma ocasião sem peças abria um cabeçalho com
     uma grelha vazia por baixo. Depois passou a ser um círculo na home que
     leva a /cathelier/pieces/ e ESVAZIA a lista -- parece uma avaria da loja,
     não uma colecção por encher --, e isto parava a publicação.
     Desde 27 set 2026 a dona cria separadores no painel, e um separador
     acabado de criar está vazio por natureza: parar a loja por isso era parar
     a loja por ela ter feito o que o painel lhe deixou fazer. O gerador deixou
     de mostrar os vazios (src/lib/ocasioes.mjs, visiveis()); aqui fica só um
     aviso, para quem lê o registo saber porque é que um não aparece. */
  for (const o of occ.filter((x) => x.published)) {
    if (!conta.get(o.slug)) {
      warnings.push(`_occasions.json: "${o.name}" is published with no pieces in it — the site `
        + 'leaves it out until it has one');
    }
  }
  /* E TEM DE HAVER PELO MENOS UM QUE SE VEJA. Sem nenhum, a home da cathelier
     fica sem a fila dos círculos e a lista das peças sem um filtro: a loja
     abre, mas partida. O painel não deixa lá chegar (nem apagar o último, nem
     esconder o último à vista); isto é para o que lá chegar por outro lado. */
  if (Array.isArray(occ) && occ.length) {
    const pecas = readdirSync(join(CONTENT, 'cathelier')).filter((x) => x.endsWith('.json') && !x.startsWith('_'))
      .map((x) => JSON.parse(readFileSync(join(CONTENT, 'cathelier', x), 'utf8')));
    if (!SEP.visiveis(occ, pecas).length) {
      die('_occasions.json: no occasion is published with a piece on sale in it — the cathelier '
        + 'home would have no circles and the list no filters');
    }
  }

  /* AS MUDANÇAS DOS SEPARADORES APAGADOS (content/cathelier/_occasions-moved.json),
     escritas pelo painel. O gerador segue-as e nunca as deixa partir nada (um
     destino que já não existe leva à lista completa), por isso aqui não se
     morre: diz-se o que está estranho, para alguém o arrumar. */
  if (existsSync(join(CONTENT, SEP.MUDADAS))) {
    const bruto = read(SEP.MUDADAS);
    const m = SEP.lerMudadas(bruto);
    const escritas = Object.keys(bruto?.moved ?? {}).length;
    if (escritas !== Object.keys(m).length) warnings.push(`${SEP.MUDADAS}: ${escritas - Object.keys(m).length} entr(ies) without the shape of an address were ignored`);
    for (const [de, para] of Object.entries(m)) {
      if (slugs.has(de)) warnings.push(`${SEP.MUDADAS}: "${de}" exists again as an occasion, so its old move to "${para}" no longer applies`);
      else if (!slugs.has(para) && !Object.hasOwn(m, para)) warnings.push(`${SEP.MUDADAS}: "${de}" moved to "${para}", which no longer exists — its old links land on the full list`);
    }
  }
}

/* --- reencaminhamentos ------------------------------------------------------
   As dez páginas de ocasião foram apagadas em 17 set 2026 e ficaram stubs nas
   moradas antigas. O que se pode perguntar AQUI é só metade: estas guardas
   correm antes do build e não há saída nenhuma para olhar. A outra metade --
   a morada existe, o prefixo está lá, o destino não é outro stub -- é do
   check-output, e a colisão com uma página a sério é do próprio write(), que
   se recusa a escrever duas vezes na mesma morada. */
{
  const { REDIRECTS } = await import('../src/lib/redirects.mjs');
  const vistas = new Set();
  for (const r of REDIRECTS) {
    if (vistas.has(r.from)) die(`redirects.mjs: two redirects leave from ${r.from}`);
    vistas.add(r.from);
    if (!r.from.startsWith('/') || !r.from.endsWith('/')) {
      die(`redirects.mjs: ${r.from} is not a folder address — it has to start and end with a slash`);
    }
    if (!r.to.startsWith('/')) die(`redirects.mjs: ${r.to} is not an absolute address`);
    if (r.from === r.to.split('#')[0]) die(`redirects.mjs: ${r.from} redirects to itself`);
  }
  for (const r of REDIRECTS) {
    if (REDIRECTS.some((x) => x.from === r.to.split('#')[0])) {
      die(`redirects.mjs: ${r.from} points at ${r.to}, which is itself a redirect`);
    }
  }

  /* O DESTINO É UM FILTRO, E UM FILTRO SÓ EXISTE ENQUANTO A OCASIÃO SE VIR.
     Isto morria quando o separador de um stub deixava de estar publicado: o
     stub mandava o visitante para um fragmento que já não nomeava nada. Mas
     desde 27 set 2026 é a dona quem esconde e apaga separadores, e esconder o
     Natal em janeiro parava a publicação da loja inteira -- por uma lista que
     ela não vê nem pode mudar.
     Agora o gerador segue o destino (src/lib/ocasioes.mjs): um separador
     apagado leva ao que ficou com as peças dele, um escondido à lista
     completa, com um texto que o diz (e não «é agora um filtro»). Aqui
     avisa-se do segundo caso; a promessa de o destino existir é do
     check-output, que faz a mesma conta. */
  {
    const { vivas, mudadas } = SEP.lerSeparadores(CONTENT);
    for (const r of REDIRECTS) {
      const frag = r.to.split('#')[1];
      if (frag && !SEP.resolver(frag, vivas, mudadas)) {
        warnings.push(`redirects.mjs: ${r.from} was for "${frag}", which is hidden or empty now — it lands on the full list`);
      }
    }
  }

  /* E A BATERIA TEM DE OS CONDUZIR A TODOS.
     Um reencaminhamento acontece todo no browser: o HTML servido é o mesmo
     quer funcione quer não. Se um stub novo não entrar na lista do condutor,
     nunca ninguém o experimenta -- e a lista do condutor é um ficheiro
     estático que não sabe desta. Nesta mesma sessão duas moradas apagadas
     ficaram lá esquecidas e a bateria imprimiu vistos sobre o 404. */
  {
    const drive = readFileSync(join(ROOT, 'scripts/battery/drive.html'), 'utf8');
    for (const r of REDIRECTS) {
      if (!drive.includes(`'${r.from}'`)) {
        die(`scripts/battery/drive.html: does not drive ${r.from}, so nothing ever proves that `
          + 'redirect works — it only happens in a browser');
      }
    }
  }

}

/* --- covers ---------------------------------------------------------------
   The cover is the first thing anybody sees, and every word on it is typed in
   the back office. An emptied headline does not break a build -- it publishes
   a photograph with a blank panel on it, which nobody notices from a diff.
   The picture is checked too: the page points at renditions, and a cover
   swapped without running the two scripts would be twelve broken references
   on the busiest page of the site. */
{
  const covers = read('settings/covers.json');
  for (const brand of ['ithos', 'cathelier']) {
    const c = covers[brand];
    if (!c) { die(`covers.json: "${brand}" has no cover at all`); continue; }
    if (!c.title) die(`covers.json: the ${brand} cover has no title`);
    if (!c.alt) die(`covers.json: the ${brand} cover photograph has no alt text`);
    if ((c.buttonLabel && !c.buttonHref) || (c.buttonHref && !c.buttonLabel)) {
      die(`covers.json: the ${brand} cover button has a label or an address but not both`);
    }
    for (const key of ['focus', 'focusWide']) {
      if (c[key] && !/^\s*[\d.]+%\s+[\d.]+%\s*$/.test(c[key])) {
        die(`covers.json: ${brand}.${key} must be two percentages, like "50% 44%" — got "${c[key]}"`);
      }
    }
    if (c.zoomWide !== undefined && !(typeof c.zoomWide === 'number' && c.zoomWide >= 1 && c.zoomWide <= 2)) {
      die(`covers.json: ${brand}.zoomWide must be a number from 1 to 2 (how much the cover photograph is enlarged) — got "${c.zoomWide}"`);
    }
    if (!existsSync(join(ROOT, 'photos/_covers', `${brand}.jpg`))) {
      die(`covers.json: photos/_covers/${brand}.jpg is missing — run scripts/covers.py`);
    }
    if (!existsSync(join(ROOT, 'public/media/covers', `${brand}-640.webp`))) {
      die(`covers.json: the ${brand} cover has no renditions — run scripts/renditions.py`);
    }
    /* The headline is set large and centred now, so its LENGTH is a layout
       decision the owner takes by typing. Thirty-eight characters is roughly
       two lines at the widest step of the clamp; past that it stops being a
       headline and starts being a paragraph in headline clothing. A warning
       and not a death: it is their shop, and a long title is ugly, not broken. */
    if (c.title && c.title.length > 38) {
      warnings.push(`covers.json: the ${brand} cover title is ${c.title.length} characters — `
        + 'it is set large and centred, and past about 38 it wraps into a wall');
    }
    if (c.text) {
      die(`covers.json: ${brand}.text is set but nothing reads it any more — `
        + 'the cover carries a short title and a button, and no sentence. Delete the field.');
    }
    /* O BLOCO DO ORÇAMENTO (só a cathelier o tem): título e primeiro
       parágrafo obrigatórios, o segundo pode ficar vazio. Os tectos são os
       do painel e do Worker. */
    if (c.quantidade !== undefined) {
      const q = c.quantidade;
      const tecto = { titulo: 80, texto1: 500, texto2: 400 };
      if (brand !== 'cathelier' || !q || typeof q !== 'object' || Array.isArray(q)) die(`covers.json: ${brand}.quantidade só existe na cathelier, e é um objecto`);
      else {
        for (const [k, max] of Object.entries(tecto)) {
          const v = q[k];
          if (v !== undefined && typeof v !== 'string') die(`covers.json: cathelier.quantidade.${k} tem de ser texto`);
          else if ((k !== 'texto2') && !String(v ?? '').trim()) die(`covers.json: cathelier.quantidade.${k} está vazio`);
          else if (String(v ?? '').length > max) die(`covers.json: cathelier.quantidade.${k} passa dos ${max} caracteres`);
        }
        for (const k of Object.keys(q)) if (!(k in tecto)) die(`covers.json: cathelier.quantidade.${k} não é nada que o site leia`);
      }
    }
    /* O TEXTO DO FIM (só a cathelier): título e frase, e na frase só o {n}
       entre chavetas -- outra coisa qualquer saía tal e qual na página. */
    if (c.mais !== undefined) {
      const m = c.mais;
      const tecto = { titulo: 80, texto: 400 };
      if (brand !== 'cathelier' || !m || typeof m !== 'object' || Array.isArray(m)) die(`covers.json: ${brand}.mais só existe na cathelier, e é um objecto`);
      else {
        for (const [k, max] of Object.entries(tecto)) {
          const v = m[k];
          if (typeof v !== 'string' || !v.trim()) die(`covers.json: cathelier.mais.${k} está vazio`);
          else if (v.length > max) die(`covers.json: cathelier.mais.${k} passa dos ${max} caracteres`);
          else if (/[{}]/.test(v.replace(/\{n\}/g, ''))) die(`covers.json: cathelier.mais.${k} tem chavetas que não são o {n}`);
        }
        for (const k of Object.keys(m)) if (!(k in tecto)) die(`covers.json: cathelier.mais.${k} não é nada que o site leia`);
      }
    }

    /* The film is optional and deleting the line is meant to be safe, so a
       missing "film" is silence. A film that is NAMED and not on disk is not:
       that is a wasted request on the busiest page of the site. Both cuts are
       required, because the page asks for one or the other at every width and
       neither is a fallback for the other. */
    /* A FOTOGRAFIA NO LUGAR DO FILME (o painel escolhe): "mostrar" é "filme"
       ou "foto", e "foto" só se pode escolher com o par de imagens nomeado. */
    if (c.mostrar !== undefined && !['filme', 'foto'].includes(c.mostrar)) {
      die(`covers.json: ${brand}.mostrar tem de ser "filme" ou "foto" — é "${c.mostrar}"`);
    }
    if (c.foto !== undefined && !/^[a-z0-9-]+$/.test(String(c.foto))) die(`covers.json: ${brand}.foto must be a plain file name — got "${c.foto}"`);
    if (c.mostrar === 'foto' && !c.foto) die(`covers.json: ${brand}.mostrar é "foto" mas não há "foto" — a capa não teria imagem`);
    if (c.film) {
      if (!/^[a-z0-9-]+$/.test(c.film)) {
        die(`covers.json: ${brand}.film must be a plain file name — got "${c.film}"`);
      } else {
        for (const cut of [`${c.film}.mp4`, `${c.film}-tall.mp4`]) {
          if (!existsSync(join(ROOT, 'public/media/film', cut))) {
            die(`covers.json: the ${brand} cover names the film "${c.film}" and `
              + `public/media/film/${cut} is not there — run scripts/film.sh ${c.film}`);
          }
        }
      }
    }
  }
}

/* --- the cover's two numbers, checked and not claimed -----------------------
   Two things on the cover are written down in more than one language, and both
   have already gone wrong somewhere in this project: a WIDTH that a stylesheet
   and a script have to agree on, and an OPACITY that a paragraph of prose
   claims is safe. Neither shows up by looking at the site, because on the day
   they disagree the page still renders -- it just renders the wrong thing. */
{
  const css = readFileSync(join(ROOT, 'src/styles/shop.css'), 'utf8');
  const tmpl = readFileSync(join(ROOT, 'src/lib/cover.mjs'), 'utf8');
  const covers = read('settings/covers.json');
  const temFilme = Object.values(covers).some((c) => c && c.film);

  /* 1. THE COVER STILL HAS A FLAT GROUND UNDER ITS WORDS.
        This is the one that guards everything else here: every contrast number
        below is about the veil, and if the template stops emitting a veil they
        all become arithmetic about an element that is not on the page. It is
        checked against the template's text rather than against a built page so
        that it dies before the build, and it names the class explicitly so
        that renaming the class without telling anybody dies too. */
  if (!/class="cover__veil"/.test(tmpl)) {
    die('cover.mjs emits no cover__veil — text over a picture has no contrast '
      + 'anybody can measure, and every check below would be measuring nothing');
  }

  /* 2. THE VEIL IS FLAT, AND WHITE TEXT SURVIVES THE BRIGHTEST PICTURE.
        The worst ground is the brightest pixel a picture can hold, and the
        brightest there is, is white -- so the bound is the veil composited
        over white, and it holds for every photograph and film the owner will
        ever put there. A gradient has no single declared colour: its strong
        end is what a guard would read, and it would pass while its weak end
        was unreadable, which is the exact failure this check exists for. */
  const lum = (r, g, b) => {
    const ch = [r, g, b].map((v) => v / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const doHex = (h) => {
    const n = h.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
  };
  /* A cor do véu está na folha da marca (--cover-veil-rgb) e a opacidade
     também (--cover-veil-a, a de origem), mas a dona escolhe a sua no painel
     (covers.json "veil"), que cover.mjs põe no style da capa. Conferem-se as
     duas, e que a regra do .cover__veil é mesmo a cor com essa opacidade --
     um gradiente, ou uma cor escrita à mão, deixava esta conta a medir nada. */
  const shopCss = readFileSync(join(ROOT, 'src/styles/shop.css'), 'utf8');
  if (!/\.cover__veil\s*\{\s*background:\s*rgb\(var\(--cover-veil-rgb\)\s*\/\s*var\(--cover-veil-a\)\);\s*\}/.test(shopCss)) {
    die('shop.css: .cover__veil has to be `background: rgb(var(--cover-veil-rgb) / var(--cover-veil-a))` — '
      + 'one flat colour at one opacity, the one this check computes');
  }
  if (!/--cover-veil-a:\$\{c\.veil\}/.test(tmpl)) {
    die('cover.mjs: the cover no longer writes --cover-veil-a from covers.json — the darkness the owner '
      + 'chooses in the back office would be saved and ignored');
  }
  /* QUANTO TEM DE DAR. Com a barra por cima da capa (letras brancas sobre o
     véu: as regras html[data-cover='yes'][data-scrolled='no'] .head, ou a
     capa a passar por baixo dela), as palavras pequenas da barra precisam de
     4,5:1. Sem ela, só o título grande está no véu: 3:1, desde que seja
     mesmo grande (24px ou mais no mínimo do clamp). */
  const barraNaCapa = /html\[data-cover='yes'\]\[data-scrolled='no'\][^{]*\.head/.test(shopCss)
    || /html\[data-cover='yes'\]\s+body\s*\{[^}]*padding-block-start:\s*0/.test(shopCss);
  const tamanhoTitulo = shopCss.match(/\.cover \.cover__title\s*\{[^}]*font-size:\s*clamp\(\s*([\d.]+)rem/);
  if (!barraNaCapa && !(tamanhoTitulo && Number(tamanhoTitulo[1]) >= 1.5)) {
    die('shop.css: o título da capa tem de começar em 1.5rem ou mais (clamp) — é por ser texto grande que o véu pode ficar nos 3:1');
  }
  const minimo = barraNaCapa ? 4.5 : 3;
  const contraste = (rgb, a, inkHex) => {
    const over = rgb.map((v) => a * v + (1 - a) * 255);   // the veil over WHITE
    const [hi, lo] = [lum(...over), lum(...doHex(inkHex))].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const brand of ['ithos', 'cathelier']) {
    const sheet = readFileSync(join(ROOT, 'src/styles/brands', `${brand}.css`), 'utf8');
    const rgbM = sheet.match(/--cover-veil-rgb:\s*(\d+)\s+(\d+)\s+(\d+)\s*;/);
    const aM = sheet.match(/--cover-veil-a:\s*([\d.]+)\s*;/);
    const ink = sheet.match(/--cover-ink:\s*(#[0-9a-fA-F]{6})/);
    if (!rgbM || !aM || !ink) { die(`${brand}.css: cannot read --cover-veil-rgb / --cover-veil-a / --cover-ink`); continue; }
    const rgb = [1, 2, 3].map((i) => Number(rgbM[i]));
    const escolhida = covers[brand]?.veil;
    const casos = [[Number(aM[1]), `${brand}.css (--cover-veil-a)`]];
    if (escolhida !== undefined) {
      if (typeof escolhida !== 'number' || !(escolhida > 0 && escolhida <= 0.9)) {
        die(`covers.json: ${brand}.veil tem de ser um número até 0.9 — é "${escolhida}" (mais escuro do que isso, o filme não se vê)`);
        continue;
      }
      casos.push([escolhida, `covers.json (${brand}.veil)`]);
    }
    for (const [a, onde] of casos) {
      const ratio = contraste(rgb, a, ink[1]);
      if (ratio < minimo) {
        die(`${brand}: the cover veil at ${Math.round(a * 100)}% (${onde}) over a white frame reads ${ratio.toFixed(2)}:1 against `
          + `${ink[1]} — below the ${minimo}:1 that ${minimo === 3 ? 'the large headline' : "the header's own small words"} need${minimo === 3 ? 's' : ''}`);
      }
    }
  }

  /* 3. THE FILM IS CUT TO THE SHAPE IT IS POURED INTO.
        Not a string comparison of two breakpoints, which passes the moment
        somebody changes both to the same wrong number. The real files are
        measured, the cover's real shapes are read out of the stylesheet, and
        the question asked is the one that matters: how much of the film
        survives object-fit: cover at that width. */
  if (temFilme) {
    /* The width is ONE constant in cover.mjs now, read by three things: the
       video's data-film-at, the picture's art-direction media query, and (via
       this guard) the stylesheet. So the constant is what gets read here, and
       the two users of it are checked to be USERS -- a literal copied back in
       would drift the day somebody moved the breakpoint. */
    const at = tmpl.match(/const SWITCH_AT = '([\d.]+)rem';/);
    if (!at) {
      die('cover.mjs: cannot read SWITCH_AT — the width the cover switches shape at');
    }
    if (!/data-film-at="\$\{SWITCH_AT\}"/.test(tmpl)) {
      die('cover.mjs: data-film-at does not use SWITCH_AT. A second copy of that width '
        + 'is how the film and the still end up switching at different places');
    }
    if (!/from: SWITCH_AT/.test(tmpl)) {
      die("cover.mjs: the picture's wide source does not use SWITCH_AT, so the still and "
        + 'the film would change shape at different widths and the cover would jump');
    }

    /* And the two still masters, which are what a visitor sees before the film
       starts and instead of it when they asked for less motion. Their shapes
       are written down in cover.mjs for the <img>'s intrinsic ratio; here the
       real files are measured, so those numbers cannot quietly stop being true. */
    for (const brand of ['ithos', 'cathelier']) for (const raiz of [covers[brand]?.film, covers[brand]?.foto]) {
      const c = covers[brand];
      if (!c || !raiz) continue;
      /* As formas saem do PRÓPRIO cover.mjs e não de uma cópia aqui. Uma
         guarda que compara os ficheiros com a sua própria ideia das formas
         responde a outra pergunta: valida-se a si mesma e deixa passar o
         template a mentir ao browser sobre a proporção intrínseca. */
      const leForma = (nome) => {
        const m = tmpl.match(new RegExp(`const ${nome} = \\[(\\d+), ?(\\d+)\\];`));
        return m ? [Number(m[1]), Number(m[2])] : null;
      };
      const tall = leForma('TALL'); const wide = leForma('WIDE');
      if (!tall || !wide) { die('cover.mjs: cannot read the TALL / WIDE still shapes'); continue; }
      const esperado = { '-still': tall, '-still-wide': wide };
      for (const [sufixo, [aw, ah]] of Object.entries(esperado)) {
        const master = join(ROOT, 'photos/_covers', `${raiz}${sufixo}.jpg`);
        if (!existsSync(master)) {
          die(`covers.json: the ${brand} cover names "${raiz}" but `
            + `photos/_covers/${raiz}${sufixo}.jpg is not there — the cover would fall back `
            + `to a photograph of something else. Run scripts/film.sh (filme) ou corte as imagens paradas (fotografia)`);
          continue;
        }
        const { w, h } = shapeOf(master);
        const real = w / h;
        /* NaN antes de tudo, e de propósito. Isto já esteve escrito como
           `const { width, height } = shapeOf(...)` -- chaves que shapeOf não
           tem -- e o resultado não foi um erro: foi `NaN`, e QUALQUER
           comparação com NaN é falsa. A guarda existia, corria, e não podia
           disparar. Um número que não é número é a própria falha. */
        if (!Number.isFinite(real)) {
          die(`photos/_covers/${raiz}${sufixo}.jpg: could not read a shape from it `
            + `(got ${JSON.stringify(shapeOf(master))}) — the check cannot run`);
        } else if (Math.abs(real - aw / ah) > 0.02) {
          die(`photos/_covers/${raiz}${sufixo}.jpg is ${w}x${h} (${real.toFixed(3)}:1) `
            + `but cover.mjs tells the browser it is ${aw}/${ah} (${(aw / ah).toFixed(3)}:1)`);
        }
        if (!existsSync(join(ROOT, 'public/media/covers', `${raiz}${sufixo}-640.webp`))) {
          die(`photos/_covers/${raiz}${sufixo}.jpg has no renditions — run scripts/renditions.py`);
        }
      }
    }

    /* Every shape .cover__media takes, and the width each starts at. */
    const shapes = [[0, 4 / 5]];
    for (const q of css.matchAll(/@media \(width >= ([\d.]+)rem\)([\s\S]*?)\n\}/g)) {
      const ar = q[2].match(/\.cover__media\s*\{[^}]*aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/);
      if (ar) shapes.push([Number(q[1]), Number(ar[1]) / Number(ar[2])]);
    }
    if (shapes.length < 2) {
      die('guards: found no @media rule changing .cover__media aspect-ratio, so the film\'s '
        + 'shapes cannot be checked. Has the cover block been reformatted?');
    }
    const shapeAt = (rem) => shapes.filter(([w]) => w <= rem).pop()[1];

    const ffprobe = (file) => {
      const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' });
      const [w, h] = out.trim().split('x').map(Number);
      return w / h;
    };
    const switchAt = at ? Number(at[1]) : null;

    /* A FAIXA DE FEITIOS DA CAPA DE ECRÃ CHEIO REFAZ-SE AQUI.
     *
     * Numa capa que é o ecrã, a forma da moldura é a forma da JANELA, e a
     * janela é de todos os feitios. O que impede o filme de ser massacrado não
     * é uma proporção escrita no CSS -- é a faixa de `aspect-ratio` a que a
     * regra está presa. Dois números num media query são uma promessa sem
     * ninguém a confirmá-la, e nos dois extremos dessa faixa é que o corte é
     * pior. Isto refaz a conta e morre se deixarem de cumprir os mesmos 80%
     * que o resto deste bloco exige. */
    const cheio = css.match(
      /@media \(width >= ([\d.]+)rem\) and \(min-aspect-ratio: ([\d.]+) \/ ([\d.]+)\) and \(max-aspect-ratio: ([\d.]+) \/ ([\d.]+)\)([\s\S]*?)\n\}/);
    if (cheio && /\.cover__media\s*\{[^}]*min-block-size:\s*100svh/.test(cheio[6])) {
      const [, desde, minA, minB, maxA, maxB] = cheio;
      const limites = [Number(minA) / Number(minB), Number(maxA) / Number(maxB)];
      if (Number(desde) < (at ? Number(at[1]) : 0)) {
        die(`guards: a capa de ecrã cheio começa aos ${desde}rem, abaixo do data-film-at `
          + `(${at[1]}rem) — nessas larguras a moldura seria a janela e o filme servido `
          + 'seria o ALTO, que não foi cortado para isso');
      }
      for (const brand of ['ithos', 'cathelier']) {
        const c = covers[brand];
        if (!c || !c.film) continue;
        const path = join(ROOT, 'public/media/film', `${c.film}.mp4`);
        if (!existsSync(path)) continue;
        let filmAR;
        try { filmAR = ffprobe(path); } catch {
          /* NÃO SE ENGOLE A FALHA EM SILÊNCIO. Este `catch` estava vazio e foi
             ele que escondeu a primeira versão desta guarda: o bloco estava
             escrito ANTES do `const ffprobe`, a chamada dava ReferenceError, o
             catch saía sem dizer nada, e a guarda imprimia êxito sem nunca ter
             medido coisa nenhuma. Provei-a a falhar alargando a faixa nos dois
             sentidos e ela não falhou -- e uma guarda que não falha quando o
             defeito lá está não é uma guarda. */
          warnings.push(`guards: não consegui medir o filme da ${brand} com o ffprobe, `
            + 'por isso a faixa de feitios da capa de ecrã cheio NÃO foi verificada');
          break;
        }
        for (const box of limites) {
          const kept = Math.min(Math.min(1, box / filmAR), Math.min(1, filmAR / box));
          if (kept < 0.8) {
            die(`${brand}: com a capa a ocupar o ecrã, uma janela de ${box.toFixed(2)}:1 `
              + `-- que está DENTRO da faixa declarada no CSS -- deixa só `
              + `${(kept * 100).toFixed(0)}% do filme largo. Apertar a faixa em shop.css `
              + 'ou voltar a cortar o filme');
          }
        }
      }
    } else if (/min-block-size:\s*100svh/.test(css)) {
      die('guards: há uma capa de ecrã cheio no CSS mas não consegui ler a faixa de '
        + 'aspect-ratio a que está presa — sem ela não há nada a impedir que uma janela '
        + 'estreita massacre o filme');
    }

    for (const brand of ['ithos', 'cathelier']) {
      const c = covers[brand];
      if (!c || !c.film || switchAt === null) continue;
      /* The tall cut serves everything below the switch, where the cover is at
         its tallest; the wide cut serves the switch upwards, where it is at its
         widest. Each is checked against the shape that crops it hardest. */
      const abaixo = shapes.filter(([w]) => w < switchAt).map(([, r]) => r);
      const acima = shapes.filter(([w]) => w >= switchAt).map(([, r]) => r);
      if (!abaixo.length || !acima.length) {
        die(`cover.mjs: data-film-at is ${switchAt}rem, and the cover has no shape `
          + `${abaixo.length ? 'on or above' : 'below'} that width. One of the two cuts would `
          + 'never be asked for, and the other would be poured into a frame it was not cut to');
        continue;
      }
      const casos = [
        ['tall', `${c.film}-tall.mp4`, Math.min(...abaixo)],
        ['wide', `${c.film}.mp4`, Math.max(...acima)],
      ];
      for (const [qual, file, coverAR] of casos) {
        const path = join(ROOT, 'public/media/film', file);
        if (!existsSync(path)) continue;          // already reported above
        let filmAR;
        try { filmAR = ffprobe(path); } catch {
          warnings.push(`guards: ffprobe is not available, so the ${brand} film's shape was not checked`);
          break;
        }
        /* object-fit: cover keeps min(1, coverAR/filmAR) of the width and
           min(1, filmAR/coverAR) of the height. */
        const keptW = Math.min(1, coverAR / filmAR);
        const keptH = Math.min(1, filmAR / coverAR);
        const kept = Math.min(keptW, keptH);
        if (kept < 0.8) {
          die(`${brand}: the ${qual} cut of the film keeps only ${(kept * 100).toFixed(0)}% of `
            + `itself in a ${coverAR.toFixed(2)}:1 cover — re-cut it with scripts/film.sh `
            + `${c.film}, or move data-film-at`);
        }
      }
    }
  }

  /* 0a. UM FICHEIRO DE MARCA SÓ GOVERNA A SUA MARCA.
         É a regra desta casa e já foi paga: `.head__mark { position: absolute }`
         escrito sem âmbito no ficheiro da ithos pôs a navegação a imprimir por
         cima do wordmark da cathelier, e a dona fotografou-o. Hoje o ficheiro
         da cathelier tinha QUARENTA E OITO regras assim -- `.occasion`,
         `.collection`, `.feature`, `.steps`, `.ask` -- e só não partiam nada
         por acaso, porque a ithos não usa nenhum desses nomes.
         Confinam-se com `:where([data-brand='…'])`, que tem especificidade
         ZERO: confina sem mexer numa única relação da cascata. `[data-brand]`
         directo também passa aqui, e é o que as regras antigas já usam. */
  for (const brand of ['ithos', 'cathelier']) {
    const css = readFileSync(join(ROOT, 'src/styles/brands', `${brand}.css`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const soltos = [];
    let i = 0;
    for (;;) {
      const j = css.indexOf('{', i);
      if (j === -1) break;
      const bruto = css.slice(i, j);
      const corte = Math.max(bruto.lastIndexOf(';') + 1, bruto.lastIndexOf('}') + 1, 0);
      const sel = bruto.slice(corte).trim();
      if (sel && !sel.startsWith('@') && !sel.startsWith(':root') && !sel.includes('data-brand')) {
        soltos.push(sel.replace(/\s+/g, ' ').slice(0, 60));
      }
      i = j + 1;
    }
    if (soltos.length) {
      die(`${brand}.css: ${soltos.length} selector(s) with no brand scope, so they govern the `
        + `OTHER shop too — ${soltos.slice(0, 3).join(' · ')}`);
    }
  }

  /* 0. TODA A OCASIÃO PUBLICADA TEM UM DESENHO.
        `drawnOccasions` está exportado em src/lib/occasions-art.mjs desde que o
        ficheiro existe e nunca foi importado por ninguém -- uma guarda escrita
        e nunca ligada, que é o mesmo que não existir. E o que ela vigia não
        falha alto: occasionArt() devolve string VAZIA para um slug que não
        conhece, portanto uma ocasião nova publicada pelo backoffice aparece na
        fila da home como um círculo castanho liso, sem erro nenhum em lado
        nenhum. Agora a construção morre e diz qual. */
  {
    /* Desde 27 set 2026 os separadores nascem no painel, e um separador sem
       desenho próprio leva o genérico (occasions-art.mjs). Morrer por falta
       de desenho era morrer por a dona ter criado um separador; o que se
       vigia agora é que o círculo nunca saia vazio -- e avisa-se de quais
       levam o genérico, para alguém lhes desenhar um à medida. */
    const { drawnOccasions, occasionArt } = await import('../src/lib/occasions-art.mjs');
    const ocasioes = read('cathelier/_occasions.json');
    for (const o of ocasioes) {
      if (!o.published) continue;
      if (!/<path|<circle/.test(occasionArt(o.slug))) {
        die(`_occasions.json: "${o.slug}" is published and its badge would be an empty circle `
          + '— src/lib/occasions-art.mjs lost its generic drawing');
      } else if (!drawnOccasions.includes(o.slug)) {
        warnings.push(`_occasions.json: "${o.slug}" uses the generic drawing — src/lib/occasions-art.mjs has none of its own`);
      }
    }
  }

  /* 1a. A FORMA DOS CARTÕES: TRÊS DECLARAÇÕES E OS FICHEIROS.
         O mesmo número existe em três linguagens -- scripts/cards.py corta os
         masters, src/lib/photo.mjs declara a proporção intrínseca no <img>, e
         src/styles/base.css desenha a caixa. Se discordarem, o browser reserva
         uma caixa com a altura errada e a grelha inteira salta quando as
         fotografias chegam, que é pior do que não reservar nada.
         E há um quarto: os FICHEIROS. As três podem concordar e alguém ter-se
         esquecido de correr os geradores, que é o erro mais provável de todos.
         Medem-se os publicados e não os masters, porque photos/_cards é
         derivado e não entra no repositório -- em CI não existe. */
  {
    const py = readFileSync(join(ROOT, 'scripts/cards.py'), 'utf8')
      .match(/^PROPORCAO = (\d+) \/ (\d+)/m);
    const css = readFileSync(join(ROOT, 'src/styles/base.css'), 'utf8')
      .match(/--frame-ratio,\s*(\.?\d*\.?\d+)\s*\)/);
    const declarado = CARD_RATIO[0] / CARD_RATIO[1];
    if (!py) die('cards.py: cannot read PROPORCAO, the shape it cuts the card masters to');
    else if (Math.abs(Number(py[1]) / Number(py[2]) - declarado) > 1e-6) {
      die(`the card shape disagrees: cards.py cuts ${py[1]}/${py[2]} and photo.mjs `
        + `declares ${CARD_RATIO[0]}/${CARD_RATIO[1]} to the browser`);
    }
    if (!css) die('base.css: cannot read the .frame default aspect-ratio');
    else if (Math.abs(Number(css[1]) - declarado) > 1e-3) {
      die(`the card shape disagrees: base.css draws ${css[1]} and photo.mjs `
        + `declares ${CARD_RATIO[0]}/${CARD_RATIO[1]} — the grid will jump when the `
        + 'photographs arrive');
    }

    /* TODAS as renditions publicadas da família, e não uma amostra.
       A primeira versão disto olhava para as seis primeiras pastas de cada
       marca. Deformei a fotografia do cavalo de propósito para a ver morder e
       não aconteceu nada: o cavalo não estava nas seis. Uma amostra que não
       cobre o caso não é uma verificação, é um ✓ sobre outra pergunta. São
       cerca de duzentos ficheiros e lêem-se trinta bytes de cada um. */
    const amostra = [];
    const media = join(ROOT, 'public/media');
    for (const marca of ['ithos', 'cathelier']) {
      const base = join(media, marca);
      if (!existsSync(base)) continue;
      for (const pasta of readdirSync(base)) {
        const dir = join(base, pasta);
        for (const f of readdirSync(dir)) {
          if (f.endsWith('.webp') && !f.endsWith('-120.webp')) amostra.push(join(dir, f));
        }
      }
    }
    if (!amostra.length) {
      die('guards: found no card renditions under public/media to measure, so the shape '
        + 'the visitor actually receives is unchecked');
    }
    for (const f of amostra) {
      let forma;
      try { forma = webpShape(f); } catch (e) { die(`guards: ${e.message}`); continue; }
      if (Math.abs(forma.w / forma.h - declarado) > 0.01) {
        die(`${f.replace(ROOT + '/', '')} is ${forma.w}x${forma.h} `
          + `(${(forma.w / forma.h).toFixed(3)}:1) but the page declares `
          + `${CARD_RATIO[0]}/${CARD_RATIO[1]} (${declarado.toFixed(3)}:1) — `
          + 'run python3 scripts/cards.py then scripts/renditions.py');
      }
    }
  }

  /* 1b. O LIMIAR DA BARRA ESTÁ ESCRITO EM DOIS SÍTIOS E TEM DE DIZER O MESMO.
         A linha inline no <head> decide o estado ANTES da primeira pintura, e
         o decide() do shop.js decide-o a partir daí. Se discordarem, a barra
         entra num estado e salta para o outro no primeiro quadro -- um flash
         que só aparece a quem recarrega a meio da página, que é precisamente
         quem nunca se testa. */
  {
    const shell = readFileSync(join(ROOT, 'src/lib/shell.mjs'), 'utf8');
    const js = readFileSync(join(ROOT, 'src/js/shop.js'), 'utf8');
    const noHead = shell.match(/dataset\.scrolled\s*=\s*scrollY\s*>\s*(\d+)/);
    const noScript = js.match(/const ON_AT = (\d+)/);
    if (!noHead || !noScript) {
      die('guards: cannot read the bar threshold from shell.mjs and shop.js, so the two '
        + 'copies of it cannot be checked against each other');
    } else if (noHead[1] !== noScript[1]) {
      die(`the bar's threshold disagrees: the inline script in shell.mjs says ${noHead[1]}px `
        + `and shop.js says ${noScript[1]}px — a reload part-way down a page would paint one `
        + 'state and jump to the other');
    }
  }

  /* 2a. THE BAR IS FROSTED, SO ITS GROUND HAS A WORST CASE TOO.
         Once it stops being opaque, what the bar's own words are read against
         stops being `--bg` and becomes `alpha x --bg` plus whatever is
         passing behind -- and what passes behind, on a cover page, is the dark
         part of the cover, which in pixels is nearly black. So the honest
         floor is the declared colour over BLACK, exactly as the veil's is over
         white, and it holds for any page and any photograph.
         This is not measurable from the built site either: the battery reads
         the DECLARED background and composites it over white, which is the
         kind case. The strict one is arithmetic, so it is done here. */
  {
    const lum2 = (r, g, b) => {
      const ch = [r, g, b].map((v) => v / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const doHex2 = (h) => {
      const n = h.replace('#', '');
      return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
    };
    for (const brand of ['ithos', 'cathelier']) {
      const sheet = readFileSync(join(ROOT, 'src/styles/brands', `${brand}.css`), 'utf8');
      const bar = sheet.match(/--head-bg:\s*rgb\(\s*(\d+) (\d+) (\d+)\s*\/\s*([\d.]+)\s*\)/);
      if (!bar) { die(`${brand}.css: cannot read --head-bg as rgb(R G B / A)`); continue; }
      const a = Number(bar[4]);
      const chao = [1, 2, 3].map((i) => a * Number(bar[i]));   // a barra sobre PRETO
      /* Os tons que o cabeçalho realmente pinta: os ícones, a palavra ao lado
         dos traços e a porta para a outra loja, e o tom de passagem do rato. */
      for (const token of ['--ink', '--ink-soft', '--accent']) {
        const m = sheet.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
        if (!m) { die(`${brand}.css: cannot read ${token}`); continue; }
        const [hi, lo] = [lum2(...chao), lum2(...doHex2(m[1]))].sort((x, y) => y - x);
        const r = (hi + 0.05) / (lo + 0.05);
        if (r < 4.5) {
          die(`${brand}: the frosted bar at ${a} opacity over a black frame reads `
            + `${r.toFixed(2)}:1 against ${token} (${m[1]}) — below 4.5:1. Raise --head-bg's `
            + 'opacity or darken that token');
        }
      }
    }
  }

  /* 2b. THE COVER'S FOUR LAYERS DECLARE THEIR ORDER.
         This one is not about tidiness, it is about a bug that fixed itself
         at the wrong moment. The layers share one grid cell, and without a
         z-index their paint order is emergent: an element whose opacity is
         BELOW 1 creates a stacking context and paints with the positioned
         boxes, above the veil, and the instant its opacity reaches exactly 1
         it stops creating one and drops below. So the film played bright for
         the 0.9s of its fade and went dark in a single frame at the end --
         measured, 0.99 rendered without the veil and 1.0 with it.
         Every layer therefore says where it belongs, and the veil has to sit
         above the film and below the words, or the whole contrast argument
         above is about a ground that is not on top of the picture. */
  {
    const ordem = ['cover__media', 'cover__film', 'cover__veil', 'cover__words'];
    const z = {};
    for (const nome of ordem) {
      const m = css.match(new RegExp(`\\.${nome}\\s*(?:,[^{]*)?\\{[^}]*?z-index:\\s*(-?\\d+)`, 's'));
      if (!m) {
        die(`shop.css: .${nome} declares no z-index. The cover's layers share one grid cell `
          + 'and an undeclared order changes by itself when an opacity transition lands on 1');
      } else z[nome] = Number(m[1]);
    }
    if (Object.keys(z).length === ordem.length) {
      for (let i = 1; i < ordem.length; i += 1) {
        if (z[ordem[i]] <= z[ordem[i - 1]]) {
          die(`shop.css: .${ordem[i]} (z-index ${z[ordem[i]]}) is not above `
            + `.${ordem[i - 1]} (z-index ${z[ordem[i - 1]]}) — the cover's layers are out of order`);
        }
      }
    }
  }

  /* 3b. THE LIST OF COVER WIDTHS IS WRITTEN TWICE, IN TWO LANGUAGES.
         scripts/renditions.py decides which renditions get WRITTEN and
         src/build.mjs decides which get PROMISED in the srcset. They have
         always been two copies; nothing noticed because they happened to
         agree. The day they stop, the failure is a promise to a file that was
         never written -- 548 broken references, which this project has already
         shipped once. */
  {
    const py = readFileSync(join(ROOT, 'scripts/renditions.py'), 'utf8')
      .match(/^COVER_WIDTHS = \(([^)]*)\)/m);
    const js = readFileSync(join(ROOT, 'src/build.mjs'), 'utf8')
      .match(/^const COVER_WIDTHS = \[([^\]]*)\]/m);
    if (!py || !js) {
      die('guards: cannot read COVER_WIDTHS from renditions.py and build.mjs, so the two '
        + 'copies of that list cannot be checked against each other');
    } else {
      const nums = (t) => t.split(',').map((x) => x.trim()).filter(Boolean).join(' ');
      if (nums(py[1]) !== nums(js[1])) {
        die(`COVER_WIDTHS disagree: renditions.py writes [${nums(py[1])}] and build.mjs `
          + `promises [${nums(js[1])}]`);
      }
    }
  }

  /* 4. THE BAR'S BACKGROUND BELONGS TO ONE FILE.
        A brand file that declares its own `.head { background }` outranks the
        shared rule and silently undoes the floating header in ONE of the two
        shops. That is precisely what cathelier.css did, and nothing could have
        told anybody: both shops build, both pass, and only one changed. */
  for (const brand of ['ithos', 'cathelier']) {
    const sheet = readFileSync(join(ROOT, 'src/styles/brands', `${brand}.css`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = sheet.match(/\[data-brand='[a-z]+'\]\s+\.head\s*\{[^}]*background[^}]*\}/);
    if (rule) {
      die(`${brand}.css: this file declares a background on .head — it outranks the shared rule `
        + 'and would leave the bar solid in this shop and floating in the other');
    }
  }

  /* 5. THE FLOATING STATE IS NOT MOTION, AND MUST NOT BE GATED AS IF IT WERE.
        The shrink is motion and lives inside the reduced-motion gate, which is
        right. The background is a STATE: a reader who asked for less motion
        still wants a bar that is transparent at the top and solid below it,
        they just want it without the fade. Gating the state itself would leave
        them with a permanently transparent bar over the cover, forever, and no
        check anywhere. The floor below is the other half: if the rule is ever
        deleted, this dies instead of quietly passing on an empty list. */
  {
    const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const portoes = [...semComentarios.matchAll(/@media \(prefers-reduced-motion: no-preference\)\s*\{/g)]
      .map((m) => {
        let i = m.index + m[0].length, depth = 1;
        while (i < semComentarios.length && depth > 0) {
          if (semComentarios[i] === '{') depth += 1;
          if (semComentarios[i] === '}') depth -= 1;
          i += 1;
        }
        return [m.index, i];
      });
    const estados = [...semComentarios.matchAll(/html\[data-scrolled='no'\]/g)];
    if (!estados.length) {
      die("shop.css: nothing keys on html[data-scrolled='no'] — the header has no rule that "
        + 'takes its background away at the top, so the whole floating bar is gone');
    }
    for (const m of estados) {
      if (portoes.some(([a, b]) => m.index > a && m.index < b)) {
        die("shop.css: a html[data-scrolled='no'] rule sits inside the prefers-reduced-motion "
          + 'gate. That is a state, not motion: gating it leaves a reader who asked for less '
          + 'motion with a permanently transparent bar over the cover');
      }
    }
  }
}


/* --- every photograph a card can ask for is on disk ------------------------
   The hover cycle composes its addresses AT RUNTIME, by swapping the
   photograph's name inside the srcset the build wrote. Those URLs are in no
   HTML file, so scripts/check-output.mjs cannot see them -- it matches `src="`
   and never looks inside a `srcset=` at all. Nor can the browser battery: it
   only knows about an image once something has fetched it, and it never
   hovers.

   So `rm public/media/ithos/raposa/02-1000.avif` used to pass the build, the
   CI and the battery, and break the Fox card the moment a pointer rested on
   it. All 576 of them happen to exist today; the failure is the next
   photograph added without re-running scripts/renditions.py. */
/* UM RISCO PRÓPRIO PEDE UM AVISO PRÓPRIO. Os avisos gerais da cathelier
   aparecem em todas as peças; uma peça com ímanes, uma vela, um topo de bolo,
   vidro ou um fio para pendurar precisa do seu (gpsr.warnings), senão o
   regulamento de segurança (UE 2023/988, art. 19.º) fica por cumprir nessa
   ficha. Avisa-se, não se pára: a dona pode estar a meio de escrever. */
{
  const RISCOS = [[/íman|iman\b|ímanes/i, 'ímanes'], [/\bvela\b/i, 'vela'], [/topo de bolo/i, 'topo de bolo'], [/vidro/i, 'vidro'], [/pendurar/i, 'para pendurar']];
  for (const f of readdirSync(join(CONTENT, 'cathelier')).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
    const p = JSON.parse(readFileSync(join(CONTENT, 'cathelier', f), 'utf8'));
    if (!p.published) continue;
    const texto = `${p.name} ${p.summary ?? ''} ${p.text ?? ''}`;
    const proprios = avisosProprios(p);
    for (const [re, nome] of RISCOS) {
      if (re.test(texto) && !proprios.length) warnings.push(`cathelier/${f}: fala de ${nome} e não tem aviso de segurança próprio (gpsr.warnings)`);
    }
  }
}

/* O QUE ENTRA NUM ATRIBUTO TEM DE TER A FORMA DE UM NOME. A pasta e os nomes
   das fotografias vão para src e srcset, e o máximo de caracteres para um
   maxlength; o gerador escapa-os, mas o conteúdo é escrito pelo painel, e uma
   sessão roubada só pode mudar TEXTO -- nunca meter código no site. Vale para
   as duas marcas e para o que não está publicado (publicar é um clique). */
for (const brand of ['ithos', 'cathelier']) {
  for (const f of readdirSync(join(CONTENT, brand)).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
    const p = JSON.parse(readFileSync(join(CONTENT, brand, f), 'utf8'));
    if (p.photoFolder !== undefined && !/^[a-z0-9._-]{1,60}$/.test(String(p.photoFolder))) die(`${brand}/${f}: photoFolder "${p.photoFolder}" is not a plain folder name`);
    for (const n of p.photos ?? []) {
      if (typeof n !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(n)) die(`${brand}/${f}: photograph "${n}" is not a plain file name`);
    }
    for (const o of p.options ?? []) {
      if (o.max !== undefined && !(Number.isInteger(o.max) && o.max > 0 && o.max <= 500)) die(`${brand}/${f}: option "${o.id}" has max ${JSON.stringify(o.max)}, not a whole number of characters`);
    }
  }
}

{
  const PUB = join(ROOT, 'public', 'media');
  // What the card's frame asks for, and what the thumbnail strip asks for.
  const QUADRO = [200, 400, 600, 1000];
  const TIRA = [120, 200];
  let faltam = 0;
  const falta = [];
  for (const f of readdirSync(join(CONTENT, 'ithos')).filter((x) => x.endsWith('.json'))) {
    const p = JSON.parse(readFileSync(join(CONTENT, 'ithos', f), 'utf8'));
    if (!p.published) continue;
    for (const n of p.photos || []) {
      if (!/^[A-Za-z0-9._-]+$/.test(n)) {
        die(`ithos/${f}: photograph "${n}" has a character that would break the srcset`);
        continue;
      }
      /* NÃO a escada inteira: scripts/renditions.py recusa-se, com razão, a
         escrever um degrau maior do que o master, e cinco fotografias do
         estúdio são pequenas. Exigi-la era pedir ficheiros que o gerador nunca
         escreve -- e passava só porque sobras de uma geração anterior ainda
         estavam no disco. O que É defeito é um BURACO: ter 200 e 600 sem 400
         significa uma geração interrompida a meio. E os dois degraus de baixo
         têm de existir sempre, porque nenhum master é pequeno ao ponto de os
         não poder dar. */
      const presentes = QUADRO.filter((w) =>
        existsSync(join(PUB, 'ithos', p.photoFolder, `${n}-${w}.webp`)));
      const primeiroBuraco = QUADRO.findIndex((w, i) =>
        i < presentes.length && w !== presentes[i]);
      if (primeiroBuraco !== -1) {
        falta.push(`ithos/${p.photoFolder}/${n}: a ladder with a hole (${presentes.join(', ')})`);
        faltam++;
      }
      for (const w of presentes) {
        if (!existsSync(join(PUB, 'ithos', p.photoFolder, `${n}-${w}.avif`))) {
          falta.push(`ithos/${p.photoFolder}/${n}-${w}.avif (the webp is there, the avif is not)`);
          faltam++;
        }
      }
      for (const w of TIRA) {
        if (!existsSync(join(PUB, 'ithos', p.photoFolder, `${n}-${w}.webp`))) {
          falta.push(`ithos/${p.photoFolder}/${n}-${w}.webp`);
          faltam++;
        }
      }
    }
  }
  /* --- and the WHOLE family, which nothing else has ever looked at ----------
     The product page serves uncropped photographs from public/media/whole.
     check-output.mjs matches `src="` and never reads a srcset, so it sees one
     rung of each; the battery only knows an image once something fetched it.
     The ladder is derived from each master's own pixel size by the same
     function the build uses, so the two cannot come to disagree. */
  for (const [marca, pasta] of [['ithos', 'ithos'], ['cathelier', '_raw']]) {
    for (const f of readdirSync(join(CONTENT, marca)).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
      const p = JSON.parse(readFileSync(join(CONTENT, marca, f), 'utf8'));
      if (!p.published || !p.photoFolder) continue;
      for (const n of p.photos || []) {
        const pastaReal = marca === 'cathelier' && p.photoFolder === 'pool' ? '_raw' : p.photoFolder;
        const master = join(ROOT, 'photos', marca, pastaReal, `${n}.jpg`);
        if (!existsSync(master)) { falta.push(`${marca}/${f}: master ${n}.jpg`); faltam++; continue; }
        const key = `${marca}/${p.photoFolder}/${n}`;
        /* Um original que não é um JPEG legível (juntado no painel) é uma
           fotografia que falta, dita com o nome -- e não uma pilha de erro
           que ninguém sabe ler. scripts/cards.py e renditions.py passam-lhe à
           frente; é aqui que se decide se alguma página precisa dela. */
        let forma;
        try { forma = shapeOf(master); } catch {
          die(`${marca}/${f}: photograph "${n}" (photos/${marca}/${pastaReal}/${n}.jpg) is not a JPEG anyone can open — `
            + 'take it out of the product in the back office, or replace the file');
          continue;
        }
        for (const w of rungs(forma.w)) for (const ext of ['avif', 'webp']) {
          if (!existsSync(join(PUB, 'whole', `${key}-${w}.${ext}`))) { falta.push(`whole/${key}-${w}.${ext}`); faltam++; }
        }
      }
    }
  }

  if (faltam) {
    die(`${faltam} rendition(s) a page would ask for are not on disk — run `
      + `python3 scripts/renditions.py. Nothing else checks these: their `
      + `addresses are built at runtime or live inside a srcset, and neither `
      + `check-output.mjs nor the battery can see either. First few: `
      + falta.slice(0, 3).join(', '));
  }
}


/* --- the header shrink stays behind the reduced-motion gate ---------------
   A header that changes size as the page moves is motion, so a reader who
   asked for less of it gets a header that does not change size at all --
   doing it instantly instead of smoothly would be worse, not better.

   That only holds while EVERY rule that shrinks something sits inside the
   gate, and the trap is specificity: `[data-brand='ithos'] .head[data-shrunk]`
   outranks an ungated rule in shop.css, so one brand-file copy left outside
   would leave ithos sliding 96 -> 62 and stopping dead at 76 for exactly the
   readers who asked for no motion. The copies were deleted; this is what
   stops them coming back. */
{
  const folhas = ['base.css', 'shop.css', 'brands/ithos.css', 'brands/cathelier.css'];
  for (const f of folhas) {
    /* Comments out first, with their length preserved so the byte offsets
       still line up: this file explains the trap in prose, and a guard that
       cannot tell an explanation from a rule fires on its own documentation. */
    const css = readFileSync(join(ROOT, 'src/styles', f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
    // os intervalos de bytes de cada bloco `prefers-reduced-motion: no-preference`
    const portoes = [];
    for (const m of css.matchAll(/@media[^{]*prefers-reduced-motion:\s*no-preference[^{]*\{/g)) {
      let i = m.index + m[0].length, nivel = 1;
      while (i < css.length && nivel > 0) {
        if (css[i] === '{') nivel++;
        else if (css[i] === '}') nivel--;
        i++;
      }
      portoes.push([m.index, i]);
    }
    for (const m of css.matchAll(/\[data-shrunk=.yes.\]/g)) {
      const dentro = portoes.some(([a, b]) => m.index > a && m.index < b);
      if (!dentro) {
        die(`${f}: a rule with [data-shrunk='yes'] sits outside the `
          + `prefers-reduced-motion: no-preference gate — readers who asked for `
          + `no motion would get a half-shrunk header`);
      }
    }
  }
}


/* A warning and never a `pending`. `pending` means "the owner has not filled
   this in yet" and kills a live build; being out of stock is a deliberate,
   legitimate state that must not stop the shop from publishing. It is still
   said out loud every build, because a thing that quietly stays out of stock
   for a year is a thing nobody remembered to put back. */
for (const [o, n] of esgotados) {
  warnings.push(`${o}: unavailable on ${n} product${n > 1 ? 's' : ''} — nobody can `
    + `choose it, and the Worker refuses it if anyone tries`);
}

/* --- os logótipos dos métodos de pagamento --------------------------------
 *
 * Não são nossos e não podem ser redesenhados: o que está em assets/brand/pay/
 * é a obra-de-arte oficial, e a proveniência está no LEIA.md ao lado. Isto
 * verifica que os três continuam lá e continuam a ser desenhos.
 *
 * `existsSync` NÃO CHEGA: um ficheiro de zero bytes existe, e um `cp` que
 * falhou a meio deixa exactamente isso. Um <img> para um SVG vazio não dá erro
 * nenhum na página -- dá um espaço em branco do tamanho certo, que é a avaria
 * que ninguém repara. Por isso lê-se o conteúdo e exige-se que seja um SVG com
 * a proporção declarada, que é o número de que o CSS depende para os pôr todos
 * no mesmo tamanho óptico. */
{
  const esperado = {
    'mbway.svg': [480, 234],
    'multibanco.svg': [153.98, 181.88],
    'multibanco-horizontal.svg': [416, 88],
    'applepay.svg': [165.52107, 105.9651],
    'googlepay.svg': [41, 17],
    'googlepay-marca.svg': [1094, 742],
    'visa.svg': [295.2, 144],
    'mastercard.svg': [152.4, 108],
  };
  for (const [nome, [w, h]] of Object.entries(esperado)) {
    const caminho = join(ROOT, 'assets', 'brand', 'pay', nome);
    if (!existsSync(caminho)) {
      die(`assets/brand/pay/${nome} não existe — o método de pagamento fica sem logótipo`);
      continue;
    }
    const svg = readFileSync(caminho, 'utf8');
    if (svg.length < 400 || !/<svg[\s>]/i.test(svg)) {
      die(`assets/brand/pay/${nome} tem ${svg.length} bytes e não parece um SVG`
        + ' — um ficheiro vazio desenha um espaço em branco do tamanho certo, sem erro nenhum');
      continue;
    }
    /* A proporção é o que o CSS e o `marca()` de pages.mjs usam para calcular a
       largura a partir da altura. Se a obra-de-arte for trocada por outra com
       outra forma, as caixas ficam com o tamanho errado e ninguém liga os dois
       factos -- por isso morre aqui, com os dois números à frente. */
    /* A PROPORÇÃO PODE VIR DE DOIS SÍTIOS, e isto exigia só um.
       Os três primeiros ficheiros tinham `viewBox` e eu escrevi a guarda a
       contar com ela. O ficheiro oficial do Google Pay não tem nenhuma: traz
       `width="41" height="17"` e mais nada. A guarda matou a construção e a
       tentação era emendar o SVG -- que é exactamente o que o LEIA.md ao lado
       proíbe. Emenda-se a guarda: o browser também tira a proporção do par
       largura/altura, e é o que faz a imagem escalar bem com `height` em CSS. */
    const vb = /viewBox="([\d.\s-]+)"/i.exec(svg);
    let vw; let vh;
    if (vb) {
      [vw, vh] = vb[1].trim().split(/\s+/).map(Number).slice(2);
    } else {
      vw = Number((/\bwidth="([\d.]+)(?:px)?"/i.exec(svg) || [])[1]);
      vh = Number((/\bheight="([\d.]+)(?:px)?"/i.exec(svg) || [])[1]);
    }
    if (!Number.isFinite(vw) || !Number.isFinite(vh) || !vh) {
      die(`assets/brand/pay/${nome} não declara nem viewBox nem largura/altura `
        + '— sem proporção não há como calcular a caixa, e a imagem sai esticada');
      continue;
    }
    if (Math.abs(vw / vh - w / h) > 0.01) {
      die(`assets/brand/pay/${nome} mudou de forma: viewBox diz ${vw}x${vh}, `
        + `src/lib/pages.mjs conta com ${w}x${h} — acertar os dois ou a caixa fica do tamanho errado`);
    }
  }
  /* AS MARCAS DO RODAPÉ (shop.json, payment.marks; shell.mjs) são promessas:
     cada uma tem de ser de um meio que a loja diz aceitar (a mesma frase que o
     check-output compara com o cesto), e o MB WAY vem antes do Multibanco
     (regra da SIBS). */
  {
    const pay = JSON.parse(readFileSync(join(ROOT, 'content', 'settings', 'shop.json'), 'utf8')).payment ?? {};
    const metodos = String(pay.methods ?? '');
    const precisa = { mbway: /MB WAY/i, multibanco: /Multibanco/i, mastercard: /cart[ãa]o|card/i, visa: /cart[ãa]o|card/i, googlepay: /Google Pay/, applepay: /Apple Pay/ };
    const marks = Array.isArray(pay.marks) ? pay.marks : [];
    for (const m of marks) {
      if (!precisa[m]) die(`shop.json payment.marks: «${m}» não é uma marca conhecida (${Object.keys(precisa).join(', ')})`);
      else if (!precisa[m].test(metodos)) die(`shop.json payment.marks: «${m}» está no rodapé, mas a loja não diz aceitar esse meio («${metodos}»)`);
    }
    if (marks.includes('mbway') && marks.includes('multibanco') && marks.indexOf('mbway') > marks.indexOf('multibanco')) {
      die('shop.json payment.marks: o MB WAY tem de vir antes do Multibanco (regra da SIBS para os dois logótipos juntos)');
    }
  }
  /* E o LEIA.md, que é onde está escrito de onde vieram e que não se mexe
     neles. Sem ele, o ficheiro seguinte é substituído por um logótipo
     redesenhado à mão por alguém bem-intencionado. */
  if (!existsSync(join(ROOT, 'assets', 'brand', 'pay', 'LEIA.md'))) {
    die('assets/brand/pay/LEIA.md desapareceu — é o único sítio onde está a proveniência da obra-de-arte');
  }
}

/* --- os cartões de partilha levam o logótipo de HOJE ------------------------
 * O og:image de cada página é um cartão com o logótipo da cliente, desenhado
 * pelo scripts/share.py a partir de um PNG que o scripts/logos.mjs tirou do SVG
 * de assets/brand/. São três passos e só o último corre no CI -- por isso um
 * logótipo trocado em assets/brand/ ia para o site, no cabeçalho, e o WhatsApp
 * continuava a mostrar o antigo, sem nada a dizê-lo.
 *
 * O resumo do SVG viaja: logos.mjs escreve-o dentro do PNG (tEXt
 * «svg-sha256»), e o share.py dentro de cada cartão (o comentário do JPEG, a
 * «receita»: «<nome>=<resumo>» por logótipo). Aqui compara-se com o SVG que
 * está no disco. */
{
  const { createHash } = await import('node:crypto');
  const resumo = (nome) => createHash('sha256')
    .update(readFileSync(join(ROOT, 'assets', 'brand', `${nome}.svg`))).digest('hex').slice(0, 16);
  const hoje = { 'ithos-wordmark': resumo('ithos-wordmark'), cathelier: resumo('cathelier') };
  const refazer = 'node scripts/logos.mjs && python3 scripts/share.py --force';

  for (const [nome, sha] of Object.entries(hoje)) {
    const png = join(ROOT, 'scripts', 'share', `${nome}.png`);
    if (!existsSync(png)) { die(`scripts/share/${nome}.png não existe — ${refazer}`); continue; }
    const b = readFileSync(png);
    const m = b.toString('latin1', 0, Math.min(b.length, 4096)).match(/tEXtsvg-sha256\0([0-9a-f]{16})/);
    if (!m) die(`scripts/share/${nome}.png não diz de que SVG saiu — ${refazer}`);
    else if (m[1] !== sha) die(`scripts/share/${nome}.png saiu de outro ${nome}.svg — o logótipo mudou e os cartões de partilha ainda mostram o antigo: ${refazer}`);
  }

  /* O comentário de um JPEG (marcador FFFE), lido sem descodificar a imagem. */
  const comentario = (ficheiro) => {
    const b = readFileSync(ficheiro);
    for (let i = 2; i + 4 <= b.length && b[i] === 0xFF;) {
      const marca = b[i + 1];
      if (marca === 0xDA) break;                    // começo dos dados: não há mais cabeçalhos
      const tam = b.readUInt16BE(i + 2);
      if (marca === 0xFE) return b.toString('latin1', i + 4, i + 2 + tam);
      i += 2 + tam;
    }
    return '';
  };
  const cartoes = ['ithos', 'cathelier', 'ithos-cathelier'].map((t) => join(ROOT, 'assets', 'brand', `share-${t}.jpg`));
  const pasta = join(ROOT, 'public', 'media', 'partilha');
  const andar = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory()
    ? andar(join(d, e.name)) : e.name.endsWith('.jpg') && cartoes.push(join(d, e.name))));
  if (existsSync(pasta)) andar(pasta);
  const velhos = [];
  for (const c of cartoes) {
    const onde = c.slice(ROOT.length + 1);
    if (!existsSync(c)) { die(`${onde} não existe — python3 scripts/share.py`); continue; }
    const pares = [...comentario(c).matchAll(/([a-z-]+)=([0-9a-f]{16})/g)].filter(([, nome]) => nome in hoje);
    if (!pares.length || pares.some(([, nome, sha]) => hoje[nome] !== sha)) velhos.push(onde);
  }
  if (velhos.length) {
    die(`${velhos.length} cartão(ões) de partilha com um logótipo que já não é o de assets/brand/ (${velhos.slice(0, 3).join(', ')}) — ${refazer}`);
  }
}

/* --- os preços de revenda nunca são públicos ------------------------------
   Vivem no KV do Worker e em mais lado nenhum. Este repositório é PÚBLICO, e o
   catálogo gerado é servido a toda a gente: um campo de revenda num produto
   ficava à vista, e no histórico do git para sempre, mesmo depois de apagado.
   O sítio óbvio para o pôr, no backoffice que há-de vir, é o formulário do
   produto -- que grava aqui. Esta guarda é o que impede esse dia. Procura
   CHAVES, não texto: as condições de venda falam de revendedores, e devem. */
{
  const suspeita = /revend|reseller|wholesale|trade|desconto/i;
  const achados = [];
  const varrer = (valor, caminho, onde) => {
    if (Array.isArray(valor)) { valor.forEach((v, i) => varrer(v, `${caminho}[${i}]`, onde)); return; }
    if (!valor || typeof valor !== 'object') return;
    for (const [k, v] of Object.entries(valor)) {
      if (suspeita.test(k)) achados.push(`${onde}: ${caminho}.${k}`);
      varrer(v, `${caminho}.${k}`, onde);
    }
  };
  const pastas = [join(CONTENT, 'ithos'), join(CONTENT, 'cathelier'), join(CONTENT, 'settings')];
  for (const pasta of pastas) {
    if (!existsSync(pasta)) continue;
    for (const f of readdirSync(pasta).filter((x) => x.endsWith('.json'))) {
      try { varrer(JSON.parse(readFileSync(join(pasta, f), 'utf8')), f.replace('.json', ''), `content/${pasta.split('/').pop()}/${f}`); }
      catch { /* um JSON partido é assunto de outra guarda */ }
    }
  }
  const dados = join(ROOT, 'public', 'data');
  if (existsSync(dados)) {
    for (const f of readdirSync(dados).filter((x) => /^catalogue\..+\.json$/.test(x))) {
      try { varrer(JSON.parse(readFileSync(join(dados, f), 'utf8')), 'catálogo', `public/data/${f}`); } catch { /* idem */ }
    }
  }
  if (achados.length) {
    die(`um campo que parece de revenda está no conteúdo público — os preços de revenda vivem só no Worker:\n    ${achados.slice(0, 8).join('\n    ')}`);
  }
}

/* --- o aviso harmonizado da garantia legal não se edita ------------------
   Regulamento de Execução (UE) 2025/1960, anexo I, nota 1: nenhum elemento do
   aviso pode ser editado. Os ficheiros em assets/legal/ são os da Comissão,
   byte a byte, e o SHA-256 de cada um está aqui e no LEIA.md de lá. Um SVG
   «melhorado» -- recolorido para a marca, recortado, com um logótipo -- deixa
   de ser o aviso, e esta guarda é o que o impede de ir para o ar. */
{
  const { createHash } = await import('node:crypto');
  const OFICIAIS = {
    'aviso-garantia-legal-pt.svg': '9069bb0bc5e9f3cf655579038be5646181cc5447a25f3f8ccf2d018eacba0ac1',
    'aviso-garantia-legal-en.svg': 'd1b4293b75637022b582b3025f789d292e1c845660a0460d855bbe523b9763f7',
    'aviso-garantia-legal-pt.pdf': 'b145a3014984f474d9bb81c60b5a492a376e64e55695eb089f0554adaa752877',
    'aviso-garantia-legal-en.pdf': '620b88ee6f916ca6925d6381c60848429575e32977b55d8ce56e37936dfa73be',
  };
  for (const [nome, sha] of Object.entries(OFICIAIS)) {
    const f = join(ROOT, 'assets', 'legal', nome);
    if (!existsSync(f)) { die(`assets/legal/${nome} desapareceu — é o aviso harmonizado oficial da garantia legal`); continue; }
    const tem = createHash('sha256').update(readFileSync(f)).digest('hex');
    if (tem !== sha) {
      die(`assets/legal/${nome} não é o ficheiro oficial da Comissão (SHA-256 ${tem.slice(0, 12)}…, esperado ${sha.slice(0, 12)}…) — `
        + 'o aviso não se edita (Reg. de Execução (UE) 2025/1960, anexo I, nota 1)');
    }
  }
  if (!existsSync(join(ROOT, 'assets', 'legal', 'LEIA.md'))) {
    die('assets/legal/LEIA.md desapareceu — é onde está de onde vieram os ficheiros do aviso e porque não se editam');
  }
}

/* --- as fotografias da dona ------------------------------------------------
   content/settings/oficina.json diz quais são a do bloco «Olá» e a da página
   Sobre (src/lib/oficina.mjs). O painel troca-as; esta guarda confere que o
   ficheiro tem a forma que o Worker lê (photoFolder «oficina» e duas
   fotografias) e que os dois originais existem -- sem eles, o CI não faz as
   versões web e a página aponta para ficheiros que não há. Uma cor de
   quadradinho (o `colour` de um modelo) tem de ser #rrggbb: o site deixa cair
   outra coisa, e o quadradinho desaparecia sem ninguém saber porquê. */
{
  const f = join(CONTENT, 'settings', 'oficina.json');
  let s = null;
  try { s = JSON.parse(readFileSync(f, 'utf8')); } catch { die('content/settings/oficina.json falta ou não é JSON — diz quais são as fotografias da dona (src/lib/oficina.mjs)'); }
  if (s) {
    if (s.photoFolder !== 'oficina') die('content/settings/oficina.json: photoFolder tem de ser «oficina»');
    for (const [k, max] of [['titulo', 60], ['texto', 1200], ['assinatura', 40], ['fotoInicio', 200], ['fotoSobre', 200], ['fotoOrcamento', 200]]) {
      const v = s.textos?.[k];
      if (v !== undefined && (typeof v !== 'string' || v.length > max)) die(`content/settings/oficina.json: textos.${k} tem de ser um texto até ${max} caracteres`);
    }
    /* Duas, e uma terceira opcional: a do bloco do orçamento da página inicial
       da cathelier (20 out 2026). */
    if (!Array.isArray(s.photos) || s.photos.length < 2 || s.photos.length > 3) die('content/settings/oficina.json: photos tem de ter duas fotografias (a da página inicial e a da página Sobre), e uma terceira opcional (a do bloco do orçamento da cathelier)');
    else {
      for (const n of s.photos) {
        if (!/^[A-Za-z0-9._-]{1,80}$/.test(String(n)) || !existsSync(join(ROOT, 'photos', 'ithos', 'oficina', `${n}.jpg`))) {
          die(`content/settings/oficina.json: a fotografia «${n}» não está em photos/ithos/oficina/`);
        }
      }
    }
    /* O enquadramento («Ajustar» no painel): vai para um style, por isso só
       dois números entre 0 e 100, ou null para o do CSS. */
    if (s.enquadramento !== undefined) {
      const bom = (x) => x === null || (typeof x === 'string' && /^(?:100|\d{1,2}(?:\.\d)?)% (?:100|\d{1,2}(?:\.\d)?)%$/.test(x));
      if (!Array.isArray(s.enquadramento) || s.enquadramento.length > 3 || !s.enquadramento.every(bom)) {
        die('content/settings/oficina.json: enquadramento é uma lista de até três posições como «50% 22%» (ou null)');
      }
    }
  }
  for (const marca of ['ithos', 'cathelier']) {
    const pasta = join(CONTENT, marca);
    if (!existsSync(pasta)) continue;
    for (const x of readdirSync(pasta).filter((y) => y.endsWith('.json') && !y.startsWith('_'))) {
      let p;
      try { p = JSON.parse(readFileSync(join(pasta, x), 'utf8')); } catch { continue; }
      for (const o of p.options || []) {
        for (const v of o.values || []) {
          if (v.colour != null && v.colour !== '' && !/^#[0-9a-f]{6}$/i.test(String(v.colour))) {
            die(`content/${marca}/${x}: a cor «${v.colour}» de «${v.name}» não é #rrggbb`);
          }
          /* UM CONJUNTO (`pieces`, 21 nov 2026): quantas peças leva a escolha.
             Entra nos portes das encomendas pequenas e no desconto de
             revendedor, no cesto e no Worker -- um número que não o seja
             contava uma peça e cobrava outra coisa. Só numa escolha que soma
             ao preço: um conjunto que não custa mais é uma peça só. */
          if (v.pieces !== undefined) {
            if (!(Number.isInteger(v.pieces) && v.pieces >= 2 && v.pieces <= 1000)) die(`content/${marca}/${x}: «${v.name}» diz que leva «${v.pieces}» peças — um número inteiro de 2 a 1000`);
            else if (!(Number(v.extra) > 0)) warnings.push(`content/${marca}/${x}: «${v.name}» é um conjunto de ${v.pieces} peças mas não soma nada ao preço`);
          }
        }
      }
    }
  }
}

/* --- legal-comum: identificação e fichas, a AVISAR ------------------------
   As guardas da biblioteca (legal-comum/, verificarIdentificacao e
   verificarProduto) correm aqui em modo «avisar»: dizem o que falta e nunca
   param a publicação nem escondem uma peça -- quem decide é a dona. As que
   param são as de cima. */
{
  const { verificarIdentificacao, verificarProduto } = await import('../legal-comum/index.mjs');
  const formas = { 'empresária em nome individual': 'eni', 'empresário em nome individual': 'eni' };
  const id = verificarIdentificacao({
    nome: identity.legalName,
    formaJuridica: formas[String(identity.legalForm ?? '').trim().toLowerCase()] ?? identity.legalForm,
    nif: identity.taxNumber,
    morada: [identity.street, [identity.postcode, identity.town].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    email: identity.email,
    telefone: identity.phone,
  }, { modo: 'avisar', ecra: 'content/settings/identity.json' });
  for (const x of id.problemas) warnings.push(`identificação (legal-comum): ${x.mensagem}`);

  const shopLegal = read('settings/shop.json');
  const fabricante = {
    nome: identity.legalName,
    morada: [identity.street, [identity.postcode, identity.town].filter(Boolean).join(' '), identity.country].filter(Boolean).join(', '),
    email: identity.email,
  };
  const semReferencia = { ithos: [], cathelier: [] };
  for (const marca of ['ithos', 'cathelier']) {
    const pasta = join(CONTENT, marca);
    if (!existsSync(pasta)) continue;
    for (const x of readdirSync(pasta).filter((y) => y.endsWith('.json') && !y.startsWith('_'))) {
      let p;
      try { p = JSON.parse(readFileSync(join(pasta, x), 'utf8')); } catch { continue; }
      if (p.published === false) continue;
      const r = verificarProduto({
        nome: p.name, preco: p.price, fabricante,
        referencia: p.gpsr?.type,
        avisos: [...avisosProprios(p), ...(marca === 'ithos' ? shopLegal.safetyIthos ?? [] : shopLegal.safetyCathelier ?? [])],
        /* O aviso da retoma diz-se no cesto, com um candeeiro lá dentro, e nas condições (desde 8 nov 2026 já não na ficha). */
        retoma: marca === 'ithos',
      }, { categoria: marca === 'ithos' ? 'eee' : 'geral', modo: 'avisar' });
      for (const q of r.problemas) {
        if (q.campo === 'referencia') semReferencia[marca].push(p.name || x);
        else warnings.push(`ficha (legal-comum) content/${marca}/${x}: ${q.mensagem}`);
      }
    }
  }
  for (const [marca, nomes] of Object.entries(semReferencia)) {
    if (nomes.length) {
      warnings.push(`fichas sem referência do produto (Regulamento (UE) 2023/988, art. 19.º) em ${marca}: ${nomes.length} — `
        + `${nomes.slice(0, 6).join(', ')}${nomes.length > 6 ? ', …' : ''} (painel: «Referência» de cada peça)`);
    }
  }
}

/* --- report --------------------------------------------------------------- */
for (const w of warnings) console.warn(`  warning: ${w}`);
if (deaths.length) {
  console.error('\nTHE BUILD STOPPED. An incomplete shop published is worse than one that does not publish.\n');
  for (const d of deaths) console.error(`  · ${d}`);
  console.error('');
  process.exit(1);
}
if (PREVIEW) console.log('\n  PREVIEW: the shop stays out of the index and nobody can pay.\n');
console.log(`  guards: ${counted.ithos} lamps, ${counted.cathelier} pieces — all consistent`
  + `${warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? 's' : ''})` : ''}`);
