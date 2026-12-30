/* ===========================================================================
   The shop, client side. No framework, no build step, no dependencies.
   ===========================================================================
   The basket holds ids, quantities and option ids. It never holds a price.
   Prices are recomputed by the Worker from the catalogue file, which is named
   after the hash of its own contents — so a basket built against an old
   catalogue is refused rather than silently repriced. */

/* The site's visits: the page and where people came from. No cookies, and nothing kept in the browser. Reloading or going back is not another visit. */
try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: /^(reload|back_forward)$/.test((performance.getEntriesByType('navigation')[0] || {}).type) ? location.hostname : document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) { /* counting never breaks the page */ }

/* Filled in by the build. Empty on the real domain, '/ithos-cathelier' when
   the site is served from a GitHub project page. Every URL this file builds
   has to carry it. */
const BASE = '';
/* Filled in by the build too. Empty means the shop cannot take money, and the
   checkout button says so rather than failing silently. */
const API = '';
/* Filled in by the build from src/lib/redirects.mjs: an old filter word, shared
   before the collections changed, and the one it became. */
const FRAGMENTOS_ANTIGOS = {};

/* AS FRASES VÊM DE FORA, NA LÍNGUA DA PÁGINA.
   Este ficheiro é um só para o site todo; o que ele escreve no ecrã está em
   window.TEXTOS, que /assets/textos.<língua>.<hash>.js enche antes dele (sai
   de src/i18n/<língua>/js.json, e as chaves vão sem o «js.»). Uma frase que
   falte não pode partir a loja: aparece entre colchetes, que se vê, e deixa um
   erro na consola, que se procura -- mas o botão continua a funcionar.
   `hasOwn` e não `TEXTOS[chave]`: o objecto herda do Object.prototype, e a
   chave «constructor» devolvia uma função em vez de dizer que falta. */
const frasesEmFalta = new Set();
function tj(chave, vars) {
  try {
    const textos = window.TEXTOS;
    const s = textos && typeof textos === 'object' && Object.hasOwn(textos, chave) ? textos[chave] : undefined;
    if (typeof s !== 'string') {
      if (!frasesEmFalta.has(chave)) {
        frasesEmFalta.add(chave);
        console.error(`i18n: não há a frase «${chave}» em window.TEXTOS`);
      }
      return `[${chave}]`;
    }
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s;
  } catch (e) {
    console.error(`i18n: a frase «${chave}» não se deixou escrever`, e);
    return `[${chave}]`;
  }
}
/** Singular e plural: lê «<chave>.um» ou «<chave>.varios», com {n}. */
const tjn = (chave, n, vars = {}) => tj(`${chave}.${n === 1 ? 'um' : 'varios'}`, { n, ...vars });

/* A LÍNGUA E O PREFIXO DA PÁGINA. A língua da raiz não leva prefixo; as outras
   vivem em /<língua>/, e o <html> di-lo em data-prefixo. As moradas de PÁGINAS
   que este ficheiro constrói levam-no, a par do BASE; as de /media/, /data/ e
   /assets/ não, porque são os mesmos ficheiros para todas as línguas. */
const LINGUA = (document.documentElement.lang || '').toLowerCase().split('-')[0];
const PREFIXO = document.documentElement.dataset.prefixo || '';
const pagina = (caminho) => `${BASE}${PREFIXO}${caminho}`;
/* As datas por extenso: o inglês da loja é o britânico («24 September 2026»);
   as outras línguas usam o atributo lang tal como vem («pt-PT»). */
const LOCALE_DATAS = LINGUA === 'en' ? 'en-GB' : (document.documentElement.lang || 'en-GB');

/* A morada da página de pagamento vem do Worker, absoluta e SEM língua: o
   Worker não sabe em que língua o comprador está. Se for uma morada deste
   site, ganha aqui o prefixo da página; uma morada de fora -- o formulário do
   cartão, o Pay by Link -- passa como veio. */
function naLingua(url) {
  if (!PREFIXO) return url;
  try {
    const u = new URL(url, location.href);
    if (u.origin !== location.origin || !u.pathname.startsWith(`${BASE}/`)
      || u.pathname.startsWith(`${BASE}${PREFIXO}/`)) return url;
    u.pathname = `${BASE}${PREFIXO}${u.pathname.slice(BASE.length)}`;
    return u.href;
  } catch { return url; }
}

/* O PREÇO ESCREVE-SE COMO A LÍNGUA O ESCREVE: «€24,00» em inglês e «24,00 €»
   em português. A vírgula decimal é a da loja nas duas; o sítio do símbolo é
   a frase «euros» do dicionário. */
const dinheiro = (n) => tj('euros', { n: Number(n).toFixed(2).replace('.', ',') });

/* O NOME DA PEÇA NA LÍNGUA DA PÁGINA. O catálogo é um só, na língua de origem,
   porque é dele que o Worker tira preços e nomes para os emails; os nomes nas
   outras línguas viajam ao lado, em cat.i18n[<língua>][<slug>]. Na língua de
   origem não há i18n, e o que falte numa tradução fica com o nome de origem. */
const proprio = (o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined);
const traducaoDe = (cat, slug) => proprio(proprio(cat?.i18n, LINGUA), slug);
const opcaoTraduzida = (cat, slug, o) => proprio(proprio(traducaoDe(cat, slug), 'options'), o.id);
const nomeDaPeca = (cat, slug, p) => proprio(traducaoDe(cat, slug), 'name') || p.name;
const nomeDaOpcao = (cat, slug, o) => proprio(opcaoTraduzida(cat, slug, o), 'name') || o.name;
const nomeDoValor = (cat, slug, o, v) => proprio(proprio(opcaoTraduzida(cat, slug, o), 'values'), v.id) || v.name;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const BASKET = 'ic-basket-v1';
const MAP_OK = 'ic-map-v1';

const read = (k, fallback) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; }
  catch { return fallback; }                 // private window, blocked storage
};
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* nothing to do */ } };

const basket = () => read(BASKET, { country: 'PT', lines: [] });
const setBasket = (b) => { save(BASKET, b); paintCount(); };

function paintCount() {
  const n = basket().lines.reduce((t, l) => t + l.qty, 0);
  for (const el of $$('[data-cart-count]')) {
    el.textContent = n ? String(n) : '';
    el.dataset.empty = n ? 'no' : 'yes';
  }
}

let catalogueCache;
async function catalogue() {
  if (catalogueCache) return catalogueCache;
  const hash = (await (await fetch(`${BASE}/data/catalogue-current.txt`)).text()).trim();
  catalogueCache = await (await fetch(`${BASE}/data/catalogue.${hash}.json`)).json();
  catalogueCache.hash = hash;
  return catalogueCache;
}

/* --- resellers ---------------------------------------------------------------
   A reseller signs in on /resellers/ (their NIF, then a button or a code from
   an email) and gets a signed session. With it, every page asks the Worker for
   the reseller's discount per piece and paints it next to the retail price.

   NOTHING HERE IS TRUSTED FOR MONEY. The discounts are shown so the reseller
   can see them; the price that is charged is worked out again by the Worker,
   which checks the session, that the reseller is still active, and that the
   order carries their NIF.

   Where the session lives: sessionStorage, which ends with the tab -- so a
   shop's counter tablet does not keep showing the reseller's margin to the
   next customer. localStorage only if they tick "keep me signed in", which
   comes unticked: remembering someone on a device is theirs to ask for.
   A visitor who never signs in has nothing written on their device and
   costs the Worker no request at all. */
const REVENDA = 'ic-revenda-v1';

function sessaoRevenda() {
  for (const nome of ['sessionStorage', 'localStorage']) {
    try {
      const v = JSON.parse(window[nome].getItem(REVENDA) || 'null');
      if (v && typeof v.sessao === 'string') return v;
    } catch { /* storage blocked: behave as signed out */ }
  }
  return null;
}

function guardarRevenda(dados, manter) {
  try { window[manter ? 'sessionStorage' : 'localStorage'].removeItem(REVENDA); } catch { /* nothing to clear */ }
  try { window[manter ? 'localStorage' : 'sessionStorage'].setItem(REVENDA, JSON.stringify({ ...dados, manter: Boolean(manter) })); } catch { /* storage blocked */ }
}

function esquecerRevenda() {
  for (const nome of ['sessionStorage', 'localStorage']) {
    try { window[nome].removeItem(REVENDA); } catch { /* nothing to clear */ }
  }
  Object.assign(revenda, { activa: false, sessao: null, nif: null, firma: null, versao: null, descontos: {}, stock: null });
}

/* `escaloes`: os descontos de cada escalão pelo valor da encomenda ([{ desde,
   descontos }], o Worker já os dá em cêntimos por peça); `mapa`, os do escalão
   que o cesto alcançou (null fora do cesto: as fichas mostram os de base). */
const revenda = { activa: false, sessao: null, nif: null, firma: null, versao: null, descontos: {}, escaloes: [], mapa: null, stock: null };

/* Asks the Worker for this reseller's discounts. A 401 means the session ended
   -- expired, signed out elsewhere, or the shop switched the reseller off --
   and the page quietly goes back to retail. */
async function carregarRevenda({ fresco = false } = {}) {
  const s = sessaoRevenda();
  if (!s || !API) return revenda;
  try {
    const r = await fetch(`${API}/revenda/precos`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessao: s.sessao, fresco }),
    });
    if (r.status === 401) {
      esquecerRevenda();
      avisarDepois(tj('revenda.sessaoTerminou'));
      avisoRevenda();
      return revenda;
    }
    if (!r.ok) return revenda;
    const j = await r.json();
    Object.assign(revenda, {
      activa: true, sessao: s.sessao, nif: j.nif, firma: j.firma, versao: j.versao, descontos: j.descontos || {},
      escaloes: Array.isArray(j.escaloes) ? j.escaloes.filter((e) => Number(e?.desde) > 0 && e.descontos && typeof e.descontos === 'object') : [],
      /* How many of each lamp are free. Only resellers get the numbers -- the
         owner's rule; everyone else is told "in stock" or "out of stock". */
      stock: j.stock && typeof j.stock === 'object' ? j.stock : null,
    });
  } catch { /* offline: stay on retail rather than guess */ }
  return revenda;
}
let revendaPronta = null;
/* After a 409 from the checkout the page asks for the table fresh, or a copy
   the Worker kept for a minute would show the old version again. */
let revendaFresca = false;
try { revendaFresca = sessionStorage.getItem('ic-revenda-fresca') === '1'; sessionStorage.removeItem('ic-revenda-fresca'); } catch { /* storage blocked */ }
const esperarRevenda = () => (revendaPronta ??= carregarRevenda({ fresco: revendaFresca }));

/** The discount on one piece, in euros, or 0. `preco` is ALWAYS the product's
 *  base price, `p.price` -- the same condition the Worker applies. */
/* OS PREÇOS POR QUANTIDADE (src/lib/quantidades.mjs; a mesma conta no
   Worker, catalogue.js): o escalão conta TODAS as linhas da mesma peça, e vale
   para todas as unidades. O cesto e o total da ficha usam-na. */
/* OS CAMPOS CONDICIONAIS (`onlyWith`): um campo que só conta quando outra
   escolha tem um destes valores. A mesma regra do Worker (catalogue.js). */
function aplica(o, opcoes) {
  const c = o.onlyWith;
  return !c || (Array.isArray(c.values) && c.values.map(String).includes(String((opcoes || {})[c.option] ?? '')));
}

function precoParaQuantidade(p, qtd) {
  let preco = p.price;
  for (const t of (p.quantityPrices || []).slice().sort((a, b) => a.from - b.from)) if (qtd >= t.from) preco = t.price;
  return preco;
}

function descontoDe(slug, preco) {
  if (!revenda.activa) return 0;
  const d = ((revenda.mapa || revenda.descontos)[slug] || 0) / 100;
  return d > 0 && d < preco ? d : 0;
}

/* UM CONJUNTO PARA UM REVENDEDOR (a Cathia, 21 nov 2026: «dizemos que um deles
   é brinde, mas quando fazem a encomenda os 12 são contabilizados»). O
   desconto de revendedor sai do preço-base da peça, e as escolhas pagas somam
   pelo preço normal -- o conjunto dos 12 desejos (1,80 € + 16,20 €) ficava a
   17,55 € para um revendedor, mais caro do que as 12 bolas à unidade
   (12 × 1,35 €). Uma escolha que é um conjunto (`pieces`) leva o mesmo
   desconto, na mesma proporção do preço-base: 18 € a −25 % = 13,50 €. Em
   cêntimos, a mesma conta do Worker (src/catalogue.js, checkLine). */
function menosNoConjunto(v, d, preco) {
  if (!(Number.isInteger(v?.pieces) && v.pieces >= 2) || !(d > 0) || !(v.extra > 0)) return 0;
  return Math.round((Math.round(v.extra * 100) * Math.round(d * 100)) / Math.round(preco * 100)) / 100;
}

/* THE SAME "FROM" AS THE CARD, and as what the Worker charges: the base price
   plus the cheapest value still available in each required choice. It is
   fromPrice() in src/lib/ithos.mjs, again. The product page and the price list
   used p.price on its own -- identical today, but the day the owner sells out
   the small acorn the page would have announced a price nobody can pay. */
function desdeDe(p) {
  const haveable = (o) => {
    const on = o.values.filter((v) => v.available !== false);
    return on.length ? on : o.values;
  };
  return (p.options || []).filter((o) => o.type === 'choice' && o.required)
    .reduce((sum, o) => sum + Math.min(...haveable(o).map((v) => v.extra || 0)), p.price);
}

/* A notice that survives a reload. The checkout reloads the page when a
   reseller's session ends or their prices change, and a sentence written
   before the reload vanished with it -- the reseller saw retail prices come
   back and no word of why. */
const AVISO = 'ic-revenda-aviso';
function avisarDepois(texto) { try { sessionStorage.setItem(AVISO, texto); } catch { /* storage blocked */ } }
function avisoRevenda() {
  let texto = null;
  try { texto = sessionStorage.getItem(AVISO); sessionStorage.removeItem(AVISO); } catch { /* storage blocked */ }
  const main = $('main');
  if (!texto || !main) return;
  const nota = document.createElement('p');
  nota.className = 'rv-aviso';
  nota.setAttribute('role', 'status');
  nota.textContent = texto;
  main.prepend(nota);
}

const eurosRv = (n) => dinheiro(n);
const escRv = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* Paints the reseller's price on every card and on the product page, and a
   bar that says the mode is on. Retail stays on the page, labelled as the
   recommended retail price: the reseller sets their own (Reg. (EU) 2022/720,
   art. 4(a)). */
async function revendaNaPagina() {
  await esperarRevenda();
  if (!revenda.activa) return;
  document.documentElement.classList.add('is-reseller');

  const main = $('main');
  if (main && !$('[data-rv-bar]')) {
    const bar = document.createElement('div');
    bar.className = 'rv-bar';
    bar.dataset.rvBar = '';
    bar.innerHTML = `<span>${tj('revenda.barra', { firma: escRv(revenda.firma || revenda.nif) })}</span>
      <a href="${pagina('/resellers/')}">${escRv(tj('revenda.tabela'))}</a>
      <button type="button" data-rv-out>${escRv(tj('revenda.sair'))}</button>`;
    main.prepend(bar);
    $('[data-rv-out]', bar).addEventListener('click', () => { esquecerRevenda(); location.reload(); });
  }

  const cat = await catalogue().catch(() => null);
  for (const card of $$('article.card[data-product]')) {
    const p = cat?.products[card.dataset.product];
    if (!p) continue;
    const low = desdeDe(p);
    const d = descontoDe(card.dataset.product, p.price);
    const alvo = $('.card__price', card);
    /* A card with no reseller price says nothing: with the bar on top saying
       the mode is on, silence already means "no discount", and the same
       sentence under 24 of 26 cards was noise. The product page and the price
       list say it in words. */
    if (!alvo || !d || $('.rv-price', card)) continue;
    /* «Desde» quando o cartão o diz, e isto lê-se da FORMA do cartão e não da
       palavra: procurar «from» no texto deixava de funcionar no dia em que o
       cartão passasse a dizer «desde». Um candeeiro com preços diferentes
       leva o <span class="card__from">; uma peça da cathelier diz-o sempre. */
    const temDesde = p.brand === 'cathelier' || Boolean($('.card__from', alvo));
    alvo.insertAdjacentHTML('afterend',
      `<p class="rv-price">${tj(temDesde ? 'revenda.cartaoDesde' : 'revenda.cartao', { preco: eurosRv(low - d), desconto: eurosRv(d) })}</p>`);
  }

  const form = $('[data-product-form]');
  const preco = $('.product__price');
  if (form && preco && !$('.rv-price', preco.parentElement)) {
    const p = cat?.products[form.dataset.productId];
    if (p) {
      const d = descontoDe(form.dataset.productId, p.price);
      preco.insertAdjacentHTML('afterend', d
        ? `<p class="rv-price rv-price--big">${tj('revenda.ficha', { desconto: eurosRv(d), preco: eurosRv(desdeDe(p) - d) })}</p>`
        : `<p class="rv-price rv-price--none">${escRv(tj('revenda.fichaSemPreco'))}</p>`);
    }
  }
}

/* --- stock -------------------------------------------------------------------
   The owner's rules: a lamp in stock leaves the workshop in a few working days;
   one out of stock can still be bought, and is made -- three to four weeks.
   The public sees "in stock" or "out of stock"; only resellers see how many.

   NOTHING HERE DECIDES. The Worker reserves the unit at checkout, one buyer at
   a time, and that is the only answer that counts. The page asks so that what
   the buyer reads before paying is what they get; when the last one goes to
   someone else in between, the Worker says so (409) and the page tells the
   buyer and lets them choose to wait -- it never switches the lead time in
   silence.

   `null` means NOBODY COULD SAY (no Worker, offline) and is not "none": the
   page then shows the slow case, which is true of every lamp. */
let stockPromessa = null;
const stockPublico = () => (stockPromessa ??= (async () => {
  if (!API) return null;
  try {
    const r = await fetch(`${API}/stock`);
    if (!r.ok) return null;
    const j = await r.json();
    return new Set(Array.isArray(j.skus) ? j.skus : []);
  } catch { return null; }
})());

/** The stock units one choice of one product uses -- the Worker's `skusDe`,
    mirrored. A lamp uses itself; a model uses that model; "Both together"
    uses one of each. Cathelier pieces carry no `stock` and give null. */
function skusDaEscolha(p, options) {
  const st = p?.stock;
  if (!st) return null;
  const chave = st.option ? String((options || {})[st.option] ?? '') : '';
  const skus = st.skus?.[chave];
  return Array.isArray(skus) && skus.length ? skus : null;
}

/** A cathelier piece is always in stock (the owner, 22 Nov 2026: four weeks
    scared people, and she can do three to five days). It uses no shelf and
    leaves in the in-stock days -- the Worker says the same (catalogue.js,
    sempreEmStock). Only asked of something that has no stock units. */
const sempreEmStock = (p) => p?.brand === 'cathelier';

/** How many of a choice a reseller could take: the scarcest shelf it uses. */
const quantosHa = (skus, livres) => Math.min(...skus.map((k) => livres?.[k] ?? 0));

/* AS PEÇAS QUE A FICHA E O CESTO NO CARTÃO PARTILHAM (cestoNoCartao, 21 out
   2026): a escolha de um formulário, o preço de uma unidade com ela, a frase
   do prazo e o juntar ao cesto. Escritas uma vez, para os dois sítios nunca
   dizerem preços, prazos ou linhas do cesto diferentes. */

/** O que um formulário escolheu: { opção: valor }, pela ordem dos campos (a
    mesma das opções da peça -- o cesto junta linhas iguais comparando-as). Um
    campo desligado (condicional que não se aplica) ou vazio não conta. */
function escolhaDe(form, seletor = '[data-option]', chave = 'option') {
  const escolha = {};
  for (const el of $$(seletor, form)) {
    if (el.disabled) continue;
    if (el.type === 'radio' && !el.checked) continue;
    const v = String(el.value ?? '').trim();
    if (v) escolha[el.dataset[chave]] = v;
  }
  return escolha;
}

/** O preço de UMA unidade com a escolha feita: o escalão da quantidade, o preço
    de revendedor se for mais baixo, e as escolhas pagas por cima. A mesma conta
    do cesto e do Worker. */
function precoCada(p, slug, q, escolha) {
  const d = descontoDe(slug, p.price);
  let cada = Math.min(precoParaQuantidade(p, q), p.price - d);
  for (const o of p.options || []) {
    const v = escolha[o.id];
    if (v === undefined) continue;
    if (o.type === 'choice') {
      const x = (o.values || []).find((y) => String(y.id) === String(v));
      cada += (x?.extra || 0) - menosNoConjunto(x, d, p.price);
    } else cada += o.extra || 0;
  }
  return cada;
}

/** A frase do prazo para uma escolha: em stock (todas as prateleiras que ela
    gasta têm), sem stock, ou -- para um revendedor com sessão -- quantos há.
    `frases`: { stock, sem, dias }, as frases que o gerador escreveu. */
function fraseDoPrazo(p, escolha, ha, frases) {
  const skus = skusDaEscolha(p, escolha);
  if (skus && revenda.activa && revenda.stock) {
    const n = quantosHa(skus, revenda.stock);
    if (n > 0) return tj('stock.revendaFicha', { n, prazo: frases.dias });
  } else if (skus && ha && skus.every((k) => ha.has(k))) {
    return frases.stock;
  }
  return frases.sem;
}

/** Junta ao cesto: a mesma linha se lá estiver a mesma peça com as mesmas
    escolhas, nunca acima do tecto. Diz quantas ficaram e se o tecto cortou. */
function juntarAoCesto(slug, options, quantas, tecto) {
  const b = basket();
  const same = b.lines.find((l) => l.id === slug && JSON.stringify(l.options) === JSON.stringify(options));
  const antes = same ? same.qty : 0;
  if (same) same.qty = Math.min(tecto, same.qty + quantas);
  else b.lines.push({ id: slug, qty: quantas, options });
  setBasket(b);
  const ficaram = same ? same.qty : quantas;
  return { ficaram, cortou: ficaram < antes + quantas };
}

/** O que se diz por baixo de um botão de comprar com as vendas em pausa (ou
    antes de a loja abrir), com a data de regresso se a dona a escreveu. */
function notaDaPausa(cat) {
  const pausa = cat?.pausa;
  const ate = pausa?.ate ? new Intl.DateTimeFormat(LINGUA === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${pausa.ate}T00:00:00Z`)) : '';
  return pausa ? (ate ? tj('loja.pausaNotaAte', { data: ate }) : tj('loja.pausaNota')) : tj('loja.fechadaNota');
}

/* THE LINE UNDER THE PRICE on a lamp's page. It is drawn with the slow case
   and kept invisible while the script asks (html[data-js] in the CSS), so the
   reader never sees "Out of stock" turn into "In stock". It is shown after the
   answer, or after two and a half seconds whatever happens: a line that waits
   forever for a slow Worker is worse than the slow case. */
async function stockNaFicha() {
  const linha = $('[data-lead]');
  const form = $('[data-product-form]');
  if (linha && form) await ligarPrazo(linha, form);
}
/* A linha do prazo de um formulário: a da ficha, e a mesma no cesto no cartão. */
async function ligarPrazo(linha, form) {
  const texto = $('[data-lead-text]', linha);
  const mostrar = () => linha.setAttribute('data-lead-ready', '');
  const travao = setTimeout(mostrar, 2500);

  const [cat, ha] = await Promise.all([catalogue().catch(() => null), stockPublico(), esperarRevenda()]);
  const p = cat?.products[form.dataset.productId];
  const frases = { stock: linha.dataset.leadStock, sem: linha.dataset.leadNone, dias: linha.dataset.leadDays };
  const pintar = () => {
    if (texto) texto.textContent = fraseDoPrazo(p, escolhaDe(form), ha, frases);
  };
  pintar();
  clearTimeout(travao);
  mostrar();
  form.addEventListener('change', pintar);
}

/* What the basket last showed the buyer: `stock` or `encomenda`. The checkout
   sends it, and the Worker refuses (409) an order that was shown "in stock"
   and can no longer come from the shelf. After such a refusal it stays
   `encomenda` until the page reloads: the buyer has just been told. */
let prazoNoCesto = 'encomenda';
/* The shelves the Worker has just said are empty (the 409's `semStock`). They
   count as empty from then on, whatever an older answer said. `esgotouAgora`
   is for a 409 that named none: the whole basket is then made to order. */
const esgotados = new Set();
let esgotouAgora = false;
let reavaliarCesto = () => {};

/* --- o cupão -----------------------------------------------------------------
   O Renato, 26 out 2026: a dona cria cupões no painel, e o cliente escreve o
   código no cesto. Os códigos não estão no catálogo nem em lado nenhum do
   site (o repositório é público): o cesto pergunta ao Worker por UM código
   (POST /cupao) e guarda no próprio cesto o que ele dá. A conta faz-se aqui
   para mostrar o desconto antes de pagar, e é a mesma do Worker
   (src/cupoes.js, aplicarCupao) -- mas é a do Worker que se cobra. */
/* O código que o checkout leva: o do cupão que se aplica ao cesto pintado
   agora, ou null (sem cupão, ou um que não chega ao mínimo). */
let cupaoNoCheckout = null;

const diaPorExtenso = (d) => {
  try { return new Date(`${d}T12:00:00Z`).toLocaleDateString(LOCALE_DATAS, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch { return d; }
};

/* A mesma regra do Worker (src/cupoes.js, normalizarCodigo). */
const normalizarCodigo = (s) => {
  const c = String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{2,23}$/.test(c) ? c : null;
};

/* O que o Worker diz de um código, numa frase para o comprador. */
function fraseDoCupao(codigo, extra = {}) {
  const base = String(codigo ?? '').split(':')[0];
  if (base === 'coupon_exhausted') return tj('cupao.esgotado');
  if (base === 'coupon_expired') return tj('cupao.terminou');
  if (base === 'coupon_not_started') return extra.inicio ? tj('cupao.aindaNao', { data: diaPorExtenso(extra.inicio) }) : tj('cupao.desconhecido');
  if (base === 'coupon_not_for_resellers') return tj('cupao.revenda');
  if (base === 'coupon_minimum') return tj('cupao.naoChega');
  if (base === 'coupon_wrong_brand') return tj('cupao.naoChega');
  if (base === 'coupons_unavailable' || base === 'too_many_requests') return tj(base === 'too_many_requests' ? 'cupao.muitas' : 'cupao.semResposta');
  return tj('cupao.desconhecido');
}

/* A MESMA CONTA DO WORKER (src/cupoes.js, aplicarCupao), em cêntimos: o
   desconto sobre as peças da loja do cupão (ou todas), ao preço que se paga
   por elas; portes grátis num cupão de portes; e o total nunca abaixo de 1 €.
   Um cupão que não se aplica a este cesto (só de outra loja, ou abaixo do
   mínimo) devolve só a nota que o diz -- e o checkout não leva o código. */
function descontoDoCupao(cupao, linhas, shippingCents) {
  const elegiveis = linhas.filter((p) => !cupao.marca || p.brand === cupao.marca);
  if (!elegiveis.length) return { nota: tj(`cupao.soMarca.${cupao.marca}`, { codigo: cupao.codigo }) };
  const base = elegiveis.reduce((t, p) => t + Math.round(p.total * 100), 0);
  /* Os escalões (o vale para a próxima compra; aplicarCupao no Worker): o
     desconto sobe com o valor das peças, e o primeiro `desde` é um mínimo. */
  const escaloes = cupao.tipo === 'valor' && Array.isArray(cupao.escaloes) && cupao.escaloes.length
    ? [...cupao.escaloes].sort((a, b) => Number(a.desde) - Number(b.desde)) : null;
  const minimo = Math.round(Math.max(Number(cupao.minimo) || 0, escaloes ? Number(escaloes[0].desde) || 0 : 0) * 100);
  if (minimo && base < minimo) {
    return { nota: tj(cupao.marca ? `cupao.minimoMarca.${cupao.marca}` : 'cupao.minimo', { codigo: cupao.codigo, minimo: dinheiro(minimo / 100), falta: dinheiro((minimo - base) / 100) }) };
  }
  const goodsCents = linhas.reduce((t, p) => t + Math.round(p.total * 100), 0);
  let desconto = 0;
  let portes = shippingCents;
  let nota = '';
  if (cupao.tipo === 'percentagem') desconto = Math.round((base * cupao.valor) / 100);
  else if (cupao.tipo === 'valor') {
    let valor = cupao.valor;
    if (escaloes) {
      const chegou = escaloes.filter((x) => Math.round(Number(x.desde) * 100) <= base);
      valor = chegou[chegou.length - 1].valor;
      /* Diz quanto falta para o escalão seguinte: é o que leva a juntar uma peça. */
      const seguinte = escaloes[chegou.length];
      if (seguinte) {
        nota = tj(cupao.marca ? `cupao.escalaoMarca.${cupao.marca}` : 'cupao.escalao', {
          codigo: cupao.codigo, falta: dinheiro((Math.round(Number(seguinte.desde) * 100) - base) / 100), valor: dinheiro(Number(seguinte.valor)),
        });
      }
    }
    desconto = Math.min(Math.round(valor * 100), base);
  } else if (cupao.tipo === 'portes') portes = 0;
  const bruto = goodsCents + portes;
  desconto = Math.max(0, Math.min(desconto, bruto - 100));
  /* Sem efeito (portes grátis numa encomenda que já os tem, ou um desconto
     que o mínimo de 1 € come): não se manda, e não gasta um uso -- o Worker
     faz o mesmo (aplicarCupao, `semEfeito`). */
  if (desconto === 0 && portes === shippingCents) return { nota: cupao.tipo === 'portes' ? tj('cupao.jaGratis') : tj('cupao.naoChega') };
  return { aplica: true, desconto, portes, nota };
}

/* A tentativa anterior deste cesto com o mesmo cupão (o pagamento falhou e o
   comprador voltou): o uso que ela prendeu é dele (src/cupoes.js, reservar). */
const anteriorDoCupao = (cur, codigo) => (cur.cupaoReserva?.codigo === codigo ? cur.cupaoReserva.id : undefined);
/* O que o cesto mostrou, para o checkout recusar se o cupão mudou entretanto. */
const cupaoVisto = (c) => ({ tipo: c.tipo, valor: c.valor ?? null, marca: c.marca ?? null, minimo: c.minimo ?? null, escaloes: c.escaloes ?? null });

/* Pergunta ao Worker por um código. `definitivo`: o Worker respondeu que não
   serve (e o cesto deixa-o); sem rede, fica como estava. */
async function perguntarCupao(codigo, anterior) {
  if (!API) return { erro: tj('cupao.semResposta') };
  try {
    const r = await fetch(`${API}/cupao`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codigo, anterior }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.cupao) return { cupao: d.cupao };
    return { erro: fraseDoCupao(r.status === 429 ? 'too_many_requests' : d.error, d), definitivo: r.status === 404 || r.status === 409 };
  } catch { return { erro: tj('cupao.semResposta') }; }
}

/* --- «Avise-me quando voltar» (src/lib/avisar.mjs) ---------------------------
   A Cathia, 26 out 2026. Uma janela por página, que se abre do botão de uma
   escolha esgotada (um candeeiro sem stock vende-se por encomenda e não leva
   aviso, 27 out). O pedido vai ao Worker (POST /aviso), que confere tudo
   outra vez contra o catálogo: aqui só se diz o que ele respondeu. */
function avisoNaFicha() {
  const janela = $('[data-avisar]');
  if (!janela) return;
  const form = $('[data-avisar-form]', janela);
  const nota = $('[data-avisar-nota]', janela);
  const enviar = $('[data-avisar-enviar]', janela);
  const email = $('[name=email]', form);
  const nomeDoProduto = $('.product__detail h1')?.textContent.trim() ?? '';
  let pedido = null;
  const dizer = (texto, bom = false) => { nota.hidden = !texto; nota.textContent = texto || ''; nota.classList.toggle('avisar__nota--bom', bom); };
  const abrir = (p, oQue) => {
    pedido = p;
    $('[data-avisar-o-que]', janela).textContent = oQue;
    form.classList.remove('avisar__form--feito');
    enviar.disabled = false;
    dizer('');
    janela.showModal();
    email.focus();
  };
  /* Um toque no fundo escuro é um toque no próprio <dialog>: fecha. */
  janela.addEventListener('click', (ev) => { if (ev.target === janela) janela.close(); });
  for (const b of $$('[data-avisar-opcao]')) {
    b.addEventListener('click', () => abrir({ opcao: b.dataset.avisarOpcao, valor: b.dataset.avisarValor },
      tj('avisar.oQue', { nome: nomeDoProduto, valor: b.dataset.avisarNome })));
  }
  /* Vindo do «Avise-me» da janela rápida de uma lista (cestoNoCartao), que
     não tem a janela: #avisar=<opção>:<escolha> abre-a aqui. */
  const vindo = /^#avisar=([^:]+):(.+)$/.exec(location.hash);
  if (vindo) {
    history.replaceState(null, '', location.pathname + location.search);
    let o = '', v = '';
    try { o = decodeURIComponent(vindo[1]); v = decodeURIComponent(vindo[2]); } catch { /* morada estragada */ }
    $$('[data-avisar-opcao]').find((b) => b.dataset.avisarOpcao === o && b.dataset.avisarValor === v)?.click();
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const escrito = email.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(escrito)) { dizer(tj('avisar.emailMau')); email.focus(); return; }
    if (!API) { dizer(tj('avisar.falhou')); return; }
    enviar.disabled = true;
    let ok = false;
    try {
      const r = await fetch(`${API}/aviso`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ produto: janela.dataset.produto, ...pedido, email: escrito, novidades: $('[name=novidades]', form).checked, lingua: LINGUA === 'en' ? 'en' : 'pt', site: $('[name=site]', form).value }),
      });
      const d = await r.json().catch(() => ({}));
      ok = r.ok;
      if (ok) {
        form.classList.add('avisar__form--feito');
        dizer(tj(({ pendente: 'avisar.feitoNovidades', confirmada: 'avisar.jaNaLista', 'mais-tarde': 'avisar.novidadesMaisTarde' })[d.novidades] ?? 'avisar.feito', { email: escrito }), true);
      } else {
        dizer(tj(r.status === 429 ? 'avisar.muitos' : ({ already_available: 'avisar.jaVoltou', bad_email: 'avisar.emailMau' })[d.error] ?? 'avisar.falhou'));
      }
    } catch { dizer(tj('avisar.falhou')); }
    if (!ok) enviar.disabled = false;
  });
}

/* A PÁGINA QUE CONFIRMA A INSCRIÇÃO NAS NOVIDADES (/email/?h=…&t=…, src/lib/
   pages.mjs, emailPage). Confirma-se com o botão, nunca ao abrir. Depois de
   confirmada, a senha sai da morada. */
function paginaDaLista() {
  const raiz = $('[data-lista]');
  if (!raiz) return;
  const botao = $('[data-lista-confirmar]', raiz);
  const nota = $('[data-lista-nota]', raiz);
  const u = new URL(location.href);
  const dizer = (texto) => { nota.hidden = false; nota.textContent = texto; };
  /* SAIR: ?sair=<a ligação de sair da Resend> (o «Sair da lista» das
     promoções), ou `teste` num email de teste. O Worker faz a saída na Resend
     (POST /lista, src/lista.js na API). A ligação da Resend traz `?` e `=`;
     o searchParams parte só no primeiro `=`, e ela chega inteira. */
  /* OS VALES: ?vales=<token> é o «Deixar de receber vales» do email do vale
     para a próxima compra (src/vales.js na API), ou `teste` num email de
     teste. Pede um toque, como o de sair da lista. */
  if (u.searchParams.has('vales')) {
    $('[data-lista-entrar]', raiz).hidden = true;
    const bloco = $('[data-lista-vales]', raiz);
    const sair = $('[data-lista-vales-botao]', bloco);
    const token = u.searchParams.get('vales');
    bloco.hidden = false;
    if (!token) { sair.hidden = true; dizer(tj('vales.ligacaoMa')); return; }
    sair.addEventListener('click', async () => {
      if (token === 'teste') { dizer(tj('vales.teste')); return; }
      if (!API) { dizer(tj('vales.falhou')); return; }
      sair.disabled = true;
      try {
        const r = await fetch(`${API}/vales/sair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: token }) });
        if (r.ok) {
          bloco.hidden = true;
          dizer(tj('vales.saiu'));
          history.replaceState(history.state, '', u.pathname);
          return;
        }
        if (r.status === 400) { sair.hidden = true; dizer(tj('vales.ligacaoMa')); return; }
        dizer(tj('vales.falhou'));
      } catch { dizer(tj('vales.falhou')); }
      sair.disabled = false;
    });
    return;
  }
  if (u.searchParams.has('sair')) {
    $('[data-lista-entrar]', raiz).hidden = true;
    const bloco = $('[data-lista-sair]', raiz);
    const sair = $('[data-lista-sair-botao]', bloco);
    const ligacao = u.searchParams.get('sair');
    bloco.hidden = false;
    if (!ligacao) { sair.hidden = true; dizer(tj('lista.semLigacao')); return; }
    sair.addEventListener('click', async () => {
      if (ligacao === 'teste') { dizer(tj('lista.sairTeste')); return; }
      if (!API) { dizer(tj('lista.sairFalhou')); return; }
      sair.disabled = true;
      try {
        const r = await fetch(`${API}/lista`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acao: 'sair', ligacao }) });
        if (r.ok) {
          bloco.hidden = true;
          dizer(tj('lista.saiu'));
          history.replaceState(history.state, '', u.pathname);
          return;
        }
        if (r.status === 400 || r.status === 403) { sair.hidden = true; dizer(tj('lista.sairLigacaoMa')); return; }
        dizer(tj('lista.sairFalhou'));
      } catch { dizer(tj('lista.sairFalhou')); }
      sair.disabled = false;
    });
    return;
  }
  const h = u.searchParams.get('h');
  const t = u.searchParams.get('t');
  if (!h || !t) { botao.hidden = true; dizer(tj('lista.semLigacao')); return; }
  botao.addEventListener('click', async () => {
    if (!API) { dizer(tj('lista.falhou')); return; }
    botao.disabled = true;
    try {
      const r = await fetch(`${API}/lista`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acao: 'confirmar', h, t }) });
      if (r.ok) {
        $('[data-lista-entrar]', raiz).hidden = true;
        dizer(tj('lista.feito'));
        history.replaceState(history.state, '', u.pathname);
        return;
      }
      dizer(tj(r.status === 410 ? 'lista.expirou' : r.status === 403 ? 'lista.ligacaoMa' : 'lista.falhou'));
      if (r.status === 410 || r.status === 403) { botao.hidden = true; return; }
    } catch { dizer(tj('lista.falhou')); }
    botao.disabled = false;
  });
}

/* UM CUPÃO NA MORADA (?cupao=NATAL10): uma ligação partilhada pela loja deixa
   o código no cesto, que o confere quando abrir. A morada fica limpa, para o
   código não ficar no histórico nem numa ligação copiada daqui. */
function cupaoDaMorada() {
  try {
    const u = new URL(location.href);
    const c = u.searchParams.get('cupao');
    if (!c) return;
    const cur = basket();
    cur.cupaoPendente = String(c).slice(0, 30);
    setBasket(cur);
    u.searchParams.delete('cupao');
    history.replaceState(history.state, '', `${u.pathname}${u.search}${u.hash}`);
  } catch { /* sem morada para ler, nada a fazer */ }
}

/* O CESTO MUDOU NOUTRO SÍTIO: voltar atrás, ou outro separador.
   A seta do browser não carrega a página outra vez: repõe-na da memória
   (bfcache) tal como estava, sem DOMContentLoaded, e o contador ficava com
   o número de quando se saiu dela -- juntava-se um candeeiro na ficha, voltava-
   -se à lista e o cesto dizia-se vazio até recarregar (o Renato, 20 out 2026).
   O `pageshow` com `persisted` é esse regresso; o `storage` é outro
   separador a mexer no cesto. Nos dois, o contador e a página do cesto (se
   for esta) voltam a ler o que está guardado. */
const cestoMudouNoutroSitio = () => { paintCount(); reavaliarCesto(); };
addEventListener('pageshow', (ev) => { if (ev.persisted) cestoMudouNoutroSitio(); });
addEventListener('storage', (ev) => { if (ev.key === BASKET || ev.key === null) cestoMudouNoutroSitio(); });

document.addEventListener('DOMContentLoaded', () => {
  paintCount();

  /* The header's state is derived state of the same kind as the menu's, so
     settle() re-reads it too. Declared here because the drawer block below
     runs first and closes over it. */
  let headSettle = () => {};

  /* --- the drawer -------------------------------------------------------- */
  const drawer = $('#menu');
  const opener = $('.open-menu');
  if (drawer && opener) {
    /* THE LOCK IS DERIVED, NEVER MAINTAINED.
     *
     * `settle()` reads the dialog and makes the page agree with it. It says
     * nothing about what just happened, so it is safe to call from anywhere,
     * in any order, as many times as you like -- and that is the point.
     *
     * The obvious shape is add-on-open / remove-on-close, and it fails twice
     * here, both measured. (1) The close event is QUEUED, so a close-then-open
     * in one turn delivers it after the panel is open again and strips the
     * lock off a panel the reader is looking at. (2) Worse, in the browser I
     * verified this in, `close()` fired no close event at all: the listener
     * was attached -- a synthetic dispatch ran it -- and a real showModal()
     * followed by close() logged nothing. A page left at `overflow: hidden`
     * cannot be scrolled, which for a shop is the worst outcome on the list,
     * so the lock is not allowed to depend on one event arriving.
     *
     * Escape closes a modal dialog natively without passing through any of
     * this, so keydown is a third, independent way for the truth to be
     * re-read. Whichever hooks fire, the answer is the same. */
    const settle = () => {
      document.documentElement.classList.toggle('menu-open', drawer.open);
      opener.setAttribute('aria-expanded', drawer.open ? 'true' : 'false');
      headSettle();
    };
    const giveFocusBack = () => {
      if (drawer.open) return;
      /* focus() on a display:none element is a silent no-op and focus falls to
         <body>, which sends the next Tab back to the top of the document. The
         burger is rendered at every width now, but a window dragged across a
         breakpoint with the panel open is the sort of thing nobody tests. */
      (opener.offsetParent !== null ? opener : $('.head__mark'))?.focus();
    };
    const close = () => { if (drawer.open) drawer.close(); settle(); giveFocusBack(); };

    /* A RELOAD BRINGS THE MENU BACK, AND BRINGS IT BACK BROKEN.
     * Chrome restores the `open` attribute of a <dialog> the way it restores a
     * half-filled form, so reloading with the menu open returns a page whose
     * menu is open NON-MODALLY: no backdrop, no focus trap, the rest of the
     * page not inert -- and showModal() then throws InvalidStateError, because
     * a dialog that is already open cannot be opened again. From that moment
     * the button does nothing at all. Found by driving the browser, not by
     * reading: a plain reload of /lamps/ came back with open="" in markup the
     * server never sent. The existing close-on-link-click covers going BACK,
     * which is a different path and was the only one anybody had walked. */
    if (drawer.open) drawer.close();
    settle();

    opener.addEventListener('click', () => {
      if (drawer.open) drawer.close();   // never showModal() an open dialog

      /* The menu always opens in its resting state. There are no accordions in
         it today -- the owner had both removed -- so this does nothing; it
         stays because the day one comes back it will be needed and the reason
         is not obvious. An open <details> is sticky: the markup ships without
         `open`, so "closed when the menu opens" is true of the FIRST opening
         and of no other. Measured while there still was one: the ten
         occasions expanded were 710px of content in a 470px panel, and a
         returning visitor got a menu that opened already scrolled with the
         telephone below the fold. */
      for (const g of $$('details', drawer)) g.open = false;

      drawer.showModal();
      /* The page behind a modal dialog SCROLLS -- measured, with a real wheel:
         eight ticks moved it 800px with the panel open. Nobody could see that
         while the drawer covered the screen; beside a panel the shop slides
         about. The class is set here and not by `html:has(.drawer[open])`
         because the battery opens the drawer with show() to measure it, and a
         :has() lock would engage for its whole run, take away the scrollbar
         and quietly change every geometry it then read. */
      settle();
      /* O FOCO ATERRA NO PAINEL, e não num botão dentro dele.
       *
       * Isto já esteve em dois sítios errados. Primeiro no primeiro link do
       * menu, e o anel à volta dele lia-se como «esta página é a que está
       * seleccionada» -- a dona viu no telemóvel e perguntou porquê. Passou
       * para o X de fechar, e ela viu o anel outra vez, à volta do X.
       *
       * A causa não é o sítio, é o gesto: um `.focus()` feito por JavaScript
       * conta como foco de teclado no WebKit, por isso o Safari desenha o anel
       * mesmo quando quem abriu o menu lhe tocou com o dedo.
       *
       * O painel resolve as duas coisas. O foco ENTRA no diálogo -- é o que
       * mantém o Tab lá dentro e o que faz um leitor de ecrã anunciá-lo -- mas
       * um <dialog> não é `a`, `button`, `input`, `select`, `textarea` nem
       * `summary`, que é a lista a que a regra do anel se aplica em
       * base.css:112. Sem anel, sem nada com ar de escolhido, e sem tirar o
       * anel a ninguém que navegue com o teclado: esse continua a vê-lo assim
       * que carregar em Tab.
       *
       * O `tabindex="-1"` que isto exige está no <dialog>, em shell.mjs. */
      drawer.focus();
    });

    $('.close-menu', drawer)?.addEventListener('click', close);

    /* Clicking beside the panel closes it. On a phone the menu covers the
       screen and there is no beside; on a wide screen the shop is visible next
       to it, and clicking the shop is what everyone tries first. A click on
       the backdrop reports the <dialog> ITSELF as the target, because a
       backdrop is a pseudo-element and cannot be one.

       But the target alone is not enough. A `click` fires on the nearest
       common ancestor of where the button went down and where it came up, so
       pressing on the telephone number and sliding a few pixels onto the page
       dispatches a click whose target IS the dialog -- and the menu would shut
       under the finger of someone trying to select a phone number. The press
       has to have STARTED outside the panel too. */
    let pressedOutside = false;
    drawer.addEventListener('pointerdown', (ev) => {
      const r = drawer.getBoundingClientRect();
      pressedOutside = ev.clientX < r.left || ev.clientX > r.right
                    || ev.clientY < r.top || ev.clientY > r.bottom;
    });
    drawer.addEventListener('click', (ev) => {
      if (pressedOutside && ev.target === drawer) close();
    });

    // Following a link closes the drawer: without this, going back in the
    // browser restores the page with the drawer still open over it.
    for (const a of $$('a', drawer)) a.addEventListener('click', close);

    drawer.addEventListener('close', () => { settle(); giveFocusBack(); });
    /* The third way, for Escape, which reaches none of the above -- and it has
       to ask WHAT Escape closed. This listener is on the window, so once there
       is a second dialog on the page (the photograph viewer) it would fire for
       that one too and drag the focus over to the burger, out of the gallery
       the reader was standing in. */
    addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const eraAGaveta = drawer.open;
      setTimeout(() => { settle(); if (eraAGaveta) giveFocusBack(); }, 0);
    });
  }

  /* --- header shrinks on the way down ------------------------------------ */
  const head = $('.head');
  if (head) {
    /* TWO thresholds, and the gap between them has to be WIDER than the
       height the header gives back.
       
       With a single line at 120 the shrink could trigger its own undo.
       Shrinking removes up to 34px of document (ithos at >=64rem, 96 -> 62),
       and at the bottom of a short page the browser clamps the scroll
       position by exactly that much -- so a page whose whole overflow sits
       just past the line shrinks, gets clamped back below it, grows, and
       pumps for as long as anyone looks at it. 240/150 is 90px of band
       against 34px of travel.
       
       240 and not 160 for a second reason, measured: "Skip to content" lands
       at y=123 on a page with breadcrumbs, and 44px lower again if the owner
       turns the campaign line on. A keyboard reader pressing the skip link
       was tripping the old 120 threshold by three pixels -- the page jumped,
       settled, and then slid another 22-34px on its own. */
    /* UM LIMIAR SÓ, E É A BARRA TER SAÍDO DO FLUXO QUE O PERMITE.
       Eram dois: o fundo aparecia aos 12px e a barra encolhia aos 240, com
       90px de histerese. Esses 240 não eram gosto -- com a barra em `sticky`,
       encolher tirava 34px à altura do documento, e uma página cujo scroll
       total ficasse mesmo em cima da linha encolhia, era travada para baixo
       dela, crescia, e baloiçava enquanto alguém lá estivesse; e o «Skip to
       content», que aterra a y=123, disparava um limiar mais baixo e punha a
       página a deslizar debaixo de quem tinha acabado de saltar.
       Agora a barra é `fixed`. Mudar de tamanho não mexe na altura do
       documento nem na posição de nada, por isso os dois motivos
       desapareceram, e o fundo, a sombra, a altura e o logótipo passam a poder
       mexer no mesmo gesto e cedo -- que é o que a barra do weldstaff.pt faz,
       e pela mesma razão.
       A banda continua a existir, mas só contra tremura: sem ela uma página
       parada a um pixel da linha pisca entre os dois estados. */
    const ON_AT = 40, OFF_AT = 8;
    let queued = false;
    const decide = () => {
      queued = false;
      const y = scrollY;
      const agora = head.dataset.shrunk === 'yes';
      const seguinte = y >= ON_AT ? true : y <= OFF_AT ? false : agora;
      if (seguinte === agora) return;
      head.dataset.shrunk = seguinte ? 'yes' : 'no';
      /* Na RAIZ, porque a linha de script no <head> já lá escreveu antes da
         primeira pintura e é lá que a folha de estilos o lê. */
      document.documentElement.dataset.scrolled = seguinte ? 'yes' : 'no';
    };
    headSettle = decide;

    /* One read and at most one write per FRAME. rAF is not here to make this
       cheaper -- the write is already guarded by the change test. It is here
       to order it: the old handler read scrollY, which can flush a pending
       layout, and then wrote an attribute that invalidates style on the one
       element whose height lays out the rest of the document. */
    addEventListener('scroll', () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(decide);
    }, { passive: true });

    /* Decide once, at rest, BEFORE the transitions exist.
       
       A reload or a Back restores the scroll position without firing a single
       scroll event, so the header used to be simply wrong -- full height at
       y=2000 -- until the reader moved. Fixing that alone would have bought a
       new defect: the header would then glide shut half a second after every
       arrival, with the whole page sliding up underneath, for a gesture
       nobody made. So the first decision is taken while nothing is animated,
       and the animation is armed two frames later, once that state has
       painted. Same lesson the panel above carries: the resting state must be
       the correct state, and the animation may only decorate an arrival. */
    let armTimer;
    const arm = () => { head.dataset.anim = 'yes'; };
    const armAfterPaint = () => {
      head.dataset.anim = 'no';
      clearTimeout(armTimer);
      requestAnimationFrame(() => requestAnimationFrame(arm));
      /* And a timer as well, because requestAnimationFrame does not fire at
         all in a document that is not being rendered -- a background tab, or
         a window nobody is looking at. Measured in exactly that state: zero
         frames in 600ms, and the header stayed disarmed for good. Nothing is
         painting there, so there is nothing to animate from and arming early
         costs nothing; what it buys is that the shrink is smooth the first
         time the reader actually sees it. */
      armTimer = setTimeout(arm, 300);
    };
    decide();
    armAfterPaint();
    addEventListener('pageshow', () => { decide(); armAfterPaint(); });
    /* A tab that was scrolled while hidden comes back with a stale header,
       and no scroll event is owed to anyone. Re-read the truth instead. */
    document.addEventListener('visibilitychange', () => { if (!document.hidden) decide(); });

    /* A resize is not a scroll. The wordmark's resting height is a vw clamp,
       so every pixel of a window drag is a new computed height -- and a
       transition would interpolate every one of them, leaving the logo
       trailing the rest of the bar for the whole gesture. */
    let resizeTimer;
    addEventListener('resize', () => {
      head.dataset.anim = 'no';
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(armAfterPaint, 150);
    }, { passive: true });
  }

  /* --- back to top -------------------------------------------------------- */
  // It also steps aside while the footer's last row (with the Livro de
  // Reclamações) would be under it, so the footer needs no empty space below.
  const up = $('.to-top');
  const lastRow = $('.foot__base');
  if (up) {
    const decide = () => {
      up.hidden = scrollY < 500;
      if (up.hidden || !lastRow) return;
      const r = lastRow.getBoundingClientRect(), q = up.getBoundingClientRect(), tall = innerHeight;
      up.classList.toggle('no-fim', r.top < tall && r.left < q.right && r.right > q.left);
    };
    addEventListener('scroll', decide, { passive: true });
    addEventListener('resize', decide);
    if ('ResizeObserver' in window) new ResizeObserver(decide).observe(document.body);
    decide();
  }

  /* --- the footer accordion ---------------------------------------------- */
  // Open on a wide screen, closed on a phone. The markup ships them open so
  // that with no JavaScript everything is readable.
  const narrow = matchMedia('(width < 60rem)');
  const foldFooter = () => { for (const g of $$('.foot__group')) g.open = !narrow.matches; };
  foldFooter();
  narrow.addEventListener('change', foldFooter);

  coverFilm();
  filters();
  sorting();
  cardShots();
  gallery();
  videosDosCartoes();
  cestoNoCartao();
  lightbox();
  productForm();
  stockNaFicha();
  cupaoDaMorada();
  basketPage();
  mapConsent();
  checkout();
  payPage();
  thankYouPage();
  previewLock();
  avisoRevenda();
  revendaNaPagina();
  paginaRevenda();
  retratacao();
  avisoNaFicha();
  paginaDaLista();
});

/* --- checkout -------------------------------------------------------------
   The browser sends ids, quantities, option ids, a country and the catalogue
   hash it was looking at. Never a price. The Worker reprices from the same
   file that built the page, and refuses with 409 if the catalogue has moved
   under us in the ten minutes GitHub Pages caches it. */
function checkout() {
  const go = $('[data-to-checkout]');
  if (!go) return;
  const form = $('[data-checkout-form]');

  /* O FORMULÁRIO VALIDA-SE AQUI, E OUTRA VEZ NO SERVIDOR.
     A validação do browser é uma cortesia -- diz onde está o erro sem ir e
     voltar. Quem manda é o Worker, que recusa 400 a um pedido sem nome, sem
     email ou sem morada. O que o browser manda nunca se acredita. */
  const cliente = () => {
    if (!form) return null;
    const v = (n) => (form.elements[n]?.value ?? '').trim();
    return {
      nome: v('nome'), email: v('email'), telefone: v('telefone'), nif: v('nif'),
      /* `linha2` saiu do formulário a pedido da dona: quem tem andar escreve-o
         na morada, que aceita 160 caracteres. Não se manda o campo em branco --
         mandar uma chave vazia é dizer ao Worker que a pergunta foi feita e
         ficou por responder, e ele guardava um `null` que não quer dizer nada. */
      morada: { linha1: v('linha1'), postal: v('postal'), cidade: v('cidade') },
    };
  };

  /* NENHUM MÉTODO COMEÇA ESCOLHIDO, a pedido da dona -- e por isso isto pode
     devolver uma string vazia. Não se inventa um valor por omissão: um
     `?? 'MBWAY'` aqui mandava o comprador pagar por um método que ele nunca
     escolheu. Quem trava é o `required` nos três rádios, que faz o browser
     dizer, na língua dele, que falta escolher. */
  const metodo = () => (form?.elements?.metodo?.value ?? '');

  /* A RESELLER BUYS WITH THEIR OWN NIF, and says they are buying for the
     business. The NIF is filled in and locked: the Worker only applies the
     discount when the order carries the reseller's NIF, and a field they
     could edit would only lead to a refusal. The box is per purchase, not per
     account -- whether someone is a consumer is decided by each purchase, and
     a reseller buying a lamp for their own home is one. */
  esperarRevenda().then(() => {
    if (!revenda.activa || !form) return;
    const nif = form.elements.nif;
    if (nif) { nif.value = revenda.nif; nif.readOnly = true; }
    if (!form.querySelector('[name="profissional"]')) {
      const caixa = document.createElement('label');
      caixa.className = 'check rv-check';
      caixa.innerHTML = `<input type="checkbox" name="profissional" required>
        <span>${tj('revenda.profissional', { firma: escRv(revenda.firma || revenda.nif), url: pagina('/legal/terms/#resellers') })}</span>`;
      (nif?.closest('.field, label') ?? form.firstElementChild)?.after(caixa);
    }
  });

  /* O CAMPO DO TELEMÓVEL SÓ EXISTE PARA O MB WAY, e pedi-lo a quem vai pagar
     uma referência Multibanco é pedir um dado que não é preciso para nada --
     que é o teste do artigo 5.º n.º 1 alínea c) do RGPD, não uma questão de
     arrumação. `hidden` sozinho não chega quando o CSS declara `display` no
     elemento; aqui a classe `.field` não o faz, mas escrever os dois é o que
     torna isto verdade em qualquer folha de estilo.
     E `required` acompanha a visibilidade: um campo escondido e obrigatório
     faz o `reportValidity` recusar o formulário sem mostrar onde, e o botão
     morre sem dizer porquê. */
  const caixaTelemovel = $('[data-mbway-phone]');
  const campoTelemovel = caixaTelemovel?.querySelector('input');
  const acertarTelemovel = () => {
    if (!caixaTelemovel || !campoTelemovel) return;
    const mbway = metodo() === 'MBWAY';
    caixaTelemovel.hidden = !mbway;
    caixaTelemovel.style.display = mbway ? '' : 'none';
    campoTelemovel.required = mbway;
    campoTelemovel.disabled = !mbway;
  };
  for (const r of $$('[data-pay-methods] input[name="metodo"]')) {
    r.addEventListener('change', acertarTelemovel);
  }
  acertarTelemovel();

  const disparar = async (e) => {
    e?.preventDefault();
    if (go.getAttribute('aria-disabled') === 'true') return;
    if (!API) { say(tj('pagamento.indisponivel')); return; }

    const cur = basket();
    if (!cur.lines.length) return;

    /* `reportValidity` faz o browser mostrar os erros dele e pôr o foco no
       primeiro campo em falta -- que é melhor do que qualquer mensagem que eu
       escrevesse, e vem traduzida para a língua de quem lá está. */
    if (form && !form.reportValidity()) return;

    go.setAttribute('aria-disabled', 'true');
    const wasSaying = go.textContent;
    let recarregar = false;
    /* O botão diz o que vai acontecer, e são três coisas diferentes: um pedido
     que chega ao telemóvel, uma referência que aparece a seguir, ou uma saída
     do site. Quem sai merece sabê-lo antes de a página mudar debaixo dos pés. */
  const SAEM = ['CCARD', 'GOOGLE', 'APPLE'];
  go.textContent = metodo() === 'MBWAY' ? tj('checkout.aEnviar')
    : SAEM.includes(metodo()) ? tj('checkout.aSair')
      : tj('checkout.aReferencia');

    try {
      const cat = await catalogue();
      await esperarRevenda();
      const r = await fetch(`${API}/checkout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          hash: cat.hash, country: cur.country || 'PT', lines: cur.lines, cliente: cliente(),
          /* Levantar sem portes: só se a caixa da escolha está à vista (os
             países do sítio) e marcada. */
          entrega: cur.entrega === 'levantamento' && $('[data-entrega]') && !$('[data-entrega]').hidden ? 'levantamento' : undefined,
          metodo: metodo(),
          /* Como nos conheceu (opcional): só o id da resposta. */
          origem: form?.elements?.origem?.value || undefined,
          /* «Não quero receber vales de desconto por email» (src/vales.js no
             Worker): vai sempre, sim ou não. */
          semVales: Boolean(form?.elements?.semVales?.checked),
          /* A língua da página: o Worker devolve o comprador à página de
             pagamento nesta língua, e a ifthenpay fala-lhe nela. */
          lingua: LINGUA || undefined,
          prazo: prazoNoCesto,
          telemovel: metodo() === 'MBWAY' ? (campoTelemovel?.value ?? '').trim() : undefined,
          revenda: revenda.activa ? { sessao: revenda.sessao, versao: revenda.versao } : undefined,
          /* Só o código de um cupão que se aplica a este cesto (paint()). */
          ...(!revenda.activa && cupaoNoCheckout && cur.cupao?.codigo === cupaoNoCheckout ? {
            cupao: cupaoNoCheckout, cupaoVisto: cupaoVisto(cur.cupao), cupaoAnterior: anteriorDoCupao(cur, cupaoNoCheckout),
          } : {}),
        }),
      });
      const data = await r.json().catch(() => ({}));

      /* The reseller's prices changed while they looked, or their session
         ended. Neither is fixed by pressing again: the page reloads with the
         prices that are true now, and says so -- never a silent switch to
         retail. */
      /* The button stays blocked until the page reloads: it used to come back
         for the seconds before the reload, with the reseller's prices still on
         the screen, and a second press placed a retail order. */
      if (r.status === 409 && data.error === 'reseller_prices_changed') {
        recarregar = true;
        try { sessionStorage.setItem('ic-revenda-fresca', '1'); } catch { /* storage blocked */ }
        avisarDepois(tj('revenda.precosMudaram'));
        location.reload();
        return;
      }
      if (r.status === 401 && data.error === 'reseller_session_invalid') {
        recarregar = true;
        esquecerRevenda();
        avisarDepois(tj('revenda.sessaoTerminouCompra'));
        location.reload();
        return;
      }

      /* THE LAST ONE WENT TO SOMEONE ELSE while this buyer was filling in the
         form. They were shown "in stock", so they are not moved to three or
         four weeks without being told: the basket repaints as made to order,
         this says what happened, and the next press is their choice. */
      if (r.status === 409 && data.error === 'stock_changed') {
        const foram = Array.isArray(data.semStock) ? data.semStock : [];
        for (const k of foram) esgotados.add(k);
        if (!foram.length) esgotouAgora = true;
        prazoNoCesto = 'encomenda';
        reavaliarCesto();
        const caixa = $('[data-basket-lead]');
        say(tj('checkout.esgotou', { prazo: caixa?.dataset.leadWeeks || tj('checkout.algumasSemanas') }));
        return;
      }

      /* O CUPÃO DEIXOU DE VALER entre o cesto e o botão (a dona desligou-o,
         acabou, ou o último uso foi para outra pessoa): sai do cesto, o total
         volta a ser pintado sem ele, e a próxima carga é escolha do comprador.
         Se MUDOU (outro valor, outro mínimo, outra loja), fica o de agora --
         o Worker manda-o com o 409, ou pergunta-se outra vez -- e o cesto
         repinta o total com ele antes de o comprador carregar outra vez. */
      if (String(data.error ?? '').startsWith('coupon_')) {
        const cur = basket();
        const codigo = cur.cupao?.codigo ?? '';
        const saiu = ['coupon_unknown', 'coupon_expired', 'coupon_exhausted', 'coupon_not_started', 'coupon_not_for_resellers'].includes(data.error);
        let novo = saiu ? null : data.cupao ?? null;
        let motivo = fraseDoCupao(data.error, data);
        if (!saiu && !novo && codigo) {
          const p = await perguntarCupao(codigo, anteriorDoCupao(cur, codigo));
          novo = p.cupao ?? null;
          if (!novo) motivo = p.erro;
        }
        const agora = basket();
        if (novo) agora.cupao = novo; else delete agora.cupao;
        setBasket(agora);
        reavaliarCesto();
        say(novo ? tj('cupao.mudou', { codigo }) : tj('cupao.saiu', { codigo, motivo }));
        return;
      }

      /* UMA FOTOGRAFIA QUE JÁ SAIU (carregada há mais de sete dias, com o
         cesto esquecido): diz-se de que peça, para a juntar outra vez. */
      if (r.status === 409 && data.error === 'photo_expired') {
        const ids = new Set(Array.isArray(data.fotos) ? data.fotos : []);
        const pecas = [...new Set(cur.lines.filter((l) => Object.values(l.options || {}).some((v) => ids.has(v)))
          .map((l) => nomeDaPeca(cat, l.id, cat.products[l.id] || {}) || l.id))];
        say(tj('erro.fotografiaSaiu', { pecas: pecas.join(LINGUA === 'en' ? '”, “' : '», «') }));
        return;
      }
      if (r.status === 409 && data.error === 'catalogue_changed') {
        catalogueCache = null;
        say(tj('checkout.precosMudaram'));
        location.reload();
        return;
      }
      /* `proxima` e não `url`: o comprador já não sai do site. O que vem de
         volta é uma morada NOSSA, e a página do pagamento lê o resto de
         `/order` -- assim recarregar funciona, e voltar dois dias depois
         mostra a mesma referência Multibanco. */
      if (!r.ok || !data.proxima) { say(reason(data.error)); return; }
      /* Se o pagamento não chegar ao fim e o comprador voltar ao cesto, o uso
         do cupão que esta encomenda prendeu continua a ser dele. O cesto
         esvazia-se quando o pagamento é confirmado, e isto vai com ele. */
      if (cupaoNoCheckout && data.reference) {
        const depois = basket();
        depois.cupaoReserva = { id: data.reference, codigo: cupaoNoCheckout };
        setBasket(depois);
      }
      location.href = naLingua(data.proxima);
    } catch {
      say(tj('checkout.semLigacao'));
    } finally {
      if (!recarregar) {
        go.removeAttribute('aria-disabled');
        go.textContent = wasSaying;
      }
    }
  };

  /* Os dois caminhos: o `submit` do formulário (que o Enter também dispara) e
     o clique no botão, para o caso de alguém tirar o formulário daqui um dia.
     O `submit` chega primeiro e o `preventDefault` impede a página de recarregar. */
  if (form) form.addEventListener('submit', disparar);
  else go.addEventListener('click', disparar);

  function say(text) {
    let box = $('[data-checkout-error]');
    if (!box) {
      box = document.createElement('p');
      box.dataset.checkoutError = '';
      box.className = 'small';
      box.style.cssText = 'margin-block-start:.75rem;color:#8C2F1F';
      box.setAttribute('role', 'status');
      go.after(box);
    }
    box.textContent = text;
  }

  // An error code is for us; a person needs a sentence and something to do.
  function reason(code) {
    /* Cada código aponta para uma frase do dicionário. `hasOwn`, como nos
       fragmentos antigos: um código «constructor» devolvia uma função. */
    const FRASES = {
      shop_not_open_yet: 'loja.fechada',
      shop_paused: 'loja.pausaNota',
      country_not_served: 'erro.paisSemEnvio',
      empty_basket: 'erro.cestoVazio',
      unknown_product: 'erro.pecaIndisponivel',
      option_missing: 'erro.falteEscolha',
      payments_not_configured: 'pagamento.indisponivel',
      payment_methods_not_configured: 'pagamento.indisponivel',
      storage_not_configured: 'erro.semEncomendas',
      email_invalido: 'erro.emailInvalido',
      bad_mbway_number: 'erro.mbwayNumero',
      bad_payment_method: 'erro.metodo',
      payment_unavailable: 'erro.pagamentoSemResposta',
      catalogue_unavailable: 'erro.catalogo',
      reseller_nif_mismatch: 'erro.nifRevenda',
      bad_quantity: 'erro.quantidade',
      option_unavailable: 'erro.opcaoIndisponivel',
      text_too_long: 'erro.textoLongo',
      stock_unavailable: 'erro.stockIndisponivel',
      stock_changed: 'erro.stockMudou',
      coupons_unavailable: 'cupao.semResposta',
      photos_unavailable: 'foto.indisponivel',
    };
    const base = String(code).split(':')[0];
    if (Object.hasOwn(FRASES, base)) return tj(FRASES[base]);
    /* O Worker devolve `cliente_incompleto:nome,email` — o código traz consigo
       os campos que faltam, e dizê-los é a diferença entre corrigir à
       primeira e adivinhar. */
    return String(code).startsWith('cliente_incompleto')
      ? tj('erro.preencha', { campos: String(code).split(':')[1]?.split(',').join(', ') || tj('erro.camposEmFalta') })
      : tj('erro.generico');
  }
}

/* --- the reseller sign-in page ---------------------------------------------
   Three ways in, one way out. The email's button lands here with the signed
   entry in the fragment (#t=…): the fragment never reaches a server or its
   logs, and it is wiped from the address at once so it does not sit in the
   history or a bookmark. The code is for someone who read the email on their
   phone and buys at the shop's computer. */
async function paginaRevenda() {
  const raiz = $('[data-resellers]');
  if (!raiz) return;
  const fora = $('[data-rv-fora]', raiz);
  const dentro = $('[data-rv-dentro]', raiz);
  const dizer = (el, texto) => { if (!el) return; el.textContent = texto; el.hidden = !texto; };
  const pedirMsg = $('[data-rv-pedir-msg]', raiz);
  const codigoMsg = $('[data-rv-codigo-msg]', raiz);

  if (!API) {
    dizer(pedirMsg, tj('revenda.entrarIndisponivel'));
    for (const b of $$('button', fora)) b.disabled = true;
    return;
  }

  const post = async (caminho, corpo) => {
    const r = await fetch(`${API}${caminho}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
    });
    return { r, j: await r.json().catch(() => ({})) };
  };

  async function entrar(corpo, manter) {
    const { r, j } = await post('/revenda/entrar', corpo);
    if (!r.ok || !j.sessao) return r.status;
    guardarRevenda({ sessao: j.sessao, nif: j.nif, firma: j.firma }, manter);
    revendaPronta = null;
    return 200;
  }

  async function mostrar() {
    await esperarRevenda();
    fora.hidden = revenda.activa;
    dentro.hidden = !revenda.activa;
    if (!revenda.activa) return;
    $('[data-rv-firma]', raiz).textContent = revenda.firma || '';
    $('[data-rv-nif]', raiz).textContent = revenda.nif || '';
    $('[data-rv-manter]', raiz).checked = Boolean(sessaoRevenda()?.manter);

    const cat = await catalogue().catch(() => null);
    mostrarEncomendas(cat);
    const corpo = $('[data-rv-tabela] tbody', raiz);
    if (!cat || !corpo) return;
    const url = (slug, p) => pagina(`${p.brand === 'cathelier' ? '/cathelier/pieces' : '/lamps'}/${slug}/`);
    const linhas = Object.entries(cat.products)
      .filter(([slug]) => !slug.startsWith('zz-'))
      .sort(([sa, a], [sb, b]) => (a.brand + nomeDaPeca(cat, sa, a)).localeCompare(b.brand + nomeDaPeca(cat, sb, b)));
    /* Os rótulos das colunas vão em data-rotulo, que a folha de estilos mostra
       no telemóvel: são texto que se lê, e por isso vêm do dicionário. */
    const rotulo = {
      pvp: escRv(tj('revenda.rotuloPvp')), preco: escRv(tj('revenda.rotuloPreco')), stock: escRv(tj('revenda.rotuloStock')),
    };
    corpo.innerHTML = linhas.map(([slug, p]) => {
      const d = descontoDe(slug, p.price);
      const low = desdeDe(p);
      const desde = (p.options || []).some((o) => o.type === 'choice' && o.values.some((v) => (v.extra || 0) > 0));
      const preco = (n) => escRv(desde ? tj('precoDesde', { preco: eurosRv(n) }) : eurosRv(n));
      return `<tr><th scope="row"><a href="${url(slug, p)}">${escRv(nomeDaPeca(cat, slug, p))}</a> <span class="rv-marca">${escRv(p.brand)}</span></th>
        <td data-rotulo="${rotulo.pvp}">${preco(low)}</td>
        <td data-rotulo="${rotulo.preco}">${d ? `<strong>${preco(low - d)}</strong> <span class="rv-menos">−${eurosRv(d)}</span>` : `<span class="muted">${escRv(tj('revenda.semPreco'))}</span>`}</td>
        <td class="rv-stock" data-rotulo="${rotulo.stock}">${stockNaTabela(cat, slug, p)}</td></tr>`;
    }).join('');
    /* OS ESCALÕES (desconto maior em encomendas maiores), por baixo da tabela:
       a tabela mostra os preços de base, e o cesto os do escalão alcançado. */
    let notaEsc = $('[data-rv-escaloes]', raiz);
    if (!notaEsc) {
      notaEsc = document.createElement('p');
      notaEsc.className = 'small muted';
      notaEsc.dataset.rvEscaloes = '';
      $('.rv-table-wrap', raiz)?.after(notaEsc);
    }
    notaEsc.textContent = revenda.escaloes.map((e) => tj('revenda.escalaoTabela', { desde: dinheiro(e.desde) })).join(' ');
    notaEsc.hidden = !revenda.escaloes.length;
  }

  /* How many are free, per model: "Large 2 · Small 0". The combinations
     ("Both together") are left out -- they are not made, they are put
     together from the others, and the two numbers already say how many. */
  function stockNaTabela(cat, slug, p) {
    if (!p.stock) return `<span class="muted">${escRv(tj(sempreEmStock(p) ? 'revenda.sempre' : 'revenda.porEncomenda'))}</span>`;
    if (!revenda.stock) return '<span class="muted">—</span>';
    const modelo = (p.options || []).find((o) => o.id === p.stock.option);
    const partes = Object.entries(p.stock.skus)
      .filter(([, skus]) => skus.length === 1)
      .map(([id, [sku]]) => {
        const n = revenda.stock[sku] ?? 0;
        const valor = modelo?.values.find((v) => String(v.id) === id);
        const nome = valor && String(nomeDoValor(cat, slug, modelo, valor) ?? '').replace(/\s*\(.*\)$/, '');
        return `${nome ? `${escRv(nome)} ` : ''}<strong>${n}</strong>`;
      });
    return partes.join(' · ');
  }

  /* AS ENCOMENDAS DELE (a dona, 26 nov 2026: «é possível os revendedores verem
     as encomendas que fizeram…?»). O Worker devolve só as do NIF da sessão,
     dos últimos noventa dias, sem os dados de quem as fez. Uma linha por
     encomenda (o dia, o estado, o total), que abre para as peças. O nome da
     peça sai do catálogo, na língua da página; uma que já saiu do catálogo
     fica com o nome que tinha na encomenda. As escolhas vão como ficaram
     gravadas. */
  const diaRv = (iso) => {
    const d = new Date(iso ?? '');
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(LOCALE_DATAS, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Lisbon' });
  };
  const centimos = (c) => (Number.isInteger(c) ? escRv(dinheiro(c / 100)) : '—');
  function estadoDaEncomenda(e) {
    if (e.estado === 'reembolsada' || e.reembolso === 'total') return 'reembolsada';
    if (e.estado === 'paga') return e.enviada ? (e.levantamento ? 'entregue' : 'enviada') : 'paga';
    return e.estado === 'expirada' ? 'expirada' : 'criada';
  }
  function encomendaNaLista(e, cat) {
    const estado = estadoDaEncomenda(e);
    const linhas = (e.linhas || []).map((l) => {
      const p = proprio(cat?.products, l.slug);
      const nome = p ? nomeDaPeca(cat, l.slug, p) : (l.nome || l.slug || '');
      const escolhas = Object.entries(l.escolhas || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
      const foto = l.foto
        ? `<img src="${BASE}/media/${escRv(l.foto)}-200.webp" alt="" width="48" height="48" loading="lazy" decoding="async">`
        : '<span class="rv-enc__semfoto" aria-hidden="true"></span>';
      return `<li>${foto}<span>${escRv(String(l.qty ?? 1))} × ${escRv(nome)}${escolhas ? `<span class="rv-enc__escolhas">${escRv(escolhas)}</span>` : ''}</span>
        <span class="rv-enc__valor">${centimos(l.totalCents)}</span></li>`;
    }).join('');
    const notas = [
      tj('revenda.encNumero', { id: e.id }),
      e.enviada?.em ? tj(estado === 'entregue' ? 'revenda.encEntregueEm' : 'revenda.encEnviadaEm', { data: diaRv(e.enviada.em) }) : '',
      e.enviada?.codigo ? tj('revenda.encCodigo', { codigo: e.enviada.codigo }) : '',
      e.reembolso === 'parcial' ? tj('revenda.encReembolsoParcial') : '',
    ].filter(Boolean).map(escRv).join(' · ');
    return `<details class="rv-enc" data-estado="${estado}">
      <summary><span class="rv-enc__dia">${escRv(diaRv(e.criada))}</span><span class="rv-enc__estado">${escRv(tj(`revenda.encEstado.${estado}`))}</span><span class="rv-enc__total">${centimos(e.totalCents)}</span></summary>
      <div class="rv-enc__corpo">
        <p class="small muted">${notas}</p>
        <ul class="rv-enc__linhas">${linhas}</ul>
        <p class="rv-enc__soma"><span>${escRv(tj(e.levantamento ? 'revenda.encLevantamento' : 'revenda.encPortes'))}</span><span>${e.levantamento ? '' : centimos(e.shippingCents)}</span></p>
        <p class="rv-enc__soma rv-enc__soma--total"><span>${escRv(tj('revenda.encTotal'))}</span><span>${centimos(e.totalCents)}</span></p>
      </div>
    </details>`;
  }
  async function mostrarEncomendas(cat) {
    const caixa = $('[data-rv-encomendas]', raiz);
    if (!caixa || !revenda.sessao) return;
    let lista = null;
    try {
      const { r, j } = await post('/revenda/encomendas', { sessao: revenda.sessao });
      if (r.ok && Array.isArray(j.encomendas)) lista = j.encomendas;
    } catch { /* sem ligação: diz-se já a seguir */ }
    caixa.removeAttribute('aria-busy');
    caixa.innerHTML = !lista ? `<p class="small muted">${escRv(tj('revenda.encErro'))}</p>`
      : !lista.length ? `<p class="small muted">${escRv(tj('revenda.encSem'))}</p>`
        : lista.map((e) => encomendaNaLista(e, cat)).join('');
  }

  const t = new URLSearchParams(location.hash.slice(1)).get('t');
  if (t) {
    history.replaceState(null, '', location.pathname + location.search);
    const estado = await entrar({ token: t }, false).catch(() => 0);
    if (estado !== 200) {
      dizer(pedirMsg, estado === 401 ? tj('revenda.linkExpirou') : tj('revenda.semLigacaoLink'));
    }
  }

  $('[data-rv-pedir]', raiz).addEventListener('submit', async (e) => {
    e.preventDefault();
    const botao = $('button', e.currentTarget);
    const nif = e.currentTarget.elements.nif.value;
    botao.disabled = true;
    try {
      const { r, j } = await post('/revenda/pedir', { nif });
      /* It never says the email WAS sent: the answer is the same for every
         NIF, so nobody learns who is a reseller, and the Worker may also be
         holding the email back (one per quarter of an hour). */
      dizer(pedirMsg, r.ok ? tj('revenda.emailPedido')
        : j.error === 'bad_nif' ? tj('revenda.nifErrado')
          : r.status === 429 ? tj('revenda.espereSegundos')
            : tj('revenda.erroNosso'));
    } catch {
      dizer(pedirMsg, tj('revenda.semLigacao'));
    } finally { botao.disabled = false; }
  });

  $('[data-rv-codigo]', raiz).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const botao = $('button', f);
    botao.disabled = true;
    try {
      const estado = await entrar({ nif: f.elements.nif.value, codigo: f.elements.codigo.value }, f.elements.manter.checked);
      if (estado === 200) { dizer(codigoMsg, ''); await mostrar(); revendaNaPagina(); return; }
      dizer(codigoMsg, estado === 401 ? tj('revenda.codigoFalhou')
        : estado === 429 ? tj('revenda.espereSegundo')
          : tj('revenda.erroNosso'));
    } catch {
      dizer(codigoMsg, tj('revenda.semLigacao'));
    } finally { botao.disabled = false; }
  });

  $('[data-rv-manter]', raiz).addEventListener('change', (e) => {
    const s = sessaoRevenda();
    if (s) guardarRevenda(s, e.currentTarget.checked);
  });
  $('[data-rv-sair]', raiz).addEventListener('click', () => { esquecerRevenda(); location.reload(); });

  await mostrar();
}

/* --- a função de retratação ------------------------------------------------
 *
 * Artigo 11.º-A da Diretiva 2011/83, pela Diretiva (UE) 2023/2673. O formulário
 * vem escondido no HTML e só aparece aqui, quando há um Worker para onde o
 * enviar: sem isso, o texto da página explica como fazer o mesmo por email.
 *
 * O CONTRATO COM O WORKER: POST /retratacao com {nome, encomenda, email,
 * artigos, lingua}; responde 4xx {error} ou
 *   200 {ok: true, recebidoEm: <ISO>, aviso: <bool>, repetido: <bool>,
 *        emailDiferente: <bool>, revenda: <bool>}
 * (um Worker anterior manda a data em `recebido`, e lê-se na mesma).
 *   · A data e a hora que se mostram são as do servidor -- são elas que ficam
 *     no aviso de receção, e o relógio de um telemóvel pode estar horas ao
 *     lado. Dizem-se como a hora em que a pessoa ENVIOU, em hora de Lisboa.
 *   · `repetido: true` só quando ESTA declaração, igual (nome, email e
 *     artigos), já tinha chegado: `recebidoEm` é então a da primeira, não sai
 *     email novo, e a página não o promete. Uma declaração DIFERENTE para a
 *     mesma encomenda (outros artigos) é nova, e tem o sucesso de sempre.
 *   · `emailDiferente: true` quando o email escrito não é o da encomenda: o
 *     Worker grava na mesma e manda o aviso para o email DA ENCOMENDA -- a
 *     página diz isso, e não que o aviso vai para o que se escreveu.
 *   · `aviso: false` quando gravou mas o email ao comprador não saiu.
 *   · `revenda: true` quando a encomenda foi feita como revendedor: a
 *     declaração fica registada, mas a livre resolução não se aplica a
 *     compras para revenda -- a página di-lo, e não fala de aviso de receção
 *     nem dos catorze dias para devolver, que são do consumidor.
 *   · 429 {error: 'too_many_statements'} quando a encomenda já tem as
 *     declarações todas que o Worker aceita: esperar não resolve, e a página
 *     manda retratar-se por email. O 429 do limite por IP é outro
 *     ('too_many_requests'), e esse passa com uns minutos.
 *
 * `aria-disabled` e não `disabled` enquanto envia: desactivar o botão em que
 * se acabou de carregar tira-lhe o foco, e quem usa teclado ou leitor de ecrã
 * fica sem saber onde está. O formulário lê-se ANTES do primeiro await --
 * depois dele, `ev.currentTarget` já é null. */
function retratacao() {
  const form = $('[data-retratacao]');
  if (!form) return;
  const msg = $('[data-retratacao-msg]');
  const ok = $('[data-retratacao-ok]');
  const dizer = (texto) => { if (!msg) return; msg.textContent = texto; msg.hidden = !texto; };

  if (!API) { dizer(tj('retratacao.indisponivel')); return; }
  form.hidden = false;

  const botao = $('[data-retratacao-confirmar]', form);
  const campo = form.elements.encomenda;
  /* O número tal como vem no email é «IC-» e doze caracteres. Aceita-se como
     a pessoa o escrever -- em minúsculas, com espaços, sem o hífen, ou sem o
     «IC-» -- e arruma-se antes de validar. */
  const arrumar = () => {
    let v = campo.value.toUpperCase().replace(/[\s.]+/g, '');
    if (/^IC[A-Z0-9]{12}$/.test(v)) v = `IC-${v.slice(2)}`;
    else if (/^[A-Z0-9]{12}$/.test(v)) v = `IC-${v}`;
    campo.value = v;
    campo.setCustomValidity(v && !/^IC-[A-Z0-9]{12}$/.test(v) ? tj('retratacao.formatoEncomenda') : '');
  };
  campo.addEventListener('change', arrumar);
  campo.addEventListener('input', () => campo.setCustomValidity(''));

  let aEnviar = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (aEnviar) return;
    for (const el of [form.elements.nome, form.elements.email, form.elements.artigos]) el.value = el.value.trim();
    arrumar();
    if (!form.reportValidity()) return;

    const corpo = {
      nome: form.elements.nome.value,
      encomenda: campo.value,
      email: form.elements.email.value,
      artigos: form.elements.artigos.value,
      lingua: LINGUA || 'pt',
    };
    aEnviar = true;
    botao.setAttribute('aria-disabled', 'true');
    dizer(tj('retratacao.aEnviar'));
    try {
      const r = await fetch(`${API}/retratacao`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        const quando = new Date(j.recebidoEm ?? j.recebido);
        const valida = !Number.isNaN(quando.getTime());
        /* A encomenda, a data e a hora estão nas duas frases (a nova e a
           repetida): escreve-se em todas. */
        const escrever = (sel, texto) => { for (const el of $$(sel, ok)) el.textContent = texto; };
        escrever('[data-retratacao-encomenda]', corpo.encomenda);
        escrever('[data-retratacao-data]', valida
          ? quando.toLocaleDateString(LOCALE_DATAS, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Lisbon' }) : '—');
        escrever('[data-retratacao-hora]', valida
          ? quando.toLocaleTimeString(LOCALE_DATAS, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' }) : '—');
        /* Só `true` conta: um Worker antigo, sem os campos, fica com a
           resposta de sempre (nova, com aviso, para o email escrito). */
        const repetido = j.repetido === true;
        const semAviso = j.aviso === false;
        const emailDiferente = j.emailDiferente === true;
        const revendaEnc = j.revenda === true;
        const consumidor = !revendaEnc;
        const mostrar = (sel, sim) => { for (const el of $$(sel, ok)) el.hidden = !sim; };
        mostrar('[data-retratacao-nova]', !repetido);
        mostrar('[data-retratacao-repetida]', repetido);
        /* Um parágrafo sobre o aviso, e um só:
           · nova, não saiu -- ficou registada, e a dona escreve-o em 24 horas;
           · repetida, não saiu -- o mesmo, sem voltar a dizer «ficou
             registada» logo a seguir a «não a registámos outra vez»;
           · repetida -- o aviso desta declaração já seguiu; nenhum novo;
           · nova, com o email da encomenda -- «vai receber»;
           · nova, com outro email -- foi para o da encomenda.
           Numa encomenda de revendedor, nenhum destes: o bloco da revenda diz
           que a livre resolução não se aplica e que respondemos por email --
           e some o parágrafo dos catorze dias para devolver. */
        mostrar('[data-retratacao-sem-aviso]', consumidor && semAviso && !repetido);
        mostrar('[data-retratacao-repetida-sem-aviso]', consumidor && semAviso && repetido);
        mostrar('[data-retratacao-aviso-antigo]', consumidor && !semAviso && repetido);
        mostrar('[data-retratacao-com-aviso]', consumidor && !semAviso && !repetido && !emailDiferente);
        mostrar('[data-retratacao-email-diferente]', consumidor && !semAviso && !repetido && emailDiferente);
        mostrar('[data-retratacao-revenda]', revendaEnc);
        mostrar('[data-retratacao-devolver]', consumidor);
        dizer('');
        form.hidden = true;
        ok.hidden = false;
        $('[data-retratacao-ok-titulo]:not([hidden])', ok)?.focus();
        return;
      }
      /* Os códigos do Worker (POST /retratacao): bad_email, bad_reference,
         bad_items, missing_name, name_too_long, bad_body, order_not_found
         (só quando a encomenda não existe: um email que não bate é gravado
         na mesma, com `emailDiferente`), too_many_statements (a encomenda já
         tem declarações a mais: esperar não resolve, e vem ANTES do 429
         genérico) e too_many_requests -- que tranca minutos, não segundos.
         Tudo o resto -- a origem recusada, o armazém em falta, uma rota que
         ainda não existe -- é «envie por email», que vale sempre. */
      const e = String(j.error || '');
      dizer(e === 'too_many_statements' ? tj('retratacao.erroMuitas')
        : r.status === 429 || e === 'too_many_requests' ? tj('retratacao.erroEspere')
        : e === 'bad_email' ? tj('retratacao.erroEmail')
          : e === 'bad_reference' ? tj('retratacao.formatoEncomenda')
            : e === 'bad_items' ? tj('retratacao.erroArtigos')
              : e === 'order_not_found' ? tj('retratacao.erroEncomenda')
                : ['missing_name', 'name_too_long', 'bad_body'].includes(e) ? tj('retratacao.erroCampos')
                  : tj('retratacao.erroGenerico'));
    } catch {
      dizer(tj('retratacao.semLigacao'));
    } finally {
      aEnviar = false;
      botao.removeAttribute('aria-disabled');
    }
  });
}

/* --- a página onde se paga, que até aqui era da ifthenpay -----------------
 *
 * Três desfechos, e o mais frequente não é «pago»: uma referência Multibanco
 * fica por pagar de propósito, durante dias. Por isso esta página não guarda
 * nada -- lê tudo de `/order` a cada volta, e pintar é escolher qual dos
 * blocos se mostra.
 *
 * O RELÓGIO DO MB WAY CONTA A PARTIR DE QUANDO O PEDIDO SAIU, e não de quando
 * a página abriu. São quatro minutos na app, e recarregar a página não os
 * devolve: ler a hora de nascimento da encomenda é a diferença entre dizer a
 * verdade e prometer tempo que já não existe.
 */
const MBWAY_SEGUNDOS = 240;

async function payPage() {
  const state = $('[data-pay-state]');
  if (!state) return;

  const id = new URLSearchParams(location.search).get('ref');
  const blocos = '[data-pay-mbway],[data-pay-mb],[data-pay-done],[data-pay-failed],[data-pay-unknown]';
  const mostrar = (qual) => {
    state.hidden = true;
    for (const d of $$(blocos)) d.hidden = true;
    const el = $(qual);
    if (el) el.hidden = false;
  };

  if (!id || !API) { state.textContent = tj('encomenda.naoEncontrada'); return; }

  const euros = (cents) => dinheiro(cents / 100);
  /* Uma referência Multibanco lê-se em grupos de três; copia-se sem espaços,
     porque é para um campo de uma aplicação de banco. São duas formas do mesmo
     número e cada uma serve para uma coisa. */
  const emGrupos = (r) => String(r).replace(/\D/g, '').replace(/(\d{3})(?=\d)/g, '$1 ');

  /* A ifthenpay devolve `2026-09-24`, que é uma data de base de dados e não uma
     coisa que se diga a alguém. E lê-se à mão em vez de se atirar a string ao
     `new Date()`: essa forma é interpretada como meia-noite UTC, e a quem
     estiver a oeste de Greenwich o browser mostrava o dia ANTERIOR -- uma
     referência a expirar um dia mais cedo do que expira, escrito com toda a
     confiança. Constrói-se em UTC e formata-se em UTC, e assim o dia que sai é
     o dia que entrou. */
  const porExtenso = (data) => {
    /* Aceita as DUAS formas que a ifthenpay já usou: a especificação deles
       mostra `2026-07-27` e a conta a sério devolveu `24-09-2026`. O Worker já
       normaliza, e isto aceita as duas na mesma -- uma encomenda guardada
       antes dessa correcção continua a ter a forma antiga lá dentro, e a
       página é lida por quem a tiver. */
    const t = String(data ?? '');
    const pt = /^(\d{2})-(\d{2})-(\d{4})$/.exec(t);
    const m = pt ? [t, pt[3], pt[2], pt[1]] : /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (!m) return t;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    try {
      return new Intl.DateTimeFormat(LOCALE_DATAS, {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
      }).format(d);
    } catch { return t; }
  };

  const escrever = (sel, texto) => { const el = $(sel); if (el) el.textContent = texto; };

  let relogio = null;
  const pararRelogio = () => { if (relogio) { clearInterval(relogio); relogio = null; } };

  function contar(criada) {
    const nasceu = Date.parse(criada ?? '');
    if (!Number.isFinite(nasceu)) return;           // sem hora, sem relógio
    const pintar = () => {
      /* O RELÓGIO É PRESO NOS DOIS EXTREMOS, e não só em baixo.
         `Math.max(0, …)` sozinho parece suficiente e não é: a hora de
         nascimento vem do servidor e a subtracção é feita com o relógio do
         telemóvel de quem está a ver. Basta o telemóvel estar atrasado para o
         tempo decorrido dar NEGATIVO e a conta passar dos quatro minutos --
         apareceu aqui «Time left: 627:02» num pedido de quatro minutos, com
         uma diferença de dez horas entre as duas máquinas. Um relógio a
         prometer dez horas num pedido que expira em quatro é pior do que não
         ter relógio nenhum.
         O tecto é o prazo, e quem decide de verdade continua a ser a ifthenpay
         com o código 101: isto é uma indicação, não a autoridade. */
      const decorridos = Math.floor((Date.now() - nasceu) / 1000);
      const faltam = Math.min(MBWAY_SEGUNDOS, Math.max(0, MBWAY_SEGUNDOS - decorridos));
      escrever('[data-pay-countdown]', `${Math.floor(faltam / 60)}:${String(faltam % 60).padStart(2, '0')}`);
      if (faltam === 0) pararRelogio();
    };
    pintar();
    pararRelogio();
    relogio = setInterval(pintar, 1000);
  }

  /* Os botões de copiar. `navigator.clipboard` não existe em contexto
     inseguro nem em todos os browsers, e um botão que não faz nada é pior do
     que não existir -- por isso há uma segunda via, e quando nenhuma resulta o
     botão diz «select it» em vez de fingir que copiou. */
  const copiavel = new Map();
  for (const b of $$('.pay-copy')) {
    b.addEventListener('click', async () => {
      const texto = copiavel.get(b.dataset.copy);
      if (!texto) return;
      let feito = false;
      try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(texto); feito = true; }
      } catch { feito = false; }
      if (!feito) {
        try {
          const t = document.createElement('textarea');
          t.value = texto; t.setAttribute('readonly', '');
          t.style.cssText = 'position:fixed;top:-100px;opacity:0';
          document.body.append(t); t.select();
          feito = document.execCommand('copy');
          t.remove();
        } catch { feito = false; }
      }
      const antes = b.textContent;
      b.textContent = feito ? tj('pagar.copiado') : tj('pagar.selecione');
      if (feito) b.dataset.copied = '';
      setTimeout(() => { b.textContent = antes; delete b.dataset.copied; }, 2000);
    });
  }

  let voltas = 0;
  let temporizador = null;

  async function ver() {
    let s;
    try {
      const r = await fetch(`${API}/order?id=${encodeURIComponent(id)}`);
      s = await r.json().catch(() => ({}));
      if (!r.ok) { mostrar('[data-pay-unknown]'); return false; }
    } catch {
      /* Uma falha de rede não muda o que está no ecrã: o que lá está continua
         verdade, e apagá-lo para escrever «não consegui verificar» tira a
         referência de quem a estava a copiar. */
      return true;
    }

    if (s.estado === 'paga') {
      /* O cesto esvazia-se só quando o pagamento está CONFIRMADO. Esvaziá-lo
         ao sair para pagar perde a encomenda de quem volta atrás para mudar
         uma linha -- e com Multibanco «sair para pagar» e «pagar» podem estar
         dois dias um do outro. */
      save(BASKET, { country: 'PT', lines: [] });
      paintCount();
      escrever('[data-pay-ref]', s.reference || id);
      pararRelogio();
      mostrar('[data-pay-done]');
      return false;
    }

    if (s.metodo === 'MBWAY') {
      if (s.mbway === 'expirado' || s.mbway === 'recusado') {
        pararRelogio();
        escrever('[data-pay-failed-title]',
          s.mbway === 'recusado' ? tj('mbway.recusadoTitulo') : tj('mbway.expirouTitulo'));
        escrever('[data-pay-failed-text]',
          s.mbway === 'recusado' ? tj('mbway.recusadoTexto') : tj('mbway.expirouTexto'));
        mostrar('[data-pay-failed]');
        return false;
      }
      escrever('[data-pay-amount]', euros(s.total));
      contar(s.criada);
      mostrar('[data-pay-mbway]');
      return true;
    }

    if (s.metodo === 'MB' && s.entidade && s.referencia) {
      copiavel.set('entity', String(s.entidade));
      copiavel.set('reference', String(s.referencia).replace(/\D/g, ''));
      copiavel.set('amount', (s.total / 100).toFixed(2));
      escrever('[data-pay-entity]', s.entidade);
      escrever('[data-pay-reference]', emGrupos(s.referencia));
      escrever('[data-pay-amount-mb]', euros(s.total));
      if (s.expira) {
        const caixa = $('[data-pay-expiry]');
        if (caixa) caixa.hidden = false;
        escrever('[data-pay-expiry-date]', porExtenso(s.expira));
      }
      mostrar('[data-pay-mb]');
      return true;
    }

    mostrar('[data-pay-unknown]');
    return false;
  }

  /* DUAS CADÊNCIAS, e não uma. Com o MB WAY há alguém a olhar para o ecrã com
     o telemóvel na mão: segundo e meio (eram cinco, e o «pago» chegava uns 10 s
     depois de aceitar na app -- o Renato, 20 out 2026). Com uma referência, o pagamento chega
     hoje à noite ou amanhã e sondar não adianta -- vinte segundos durante
     cinco minutos, para apanhar quem paga logo no home banking, e depois
     pára. O email é que traz a notícia, e o Worker trata dela sozinho. */
  async function volta() {
    const continuar = await ver();
    voltas++;
    if (!continuar) return;
    const mbway = !$('[data-pay-mbway]')?.hidden;
    if (!mbway && voltas > 15) return;
    if (mbway && voltas > 200) return;
    temporizador = setTimeout(volta, mbway ? 1500 : 20000);
  }

  /* Um separador escondido não pinta nem dispara temporizadores com fiabilidade
     -- e quem volta ao separador quer o estado de agora, não o de há dez
     minutos. */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && temporizador) {
      clearTimeout(temporizador);
      voltas = 0;
      volta();
    }
  });

  volta();
}

/* --- a página para onde a ifthenpay devolve o comprador ------------------- */
async function thankYouPage() {
  const state = $('[data-order-state]');
  if (!state) return;

  /* `ref` e não `session_id`, e `/order` e não `/session`.
     Os três nomes vinham do processador anterior e nenhum deles existe (o
     porquê está no registo do git, e não aqui: um comentário nomeando quem já
     não recebe o dinheiro viaja no JavaScript servido a toda a gente -- foi a
     guarda nova a apanhar-me a mim): a página lia um
     parâmetro que nunca chega, chamava uma rota que foi apagada, e comparava
     com `'paid'` quando o Worker responde `'paga'`. Estava partida de ponta a
     ponta contra o Worker novo -- e como o travão da pré-visualização nunca
     deixou lá chegar ninguém, nada disso tinha aparecido. */
  const id = new URLSearchParams(location.search).get('ref');
  const mostrar = (qual) => { state.hidden = true; const d = $(qual); if (d) d.hidden = false; };

  if (!id || !API) { state.textContent = tj('encomenda.naoEncontrada'); return; }

  try {
    const r = await fetch(`${API}/order?id=${encodeURIComponent(id)}`);
    const s = await r.json().catch(() => ({}));

    if (r.ok && s.estado === 'paga') {
      /* O cesto esvazia-se só quando o pagamento está CONFIRMADO. Esvaziá-lo
         quando o comprador sai para pagar perde a encomenda de quem volta
         atrás para mudar de ideias numa linha. E com Multibanco «sair para
         pagar» e «pagar» podem estar dois dias um do outro. */
      save(BASKET, { country: 'PT', lines: [] });
      paintCount();
      mostrar('[data-order-ok]');
      const ref = $('[data-order-ref]'); if (ref) ref.textContent = s.reference || id;
    } else if (r.ok) {
      /* Encomenda conhecida, pagamento por chegar: o desfecho NORMAL de uma
         referência Multibanco. O cesto fica como está -- ainda pode ser preciso. */
      mostrar('[data-order-waiting]');
      const ref = $('[data-order-ref-waiting]'); if (ref) ref.textContent = s.reference || id;
    } else {
      mostrar('[data-order-pending]');
    }
  } catch {
    state.textContent = tj('encomenda.naoVerificada');
  }
}


/* --- the one consent question on the site ---------------------------------
   The map is the only third-party content anywhere here, so it is the only
   place a question is owed. It is asked in front of the map, by whoever wants
   to see it, and the answer is remembered for next time. */
function mapConsent() {
  const box = $('[data-map]');
  if (!box) return;
  const show = () => {
    box.innerHTML = `<iframe title="${escRv(tj('mapa.titulo'))}" loading="lazy"`
      + ' referrerpolicy="no-referrer-when-downgrade"'
      + ' src="https://www.google.com/maps?q=Castelo+Branco,+Portugal&output=embed"></iframe>';
  };
  /* RETIRAR TEM DE SER TÃO FÁCIL COMO DAR (Lei 41/2004, art. 5.º): o botão
     «Deixar de carregar o mapa» (pages.mjs, contact) apaga a escolha guardada
     e tira o mapa na hora -- volta a fachada de antes, que nada carrega. Fica
     escondido enquanto não há nada para retirar. */
  const fachada = box.innerHTML;
  const retirar = $('[data-map-forget]');
  const ligar = () => {
    $('[data-map-load]', box)?.addEventListener('click', () => {
      save(MAP_OK, true); show();
      if (retirar) { retirar.hidden = false; retirar.focus(); }
    });
  };
  retirar?.addEventListener('click', () => {
    try { localStorage.removeItem(MAP_OK); } catch { /* nada a apagar */ }
    box.innerHTML = fachada;
    retirar.hidden = true;
    ligar();
    $('[data-map-load]', box)?.focus();
  });
  if (read(MAP_OK, false)) { show(); if (retirar) retirar.hidden = false; return; }
  ligar();
}

/* --- the basket page ------------------------------------------------------
   Everything on screen is recomputed from the catalogue, never from anything
   stored in the browser. The basket holds ids, quantities and option ids; a
   price that lived in localStorage would be a price the customer could edit. */
async function basketPage() {
  const wrap = $('[data-basket]');
  if (!wrap) return;
  const empty = $('[data-basket-empty]');
  const linesBox = $('[data-basket-lines]');
  const countrySel = $('[data-country]');

  const cat = await catalogue().catch(() => null);
  if (!cat) { linesBox.innerHTML = `<p class="muted">${escRv(tj('cesto.erroCarregar'))}</p>`; return; }
  // The reseller's prices first: painting retail and then swapping it would
  // show a total that is not the one they will pay.
  await esperarRevenda();

  const b = basket();
  if (countrySel && b.country) countrySel.value = b.country;
  countrySel?.addEventListener('change', () => {
    const cur = basket(); cur.country = countrySel.value; setBasket(cur); paint();
  });
  /* LEVANTAR SEM PORTES (pages.mjs, basket): a escolha guarda-se no cesto,
     como o país. Só vale nos países do sítio; fora deles o cesto volta ao
     envio, e o Worker recusaria o contrário (catalogue.js, priceOrder). */
  const caixaEntrega = $('[data-entrega]');
  if (caixaEntrega) {
    const marcado = caixaEntrega.querySelector(`input[value="${b.entrega === 'levantamento' ? 'levantamento' : 'envio'}"]`);
    if (marcado) marcado.checked = true;
    caixaEntrega.addEventListener('change', (ev) => {
      const cur = basket(); cur.entrega = ev.target.value === 'levantamento' ? 'levantamento' : 'envio'; setBasket(cur); paint();
    });
  }

  const euros = (n) => dinheiro(n);

  /* O CUPÃO NO CESTO: uma pergunta escondida por baixo dos totais, e o cupão
     aplicado numa linha dos totais, com «Remover». Numa sessão de revendedor
     não há: os preços de revenda já são o desconto (e o Worker recusa os
     dois juntos). */
  const caixaCupao = $('[data-cupao]');
  const abrirCupao = $('[data-cupao-abrir]');
  const formCupao = $('[data-cupao-form]');
  const notaCupao = $('[data-cupao-nota]');
  const dizerCupao = (texto) => { if (notaCupao) { notaCupao.textContent = texto || ''; notaCupao.hidden = !texto; } };
  const guardarCupao = (cupao) => { const cur = basket(); if (cupao) cur.cupao = cupao; else delete cur.cupao; delete cur.cupaoPendente; setBasket(cur); };
  if (caixaCupao) caixaCupao.hidden = revenda.activa;
  formCupao?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const campo = formCupao.elements.cupao;
    const botao = formCupao.querySelector('button');
    const codigo = String(campo.value || '').trim();
    if (!codigo) { campo.focus(); return; }
    botao.disabled = true;
    const r = await perguntarCupao(codigo, anteriorDoCupao(basket(), normalizarCodigo(codigo)));
    botao.disabled = false;
    if (r.cupao) {
      guardarCupao(r.cupao);
      campo.value = '';
      dizerCupao('');
      paint();
      $('[data-cupao-tirar]')?.focus();
    } else dizerCupao(r.erro);
  });
  $('[data-cupao-tirar]')?.addEventListener('click', () => {
    guardarCupao(null);
    dizerCupao('');
    paint();
    if (abrirCupao) { abrirCupao.open = true; formCupao?.elements.cupao.focus(); }
  });
  /* O cupão guardado confere-se ao abrir o cesto: pode ter acabado, ou a
     dona pode tê-lo mudado. O que veio numa ligação (?cupao=) entra aqui. */
  const conferirCupaoGuardado = async () => {
    if (revenda.activa) return;
    const cur = basket();
    const pendente = cur.cupaoPendente || null;
    const codigo = pendente || cur.cupao?.codigo;
    if (!codigo) return;
    const r = await perguntarCupao(codigo, anteriorDoCupao(cur, normalizarCodigo(codigo)));
    /* Entretanto o comprador pode ter tirado o cupão, ou aplicado outro: a
       resposta só conta se o cesto ainda estiver como estava quando se
       perguntou. */
    const agora = basket();
    if ((agora.cupaoPendente || null) !== pendente || (!pendente && agora.cupao?.codigo !== codigo)) return;
    if (r.cupao) { guardarCupao(r.cupao); dizerCupao(''); paint(); return; }
    /* Sem rede (ou à espera da janela das tentativas), nada muda: o código
       que veio numa ligação, ou do «Copiar» da janela de uma campanha, fica
       para a próxima vez que o cesto abrir. A frase não diz de onde veio. */
    if (!r.definitivo) return;
    guardarCupao(pendente ? agora.cupao ?? null : null);
    paint();
    dizerCupao(tj(pendente ? 'cupao.ligacao' : 'cupao.retirado', { codigo: normalizarCodigo(codigo) || String(codigo).toUpperCase(), motivo: r.erro }));
  };
  const ha = await stockPublico();
  const prazoCaixa = $('[data-basket-lead]');
  const temUm = (k) => Boolean(ha?.has(k)) && !esgotados.has(k);
  const livresRv = (k) => (esgotados.has(k) ? 0 : revenda.stock?.[k] ?? 0);

  /* THE ORDER'S LEAD TIME, decided as a whole: it comes from the shelf only if
     EVERY line can, and otherwise all of it is made and ships together. The
     public answer is yes or no -- the Worker is asked about this exact basket,
     never told how many there are; a reseller has the numbers and works it
     out here. Each call carries a turn number, so a slow answer about the
     basket as it was cannot paint over the basket as it is. */
  let vez = 0;
  async function avaliar(priced) {
    const minha = ++vez;
    const procura = {};
    const todas = priced.length > 0 && priced.every(({ p }) => p.skus || sempreEmStock(p));
    for (const { line, p } of priced) for (const k of p.skus ?? []) procura[k] = (procura[k] ?? 0) + line.qty;

    let deStock = false;
    let pouco = false;
    if (todas && !esgotouAgora) {
      if (!Object.keys(procura).length) {
        /* Only cathelier pieces: always in stock, nothing to ask. */
        deStock = true;
      } else if (revenda.activa && revenda.stock) {
        deStock = Object.entries(procura).every(([k, n]) => livresRv(k) >= n);
      } else if (Object.keys(procura).every(temUm)) {
        try {
          const q = Object.entries(procura).map(([k, n]) => `${k}:${n}`).join(',');
          const r = await fetch(`${API}/stock?cesto=${encodeURIComponent(q)}`, { cache: 'no-store' });
          deStock = r.ok && (await r.json()).deStock === true;
        } catch { deStock = false; }
        pouco = !deStock;
      }
    }
    if (minha !== vez || !prazoCaixa) return;
    prazoNoCesto = deStock ? 'stock' : 'encomenda';
    const d = prazoCaixa.dataset;
    /* Com uma peça da cathelier, os dias contam da aprovação do desenho. */
    prazoCaixa.textContent = deStock ? (priced.some(({ p }) => sempreEmStock(p)) && d.leadStockDesenho || d.leadStock)
      : [d.leadOrder, pouco ? d.leadFew : '', priced.length > 1 ? d.leadTogether : ''].filter(Boolean).join(' ');
    prazoCaixa.hidden = false;
    /* O mesmo prazo no resumo de cima do botão (ver paint()). */
    const prazoResumo = $('[data-resumo-prazo]');
    if (prazoResumo) { prazoResumo.textContent = prazoCaixa.textContent; prazoResumo.hidden = false; }
  }

  /* One line's own state. Out of stock is said on the line, so a basket that
     turns into three to four weeks shows which lamp did it. */
  function estadoDaLinha(p, qty) {
    if (!p.skus) return sempreEmStock(p) ? tj('cesto.emStock') : tj('cesto.porEncomenda');
    if (revenda.activa && revenda.stock) {
      const n = Math.min(...p.skus.map(livresRv));
      return n >= qty ? tj('cesto.emStockN', { n }) : n > 0 ? tj('cesto.soN', { n }) : tj('cesto.semStock');
    }
    if (!ha) return '';
    return !esgotouAgora && p.skus.every(temUm) ? tj('cesto.emStock') : tj('cesto.semStock');
  }

  function priceOf(line, qtdDaPeca = line.qty) {
    const p = cat.products[line.id];
    if (!p) return null;
    /* The reseller's discount comes off the piece, per unit; paid options are
       added at their normal price -- the same sum the Worker does, which is
       the one that is charged. Com preço por quantidade, a base é a do
       escalão, e um revendedor paga o mais baixo dos dois: nunca mais do que
       um cliente com o mesmo cesto. */
    const base = precoParaQuantidade(p, qtdDaPeca);
    const d = descontoDe(line.id, p.price);
    let each = Math.min(base, p.price - d);
    let pvpEach = base;
    /* Quantas peças é uma unidade desta linha: o conjunto dos 12 são 12
       (`pieces`) -- para os portes das encomendas pequenas (portesDaZona). */
    let pecas = 1;
    const shown = [];
    if (base < p.price) shown.push(tj('cesto.precoQuantidade', { n: qtdDaPeca, preco: base.toFixed(2).replace('.', ',') }));
    for (const o of p.options || []) {
      const value = (line.options || {})[o.id];
      if (value === undefined || value === '') continue;
      if (!aplica(o, line.options)) continue;
      if (o.type === 'choice') {
        const v = o.values.find((x) => x.id === value);
        if (!v) continue;
        each += (v.extra || 0) - menosNoConjunto(v, d, p.price);
        pvpEach += v.extra || 0;
        if (Number.isInteger(v.pieces) && v.pieces >= 2) pecas *= v.pieces;
        shown.push(`${nomeDaOpcao(cat, line.id, o)}: ${nomeDoValor(cat, line.id, o, v)}`);
      } else if (o.type === 'photo') {
        each += o.extra || 0;
        pvpEach += o.extra || 0;
        shown.push(tj('cesto.fotografia', { opcao: nomeDaOpcao(cat, line.id, o) }));
      } else {
        each += o.extra || 0;
        pvpEach += o.extra || 0;
        shown.push(tj('cesto.opcaoTexto', { opcao: nomeDaOpcao(cat, line.id, o), texto: value }));
      }
    }
    return {
      name: nomeDaPeca(cat, line.id, p), brand: p.brand, qty: line.qty, pecas, photo: p.photo, shown, each, total: each * line.qty,
      /* O que o revendedor poupa nesta linha, contra o PVP do mesmo cesto
         (já com o preço por quantidade): sem poupança, não se mostra o PVP. */
      pvpEach, pvpTotal: pvpEach * line.qty, desconto: pvpEach - each > 0.0001 ? pvpEach - each : 0,
      skus: skusDaEscolha(p, line.options),
    };
  }

  /* Levanta-se sem portes: só com o sítio ligado e para os países dele. A
     caixa da escolha e a morada mostram-se e escondem-se daqui. */
  function levantaraqui(cur) {
    if (!caixaEntrega) return false;
    const pais = String(cur.country || 'PT').slice(0, 2);
    const pode = caixaEntrega.dataset.entregaPaises.split(' ').includes(pais);
    caixaEntrega.hidden = !pode;
    const sim = pode && cur.entrega === 'levantamento';
    for (const caixa of $$('[data-morada]')) {
      caixa.hidden = sim;
      caixa.style.display = sim ? 'none' : '';
      const i = caixa.querySelector('input');
      if (i) { i.required = !sim; i.disabled = sim; }
    }
    return sim;
  }

  /* ENCOMENDAS PEQUENAS (a Cathia, 20 nov 2026: «2,50 € até 3 peças»; «os
     candeeiros não, deixa estar como está»; «ilhas igual»): até `ate`
     unidades, todas da `marca` (sem ela, de qualquer loja), nas zonas da
     lista, pagam `price` -- nunca mais do que os da zona. Um conjunto conta
     as peças que leva (`pecas`, 21 nov 2026: o conjunto dos 12 desejos são 12
     peças, não uma). A mesma conta do Worker (src/catalogue.js, portesDaZona). */
  function portesDaZona(s, zone, linhas) {
    const p = s.encomendasPequenas;
    const unidades = linhas.reduce((t, x) => t + (x.qty || 0) * (x.pecas || 1), 0);
    if (p && p.active === true && typeof p.price === 'number' && p.price >= 0 && Number.isInteger(p.ate) && p.ate >= 1
      && (p.zones || []).includes(zone.id) && unidades >= 1 && unidades <= p.ate
      && (!p.marca || linhas.every((x) => x.brand === p.marca))) return Math.min(p.price, zone.price);
    return zone.price;
  }

  function shippingFor(country, linhas) {
    const s = cat.shipping;
    const zone = s.zones.find((z) => z.countries.includes(country))
      ?? s.zones.find((z) => z.countries.includes(country.slice(0, 2)));
    if (!zone) return null;
    /* A primeira campanha da lista que vale hoje (src/lib/campanhas.mjs, e a
       mesma regra no Worker). `freeOver > 0`, como o Worker: uma campanha
       ligada sem valor dizia «grátis» aqui e cobrava os portes lá. */
    /* Em cada loja vale a primeira que a cobre; uma campanha de uma loja conta
       só as peças dela, ao PVP (o Renato, 22 out 2026; src/catalogue.js do
       Worker, campanhasDeHoje e valorParaCampanha). */
    /* Em condições (src/lib/campanhas.mjs, emCondicoes): um aviso não mexe nos
       portes, e uma campanha «sem mínimo» (`sempre`) basta ter uma peça que
       conte. */
    const emCondicoes = (x) => x?.active && (x.tipo === 'aviso' ? String(x.frase || '').trim() : (x.sempre === true || x.freeOver > 0));
    const emVigor = (Array.isArray(s.campaigns) ? s.campaigns : (s.campaign ? [s.campaign] : []))
      .filter((x) => emCondicoes(x) && dentroDasDatas(x.from, x.to));
    const valem = new Set(['ithos', 'cathelier'].map((m) => emVigor.find((x) => !x.marca || x.marca === m)).filter(Boolean));
    for (const c of valem) {
      if (c.tipo === 'aviso') continue;
      const conta = linhas.filter((x) => !c.marca || x.brand === c.marca).reduce((t, x) => t + x.pvpTotal, 0);
      const chega = c.sempre === true ? conta > 0 : conta >= c.freeOver - 1e-9;
      if (chega && (!(c.countries || []).length || c.countries.includes(country))) return 0;
    }
    return portesDaZona(s, zone, linhas);
  }

  function paint() {
    const cur = basket();
    const qtdPorPeca = {};
    for (const l of cur.lines) qtdPorPeca[l.id] = (qtdPorPeca[l.id] || 0) + (Number(l.qty) || 0);
    let priced = cur.lines.map((l) => ({ line: l, p: priceOf(l, qtdPorPeca[l.id]) })).filter((x) => x.p);
    /* O ESCALÃO DO REVENDEDOR (a dona, 21 out 2026: «até 500 € 25 %, a partir
       dos 500 € 30 %»): pelo valor do cesto a preço de venda ao público, sem
       portes -- a mesma conta do Worker (src/revenda.js, percentagensPara),
       que é a que se cobra. O PVP não depende do desconto, por isso a primeira
       volta chega para escolher; com o escalão, refazem-se os preços. */
    const notaEscalao = $('[data-rv-escalao]');
    if (notaEscalao) notaEscalao.hidden = true;
    if (revenda.activa && revenda.escaloes.length) {
      const pvpAntes = priced.reduce((t, x) => t + x.p.pvpTotal, 0);
      const ordem = revenda.escaloes.slice().sort((a, b) => a.desde - b.desde);
      const alcancado = ordem.filter((e) => e.desde <= pvpAntes + 1e-9).at(-1) ?? null;
      const seguinte = ordem.find((e) => e.desde > pvpAntes + 1e-9) ?? null;
      const mapa = alcancado ? alcancado.descontos : null;
      if (mapa !== revenda.mapa) {
        revenda.mapa = mapa;
        priced = cur.lines.map((l) => ({ line: l, p: priceOf(l, qtdPorPeca[l.id]) })).filter((x) => x.p);
      }
      if (notaEscalao && priced.length) {
        notaEscalao.textContent = seguinte
          ? tj('revenda.escalaoFalta', { falta: dinheiro(seguinte.desde - pvpAntes), desde: dinheiro(seguinte.desde) })
          : tj('revenda.escalaoActivo', { desde: dinheiro(alcancado.desde) });
        notaEscalao.hidden = false;
      }
    }
    // A line whose product left the catalogue is dropped rather than shown at
    // a price nobody can honour.
    if (priced.length !== cur.lines.length) { cur.lines = priced.map((x) => x.line); setBasket(cur); }

    const any = priced.length > 0;
    wrap.hidden = !any;
    if (empty) empty.hidden = any;
    /* O AVISO DAS PEÇAS PERSONALIZADAS, antes do botão de encomendar: uma
       linha com um nome, uma data ou uma frase não tem livre resolução desde
       que a encomenda é paga, e a lei quer isso dito antes da compra (DL
       24/2014, art. 4.º n.º 1 al. p)). A marca
       é a mesma que o Worker lê -- `personalises` na opção do catálogo -- e
       só conta com alguma coisa escrita: um candeeiro sem gravação não é
       personalizado.
       NUMA SESSÃO DE REVENDEDOR, NEM O AVISO NEM A LIGAÇÃO DA GARANTIA LEGAL:
       a caixa «compro para a minha empresa, para revenda» (obrigatória nessa
       sessão) diz que os direitos do consumidor não se aplicam; logo abaixo,
       «não têm os 14 dias de livre resolução» e «os seus direitos de
       garantia legal» diziam o contrário no mesmo ecrã. Quem compra para casa
       sai da sessão e compra como consumidor -- e aí volta tudo. */
    const aviso = $('[data-basket-personal]');
    if (aviso) {
      aviso.hidden = revenda.activa || !priced.some(({ line }) => (cat.products[line.id]?.options || [])
        .some((o) => o.personalises && String((line.options || {})[o.id] ?? '').trim() !== ''));
    }
    const direitos = $('.basket__direitos');
    if (direitos) direitos.hidden = revenda.activa;
    const resumo = $('[data-basket-resumo]');
    if (resumo) resumo.hidden = !any;
    if (!any) { vez++; prazoNoCesto = 'encomenda'; return; }

    linesBox.innerHTML = priced.map(({ line, p }, i) => `<div class="basket-line">
      <div class="frame">${p.photo
        ? `<img src="${escRv(`${BASE}/media/${p.photo}-200.webp`)}" alt="" width="200" height="200" loading="lazy">` : ''}</div>
      <div>
        <p class="basket-line__name">${escRv(p.name)}</p>
        ${p.shown.length ? `<p class="basket-line__opts">${p.shown.map(escRv).join(' · ')}</p>` : ''}
        <p class="basket-line__opts">${line.qty} × ${euros(p.each)}${p.desconto
          ? ` <span class="rv-rrp">${escRv(tj('cesto.pvp', { preco: euros(p.pvpEach) }))}</span>` : ''}</p>
        ${(() => { const e = estadoDaLinha(p, line.qty); return e ? `<p class="basket-line__stock">${escRv(e)}</p>` : ''; })()}
        <button class="basket-line__drop" type="button" data-drop="${i}">${escRv(tj('cesto.remover'))}</button>
      </div>
      <p class="basket-line__price">${euros(p.total)}</p>
    </div>`).join('');

    for (const btn of $$('[data-drop]', linesBox)) {
      btn.addEventListener('click', () => {
        const c = basket();
        c.lines.splice(Number(btn.dataset.drop), 1);
        setBasket(c); paint();
      });
    }

    const goods = priced.reduce((t, x) => t + x.p.total, 0);
    /* The same basket pays the same shipping: the free-shipping threshold is
       measured at retail value, as the Worker does, or a reseller would lose
       free shipping for paying less. */
    const levanta = levantaraqui(cur);
    const postDaZona = levanta ? 0 : shippingFor(cur.country || 'PT', priced.map((x) => x.p));
    /* O cupão muda os portes (num de portes grátis) e tira o desconto ao total. */
    const cupao = revenda.activa ? null : cur.cupao ?? null;
    const conta = cupao && postDaZona !== null ? descontoDoCupao(cupao, priced.map((x) => x.p), Math.round(postDaZona * 100)) : null;
    const post = conta?.aplica ? conta.portes / 100 : postDaZona;
    const desconto = conta?.aplica ? conta.desconto / 100 : 0;
    cupaoNoCheckout = conta?.aplica ? cupao.codigo : null;
    const rotuloCupao = $('[data-sum-cupao-rotulo]');
    const valorCupao = $('[data-sum-cupao]');
    if (rotuloCupao && valorCupao) {
      rotuloCupao.hidden = valorCupao.hidden = !cupao;
      const nome = $('[data-sum-cupao-nome]', rotuloCupao);
      if (nome) nome.textContent = cupao ? tj('cupao.linha', { codigo: cupao.codigo }) : '';
      valorCupao.textContent = !cupao ? '' : !conta?.aplica ? '—'
        : cupao.tipo === 'portes' && !conta.desconto ? tj('cupao.portesGratis') : `−${euros(desconto)}`;
    }
    if (abrirCupao) abrirCupao.hidden = Boolean(cupao);
    /* Com um cupão no cesto, a nota é a dele (não chega ao mínimo, é só de
       outra loja, os portes já eram grátis) -- ou nenhuma. Sem cupão, fica a
       última resposta a quem tentou um código. */
    if (cupao) dizerCupao(conta?.nota || '');
    const aPagar = post === null ? null : goods + post - desconto;
    $('[data-sum-goods]').textContent = euros(goods);
    $('[data-sum-shipping]').textContent = post === null ? tj('cesto.naoEnviamos')
      : post === 0 ? tj('cesto.gratis') : euros(post);
    $('[data-sum-total]').textContent = aPagar === null ? '—' : euros(aPagar);
    /* O RESUMO LOGO ACIMA DE «ENCOMENDAR E PAGAR» (pages.mjs, basket): os
       mesmos números desta pintura -- quantos artigos e o total já com os
       portes --; o prazo chega pelo avaliar(), como o do quadro do total. A
       retoma aparece só com um candeeiro (equipamento eléctrico) no cesto. */
    if (resumo) {
      const n = priced.reduce((t, x) => t + (Number(x.line.qty) || 0), 0);
      const artigos = (n === 1 ? resumo.dataset.um : resumo.dataset.varios).replace('{n}', String(n));
      const total = aPagar === null ? tj('cesto.naoEnviamos') : euros(aPagar);
      $('[data-resumo-linha]', resumo).textContent = `${artigos} · ${resumo.dataset.total.replace('{total}', total)}`;
      /* As características principais de cada artigo, imediatamente antes do
         botão (DL 24/2014, art. 5.º, n.º 2): nome, escolhas e quantidade --
         as mesmas linhas do cesto, que ficam muito acima quando há vários. */
      const lista = $('[data-resumo-lista]', resumo);
      if (lista) lista.innerHTML = priced.map(({ line, p }) => `<li>${line.qty} × ${escRv(p.name)}${p.shown.length ? ` — ${p.shown.map(escRv).join(' · ')}` : ''}</li>`).join('');
      const retoma = $('[data-basket-retoma]');
      if (retoma) retoma.hidden = !priced.some(({ p }) => p.brand === 'ithos');
    }
    avaliar(priced);
  }

  /* Repintar a partir do que está guardado inclui o país: outro separador
     pode tê-lo mudado, e o seletor ficava a dizer um e os portes a contar
     outro. */
  reavaliarCesto = () => { const pais = basket().country; if (countrySel && pais) countrySel.value = pais; paint(); };
  paint();
  conferirCupaoGuardado();
}

/* --- catalogue filters ----------------------------------------------------
   They wrap to two rows, with a "+N" that opens the rest. Nothing is ever off
   the screen without a way to know it is there. */
/* --- ordering the catalogue -------------------------------------------------
 *
 * Built here and not in the templates, deliberately: a control that cannot
 * work without a script should not exist without one. If this never runs, the
 * catalogue is simply in the shop's own order, which is a correct page.
 *
 * It reorders the DOM rather than setting CSS `order` on a grid. Visual order
 * and tab order then stay the same thing -- with CSS order they part company
 * silently, and a keyboard reader tabs through a sequence nobody can see.
 *
 * "Newest" only appears when the products can answer it. There is no date on
 * any product today: `order` is the arrangement the owner chooses by hand, and
 * offering it as "newest" would be a control that lies. The moment two
 * products carry an `added` date in the back office, the option appears.
 */
/* A ORDEM DO SEPARADOR (a dona, 20 out 2026: «em cada separador, por exemplo
   no Natal, conseguir alterar a ordem do aparecimento das peças»). O botão do
   filtro traz a ordem escolhida no painel em data-ordem (endereços separados
   por espaços); com «A nossa ordem», as peças desse separador aparecem por
   ela, e as que lá não estão vêm depois, pela ordem de sempre -- a mesma
   conta do gerador (src/lib/ordem.mjs). O filtro avisa a ordenação quando
   muda, e é ela quem arruma a lista. */
let reordenarLista = () => {};
function pelaOrdemDoFiltro(cards) {
  const b = document.querySelector('[data-filters] [data-filter][aria-pressed="true"]');
  const lista = (b?.dataset.ordem ?? '').split(' ').filter(Boolean);
  if (!lista.length) return cards;
  const lugar = new Map(lista.map((s, i) => [s, i]));
  return cards.map((c, k) => ({ c, k, l: lugar.get(c.dataset.product) ?? Infinity }))
    .sort((a, b) => a.l - b.l || a.k - b.k).map((x) => x.c);
}

function sorting() {
  const list = $('[data-product-list]');
  const bar = $('[data-filters]');
  if (!list || !bar) return;
  const cards = $$('.card', list);
  if (cards.length < 2) return;

  const num = (c) => Number(c.dataset.price || 0);
  const when = (c) => c.dataset.added || '';
  const dated = cards.filter((c) => when(c)).length;

  const ORDERS = [
    ['shop', tj('ordenar.nossa'), null],
    ['low', tj('ordenar.precoSobe'), (a, b) => num(a) - num(b)],
    ['high', tj('ordenar.precoDesce'), (a, b) => num(b) - num(a)],
    ...(dated >= 2 ? [['new', tj('ordenar.novos'), (a, b) => when(b).localeCompare(when(a))]] : []),
  ];

  // The arrangement the page arrived in, kept so "Our order" can be given back
  // exactly -- rebuilding it from a field would be a second source of truth.
  const asBuilt = cards.slice();

  const box = document.createElement('div');
  box.className = 'sortby';
  const id = 'sortby-' + Math.random().toString(36).slice(2, 8);
  const label = document.createElement('label');
  label.className = 'sortby__label';
  label.htmlFor = id;
  label.textContent = tj('ordenar.rotulo');
  const sel = document.createElement('select');
  sel.className = 'sortby__select';
  sel.id = id;
  for (const [id2, text] of ORDERS) {
    const o = document.createElement('option');
    o.value = id2; o.textContent = text;
    sel.append(o);
  }
  /* O <select> vai dentro de um invólucro só por causa da seta: um <select>
     não aceita ::before nem ::after, por isso a seta tem de se pendurar em
     alguma coisa, e pendurá-la na linha inteira dependia de o select ser o
     último e estar encostado à direita. Assim está presa ao próprio controlo. */
  const caixa = document.createElement('span');
  caixa.className = 'select';
  caixa.append(sel);
  box.append(label, caixa);
  bar.after(box);

  const arrumar = () => {
    const chosen = ORDERS.find(([id2]) => id2 === sel.value);
    const order = chosen && chosen[2] ? asBuilt.slice().sort(chosen[2]) : pelaOrdemDoFiltro(asBuilt);
    /* One fragment, one insertion: appending 26 cards one at a time to a live
       grid is 26 layouts. */
    const frag = document.createDocumentFragment();
    for (const c of order) frag.append(c);
    list.append(frag);
  };
  sel.addEventListener('change', arrumar);
  /* O filtro corre antes desta função ao arrancar (uma morada com #christmas
     já o escolheu): arruma-se uma vez agora, e daí em diante a cada filtro. */
  reordenarLista = arrumar;
  arrumar();
}

function filters() {
  const box = $('[data-filters]');
  if (!box) return;
  const list = $('[data-product-list]');
  const none = $('[data-no-results]');
  const chips = $$('[data-filter]', box);

  // ONE way in. A click, the address the page opened at, and the Back button
  // all arrive here, so a filter can never mean two different things.
  function apply(want) {
    let shown = 0;
    for (const other of chips) other.setAttribute('aria-pressed', String(other.dataset.filter === want));
    for (const card of $$('[data-family]', list)) {
      // A lamp can belong to more than one family, so compare against the list
      // rather than against a single word.
      const show = want === 'all' || card.dataset.family.split(' ').includes(want);
      card.style.display = show ? '' : 'none';
      if (show) shown++;
    }
    if (none) none.hidden = shown > 0;
    const nota = $('[data-custom-note]');
    if (nota) nota.hidden = want !== 'custom';
    reordenarLista();                         // a ordem própria deste separador, se tiver
    open();                                   // a chosen chip must never hide
  }

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    const want = b.dataset.filter;
    apply(want);
    // Keep the address in step: a chosen filter can then be shared, and a
    // reload lands back on it. Replace and not push, because the chips are one
    // page seen ten ways and not ten pages -- Back should leave.
    history.replaceState(null, '', want === 'all'
      ? location.pathname + location.search
      : `#${encodeURIComponent(want)}`);
  });

  // The circles on the cathelier home point here with the occasion in the
  // fragment. Reading it is the only thing that makes those links true.
  function fromAddress(start) {
    const raw = location.hash.slice(1);
    let want = '';
    try { want = decodeURIComponent(raw); } catch { want = raw; }
    /* Uma palavra antiga passa a ser a nova, e a morada acerta-se: quem
       partilhar a seguir já partilha a certa. */
    /* `hasOwn` e não `FRAGMENTOS_ANTIGOS[want]`: o objecto herda do
       Object.prototype, e um #constructor na morada devolvia uma função. */
    if (Object.hasOwn(FRAGMENTOS_ANTIGOS, want)) {
      want = FRAGMENTOS_ANTIGOS[want];
      history.replaceState(null, '', `#${encodeURIComponent(want)}`);
    }
    if (want && chips.some((c) => c.dataset.filter === want)) apply(want);
    // An unknown word shows everything rather than nothing: a stale link is a
    // disappointment, an empty page looks broken. At the start we do not even
    // do that, because apply() unfolds the chips and the page ships folded.
    else if (!start) apply('all');
  }
  addEventListener('hashchange', () => fromAddress(false));

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'filter filter--more';
  more.hidden = true;
  more.addEventListener('click', open);
  box.appendChild(more);

  let opened = false;
  function open() { opened = true; for (const c of chips) c.hidden = false; more.hidden = true; }

  function fold() {
    if (opened) return;
    for (const c of chips) c.hidden = false;
    more.hidden = false;
    more.textContent = '+0';
    const tops = [...new Set(chips.map((c) => Math.round(c.offsetTop)))].sort((a, b) => a - b);
    if (tops.length <= 2) { more.hidden = true; return; }
    const limit = tops[1];
    let hidden = 0;
    for (const c of chips) if (Math.round(c.offsetTop) > limit) { c.hidden = true; hidden++; }
    more.textContent = `+${hidden}`;
    // The "+N" takes room of its own. If putting it there pushes it onto a
    // third row, hide one more chip until it fits — otherwise the cure adds
    // back the row it came to remove.
    let guard = chips.length;
    while (Math.round(more.offsetTop) > limit && guard-- > 0) {
      const last = chips.filter((c) => !c.hidden).pop();
      if (!last || last === chips[0]) break;  // "All" always stays
      last.hidden = true;
      more.textContent = `+${++hidden}`;
    }
    more.setAttribute('aria-label', tjn('filtros.mais', hidden));
  }

  fromAddress(true);   // before fold(): a pre-chosen chip must not be one of the hidden ones
  fold();
  addEventListener('resize', fold, { passive: true });
  // Chips are measured with the fallback font until the real one arrives, and
  // the answer changes when it does.
  document.fonts?.ready.then(fold);
}

/* --- the other photographs, on the card ------------------------------------
   Pointing at a card walks through the lamp's other photographs and gently
   grows the picture; leaving puts the first one back. The first photograph is
   the one that frames the piece properly — it is chosen per product in the
   content, never taken to be photograph number one — so the card always
   RETURNS to it rather than stopping wherever the cycle happened to be.

   Only where there is a pointer to hover with. On a phone this would either
   never fire or fire on the tap that was meant to open the lamp, so the whole
   thing is gated on `(hover: hover) and (pointer: fine)`; the dots under the
   frame are the only part a touch screen sees, and they say how many
   photographs are waiting inside.

   Nothing is preloaded. Twenty-six cards times four photographs is a hundred
   requests for pictures almost nobody scrolls to; the swap happens on the
   first hover and the browser fetches then. */
function cardShots() {
  /* THE THREE MOVES.
   *
   * Every change of photograph is the same three, and the third one is the
   * whole design:
   *   1. a second layer takes the next photograph, settled into place with
   *      transitions off, and is NOT shown until it has real pixels;
   *   2. it dissolves in over the first, which stays fully opaque underneath;
   *   3. once the dissolve is done, the FIRST layer is repointed at the same
   *      photograph and the second is snapped back to invisible with the
   *      transition suppressed. Both hold the identical picture at that
   *      instant, so the handover cannot be seen.
   *
   * Move 3 is what makes the card return to its resting shape after every
   * step, not just at the end of the loop: one layer, in flow, opaque,
   * scale 1, showing what it says it is showing. The alternative -- leaving
   * whichever layer happens to be on top -- means the card's correct state
   * depends on an animation having finished, and this project has already
   * paid for that lesson twice.
   *
   * The clicking of a thumbnail works even where the drift does not: it is a
   * deliberate act, so it runs on a phone, under reduced motion, and with a
   * keyboard. Only the automatic drift is gated on a fine pointer. */
  /* A RESERVA É DE TODOS OS CARTÕES, e vem antes de qualquer desistência.
     Estava presa ao laço de baixo, que só olha para quem tem `data-shots`: um
     produto sem fotografia nenhuma ficava sem tira, e o nome dele subia em
     relação ao do vizinho na mesma linha da grelha -- que é exactamente o que
     a fila vazia veio evitar. */
  for (const t of $$('.card__thumbs')) t.classList.add('ready');

  const cards = $$('[data-shots]');
  if (!cards.length) return;

  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DRIFTS = FINE && !CALM;

  /* MAIS DEPRESSA (a dona, 20 out 2026: «os produtos que não tiverem vídeo,
     devia passar mais rápido para as fotos seguintes»). Eram 1,4 s antes da
     primeira troca, 2,6 s em cada fotografia e 0,9 s de dissolver: a segunda
     fotografia aparecia aos 2,5 s. Agora aparece a pouco mais de 1 s, e cada
     uma fica 2 s. O zoom e o dissolver do CSS (--shot-zoom, --shot-fade)
     acompanham estes números. */
  const FIRST = 500;    // before the first change
  const ZOOM = 1500;    // the dwell, which is also the length of the zoom
  const FADE = 500;     // the dissolve
  const DWELL = 120;    // pointer must stay before anything is fetched
  const WARM = 700;     // deadline on decode, never an open-ended wait

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  for (const card of cards) {
    const shots = card.dataset.shots.split(',').filter(Boolean);
    const frame = $('.card__frame', card);
    const base = frame && $('picture', frame);
    /* Um candeeiro de uma só fotografia não tem tira, mas guarda o lugar dela:
       sem isso o nome dele fica cinquenta pixels acima do nome do vizinho, na
       mesma linha da grelha. Quem guarda o lugar é o script, e não o CSS, para
       que sem JavaScript não haja lugar nenhum guardado em lado nenhum. */
    /* O LUGAR É GUARDADO JÁ; SÓ AS IMAGENS É QUE ESPERAM.
       A tira só ganhava altura quando o observador a enchia, e até lá media
       zero: o cartão dava um salto de quarenta e três pixels à passagem do
       leitor. Ficava escondido abaixo da dobra porque o observador dispara
       300px antes, mas escondido não é resolvido -- e num telemóvel, onde a
       tira passou a existir, é onde menos se perdoa. Agora todos os cartões
       reservam o espaço à primeira pintura, com os botões vazios e sem
       contorno (ver `.card__thumb:empty`), e o que o observador faz é só pôr
       lá as fotografias. Inclui os de uma só fotografia, que reservam e nunca
       enchem: sem isso o nome deles ficava mais alto que o do vizinho. */
    if (!frame || !base || shots.length < 2) continue;
    /* Fill the strip. It is shown at every width now -- the owner asked for
       the other photographs on a phone too -- so the only thing still gated
       on a pointer is the automatic drift, further down. */
    const strip = $('.card__thumbs', card);
    const thumbs = $$('.card__thumb', card);
    const fillStrip = () => {
      if (!strip || strip.dataset.filled) return;
      const dir = card.dataset.dir;
      thumbs.forEach((t, n) => {
        const name = shots[n];
        const im = document.createElement('img');
        im.src = `${BASE}/media/${dir}/${name}-200.webp`;
        im.srcset = `${BASE}/media/${dir}/${name}-120.webp 120w, ${BASE}/media/${dir}/${name}-200.webp 200w`;
        /* 32px no telemóvel e 56 a partir de 48rem, que é o que o CSS
           desenha. Dizer 56 em todo o lado fazia um telemóvel de DPR 3 pedir
           o ficheiro de 200w para uma caixa de 32. */
        im.sizes = '(min-width: 48rem) 56px, 32px';
        im.width = 200; im.height = 200;
        im.alt = '';
        im.loading = 'lazy';
        im.decoding = 'async';
        im.fetchPriority = 'low';
        t.append(im);
      });
      strip.dataset.filled = 'yes';
    };
    /* And it follows the reader down the page. `loading="lazy"` did not help
       here: the images are created after layout, and Chrome's threshold
       reaches about 1250px below the fold, so all sixty-seven were fetched at
       once -- 176 KB for twenty-six cards of which four are on screen. An
       observer builds a card's strip when the card is close to being seen.
       Isto vale ainda mais desde que a tira aparece no telemóvel: é lá que os
       sessenta e sete ficheiros de uma vez doíam mais, e é lá que o observador
       os reduz ao punhado que está à vista. */
    if (strip) {
      if (typeof IntersectionObserver === 'function') {
        const eye = new IntersectionObserver((entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            fillStrip();
            eye.disconnect();
          }
        }, { rootMargin: '300px' });
        eye.observe(card);
      } else {
        fillStrip();
      }
    }

    let at = 0;          // which photograph layer A is holding
    let chosen = null;   // a thumbnail the reader picked; the drift respects it
    let over = null;     // layer B, while it exists
    let run = 0;         // bumped on every stop, so a stale step gives up

    /* The addresses are NEVER composed, only rewritten. Layer B is a clone of
       the frame's own <picture>, so it already carries the right widths, the
       right `sizes` and the address prefix -- which this project once shipped
       missing for days. Swapping the photograph's name inside them cannot get
       any of that wrong. */
    const rename = (url, name) => url.replace(/\/[^/]+-(\d+)\.(avif|webp)/g, `/${name}-$1.$2`);
    const point = (pic, name) => {
      for (const s of $$('source', pic)) s.srcset = rename(s.srcset, name);
      const im = $('img', pic);
      im.setAttribute('src', rename(im.getAttribute('src'), name));
    };

    /* Real pixels, or no dissolve at all. The deadline aborts the STEP; it
       never licenses a fade into an empty box, because layer A underneath is
       still correct and waiting costs nothing while fading into nothing costs
       the whole card. `decode()` rejects whenever the source changes mid
       flight, so the promise settling is not the test -- the bitmap is. */
    const hasPixels = (pic) => {
      const im = $('img', pic);
      const done = (im.decode ? im.decode() : Promise.resolve()).catch(() => {});
      return Promise.race([done, wait(WARM)]).then(() => im.complete && im.naturalWidth > 0);
    };

    const markThumbs = () => {
      thumbs.forEach((t, n) => {
        const on = n === at;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-pressed', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
    };

    const makeOver = () => {
      const pic = base.cloneNode(true);
      const im = $('img', pic);
      im.setAttribute('alt', '');
      im.setAttribute('loading', 'eager');
      /* The first four cards on a page are built eager and high priority. A
         verbatim clone would inherit that and put a decoration ahead of the
         covers the reader is scrolling towards. */
      im.setAttribute('fetchpriority', 'low');
      pic.setAttribute('aria-hidden', 'true');
      pic.classList.add('over', 'still');
      frame.append(pic);
      return pic;
    };

    /* One step: show `n`, and leave the card at rest holding it. */
    const step = async (n, mine) => {
      if (!over) over = makeOver();
      point(over, shots[n]);
      over.offsetWidth;                 // settle it before anything animates
      over.classList.remove('still');
      if (!(await hasPixels(over))) { clean(); return false; }
      if (mine !== run) return false;

      over.classList.add('up');
      await wait(FADE);
      if (mine !== run) return false;

      at = n;
      point(base, shots[at]);
      markThumbs();
      await hasPixels(base);            // a cache hit: the file is in hand
      if (mine !== run) return false;
      over.classList.add('still');
      over.classList.remove('up');
      over.offsetWidth;
      over.classList.remove('still');

      /* And the zoom starts over. Without this the layer in flow reaches 1.05
         on the first photograph and stays there: the owner asked for the
         picture to creep in a little before each change, "e assim
         sucessivamente", so every photograph has to begin at 1 again. Pinned
         with the transition off and released one reflow later, which is the
         same trick move 3 uses above -- a value set and released in the same
         frame animates from nothing. */
      restartZoom();
      return true;
    };

    const clean = () => {
      if (over) { over.remove(); over = null; }
    };

    const restartZoom = () => {
      if (CALM) return;
      base.classList.add('still');
      base.style.scale = '1';
      base.offsetWidth;
      base.classList.remove('still');
      base.style.scale = '';            // back to the CSS value, which is 1.05
    };

    /* --- the automatic drift ------------------------------------------- */
    let dwellTimer = null;
    let driving = false;

    const drive = async () => {
      const mine = run;
      driving = true;
      card.dataset.showing = 'yes';     // starts the zoom on the layer in flow
      /* A segunda fotografia pede-se já, e não só na troca: com 0,5 s até
         lá, chega a tempo e dissolve logo, sem a espera do descodificar. */
      if (!over) over = makeOver();
      point(over, shots[(at + 1) % shots.length]);
      await wait(FIRST);
      while (mine === run) {
        const next = (at + 1) % shots.length;
        if (!(await step(next, mine))) break;
        if (mine !== run) break;
        await wait(ZOOM);
      }
      driving = false;
    };

    const start = () => {
      /* Com vídeo, o rato parado toca o vídeo em vez de passar pelas
         fotografias (videosDosCartoes, mais abaixo). */
      if (!DRIFTS || driving || card.dataset.video) return;
      drive();
    };

    const stop = async () => {
      run++;
      clearTimeout(dwellTimer); dwellTimer = null;
      delete card.dataset.showing;
      driving = false;
      clean();
      /* Back to whichever photograph the reader chose, or the cover. */
      base.style.scale = '';
      const back = chosen === null ? 0 : chosen;
      if (at !== back) { at = back; point(base, shots[at]); markThumbs(); }
    };

    /* AS MINIATURAS SÃO PARA ESCOLHER. Com o rato nelas a deriva pára -- na
       fotografia em que está, sem voltar à capa --, para nada mudar debaixo
       do rato (com uma fotografia a cada 2 s, a marca da miniatura fugia de
       onde se ia carregar). De volta à fotografia, recomeça, se nenhuma foi
       escolhida entretanto. */
    const pausar = () => {
      run++;
      clearTimeout(dwellTimer); dwellTimer = null;
      delete card.dataset.showing;
      driving = false;
      clean();
      base.style.scale = '';
    };
    strip?.addEventListener('pointerenter', pausar);
    strip?.addEventListener('pointerleave', (e) => {
      if (chosen !== null || !card.contains(e.relatedTarget)) return;
      clearTimeout(dwellTimer);
      dwellTimer = setTimeout(start, DWELL);
    });

    /* A pointer crossing a card is not a visitor looking at it. Nothing is
       fetched, cloned or decoded until it has stayed put: a mouse swept across
       the catalogue touches all twenty-six cards in a second, and the old code
       fired an uncancellable request for each one. */
    card.addEventListener('pointerenter', () => {
      clearTimeout(dwellTimer);
      dwellTimer = setTimeout(start, DWELL);
    });
    card.addEventListener('pointerleave', stop);
    card.addEventListener('focusin', () => { clearTimeout(dwellTimer); start(); });
    card.addEventListener('focusout', (e) => { if (!card.contains(e.relatedTarget)) stop(); });

    /* --- choosing one ---------------------------------------------------- */
    thumbs.forEach((t, n) => {
      t.addEventListener('click', async () => {
        run++;                          // a choice outranks the drift
        clearTimeout(dwellTimer);
        driving = false;
        delete card.dataset.showing;
        chosen = n;
        /* O vídeo do cartão lê isto: com outra fotografia escolhida, não
           volta a tocar por cima dela (videosDosCartoes). */
        if (n) card.dataset.escolhida = String(n); else delete card.dataset.escolhida;
        if (n === at) { clean(); markThumbs(); return; }
        const mine = run;
        if (CALM || !over) {
          // No dissolve asked for, or nothing to dissolve from: go straight.
          at = n; point(base, shots[at]); markThumbs(); clean();
          return;
        }
        await step(n, mine);
        clean();
      });
      /* Arrow keys move within the strip, which is why only the chosen
         thumbnail is tabbable: twenty-six cards times six photographs would
         otherwise be a hundred and fifty-six stops between the filters and
         the footer. */
      t.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const to = thumbs[(n + d + thumbs.length) % thumbs.length];
        to.tabIndex = 0; to.focus();
      });
    });
  }
}


/* --- product gallery ------------------------------------------------------ */
/* --- the photograph, full size ---------------------------------------------
 *
 * Panning is the browser's job, not mine. In "actual size" the photograph is
 * given its own pixel width inside a scrolling stage, so dragging, the
 * trackpad, the scrollbars, a two-finger swipe and the keyboard all pan it
 * without a line of code from me -- and pinch-zoom on a phone keeps working,
 * because nothing here touches touch-action. Hand-written pan is where this
 * sort of thing goes wrong, and none of it would beat what is already there.
 *
 * The stage ships empty: a product page carries no second copy of a
 * photograph nobody has asked to see, and the 1400px rendition is fetched only
 * by someone who wants it.
 */
function lightbox() {
  const box = $('.lightbox');
  const stage = $('[data-box-stage]');
  const opener = $('[data-box-open]');
  const g = $('[data-gallery]');
  if (!box || !stage || !g) return;

  // Chrome restores a <dialog>'s open attribute across a reload, the same trap
  // the menu already carries: a dialog that is open cannot be opened again.
  if (box.open) box.close();

  let last = null;                      // what to give the focus back to

  /* PASSAR ENTRE AS FOTOGRAFIAS (a dona, 20 out 2026: «depois devia dar para
     passar entre imagens em tamanho grande»). A lupa conhece as fotografias
     da galeria, pela ordem (os vídeos ficam de fora: não há o que ampliar),
     e passa entre elas com as setas, com as do teclado e, no telemóvel, a
     deslizar o dedo. Ao fechar, a galeria fica na que se estava a ver. */
  const slides = $$('.gallery__slide', g);
  const fotos = slides.filter((sl) => $('picture', sl));
  const prev = $('[data-box-prev]', box);
  const next = $('[data-box-next]', box);
  const count = $('[data-box-count]', box);
  let atual = 0;

  /* Sem botão de tamanho real: a lupa mostra a fotografia inteira à maior
     dimensão que cabe, e mais nada. Um segundo estado dentro de um visor que
     já é um estado era uma escolha a pedir outra escolha. */
  const fit = () => stage.scrollTo(0, 0);

  const pintar = (i) => {
    if (!fotos.length) return false;    // $(…, undefined) would search the whole page
    atual = (i + fotos.length) % fotos.length;
    const from = $('picture', fotos[atual]);
    if (!from) return false;
    stage.replaceChildren();
    const pic = from.cloneNode(true);
    const im = $('img', pic);
    /* The viewer wants the biggest rung there is, and the slide's srcset is
       written for a 560px column. Asking for the largest candidate by hand
       would mean composing a URL; raising `sizes` lets the browser pick from
       the srcset it already has -- which carries the address prefix and the
       widths that actually exist. */
    for (const so of $$('source', pic)) so.sizes = '100vw';
    im.sizes = '100vw';
    im.removeAttribute('loading');
    im.removeAttribute('fetchpriority');
    im.className = 'lightbox__img';
    stage.append(pic);
    fit();
    const varias = fotos.length > 1;
    if (prev) prev.hidden = !varias;
    if (next) next.hidden = !varias;
    if (count) count.textContent = varias ? `${atual + 1} / ${fotos.length}` : '';
    return true;
  };

  const show = (i) => {
    if (!pintar(i)) return;
    if (box.open) box.close();
    box.showModal();
    document.documentElement.classList.add('menu-open');   // the same derived lock
    $('[data-box-close]', box)?.focus();
  };

  const hide = () => {
    if (box.open) box.close();
    document.documentElement.classList.remove('menu-open');
    stage.replaceChildren();            // nothing decoded is kept around
    (last && last.isConnected ? last : opener)?.focus();
  };

  const naGaleria = () => slides.findIndex((sl) => {
    const r = sl.getBoundingClientRect(); const gr = g.getBoundingClientRect();
    return Math.abs(r.left - gr.left) < 2;          // the one on screen
  });

  opener?.addEventListener('click', () => {
    last = opener;
    const i = fotos.indexOf(slides[naGaleria()]);
    show(i >= 0 ? i : 0);
  });

  /* Clicking the photograph itself opens it too -- it is what everyone tries
     before they look for a button. */
  g.addEventListener('click', (ev) => {
    if (ev.target.closest('button, a, video')) return;
    const i = fotos.indexOf(ev.target.closest('.gallery__slide'));
    if (i < 0) return;
    last = opener;
    show(i);
  });

  prev?.addEventListener('click', () => pintar(atual - 1));
  next?.addEventListener('click', () => pintar(atual + 1));
  box.addEventListener('keydown', (ev) => {
    if (fotos.length < 2 || ev.altKey || ev.metaKey || ev.ctrlKey) return;
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); pintar(atual - 1); }
    if (ev.key === 'ArrowRight') { ev.preventDefault(); pintar(atual + 1); }
  });
  /* A deslizar o dedo, como na galeria -- mas nunca com a fotografia ampliada
     com dois dedos (aí o dedo está a mover a fotografia, não a pedir outra). */
  let x0 = null;
  stage.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (x0 === null || fotos.length < 2 || (window.visualViewport?.scale ?? 1) > 1.01) { x0 = null; return; }
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) pintar(atual + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });

  $('[data-box-close]', box)?.addEventListener('click', hide);
  /* Pressing beside the photograph closes it, and the press has to have
     STARTED there -- dragging a zoomed photograph past the edge must not shut
     the viewer under the reader's finger. */
  let fora = false;
  box.addEventListener('pointerdown', (ev) => { fora = ev.target === box; });
  box.addEventListener('click', (ev) => { if (fora && ev.target === box) hide(); });
  box.addEventListener('close', () => {
    document.documentElement.classList.remove('menu-open');
    stage.replaceChildren();
    /* A galeria fica na fotografia que se estava a ver. */
    const i = slides.indexOf(fotos[atual]);
    if (i >= 0) g.dispatchEvent(new CustomEvent('galeria-ir', { detail: i }));
  });
}

/* O VÍDEO DO CARTÃO (a dona, 18 out 2026: «quando pomos o rato, dá para ir
   logo para esses vídeos em vez de passar por todas as fotos?»). Um produto
   com vídeo (data-video) toca-o por cima da fotografia quando o rato entra no
   cartão, e pára quando sai. Só com um rato (num telemóvel não há «passar por
   cima») e nunca para quem pediu menos movimento.
   LOGO, SEM ESPERA (a dona, 20 out 2026: «demora 1 segundo até começar…
   queria que fosse instantâneo»). Esperava 250 ms e só então pedia o vídeo,
   que ainda tinha de chegar; e aparecia em 0,45 s. Agora o vídeo dos cartões
   à vista é pedido antes (preload), e toca no instante em que o rato entra.
   Quem pediu ao browser para poupar dados não o recebe antes: esse espera
   pelo rato, como antes.
   COM UM PEQUENO ATRASO (a dona, no mesmo dia, depois de o ver instantâneo:
   «podes dar um pequeno delay quando passo o rato por cima»): 300 ms com o
   rato no cartão. Um rato que só atravessa a grelha não acende os vídeos
   todos pelo caminho; e como o vídeo já está carregado, ao fim dos 300 ms
   começa logo, sem a espera da rede que havia antes. */
function videosDosCartoes() {
  const ATRASO = 300;
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const poupar = Boolean(navigator.connection?.saveData) || /(^|-)2g$/.test(String(navigator.connection?.effectiveType ?? ''));
  /* UM DE CADA VEZ. As cópias dos cartões são pequenas (scripts/
     videos-cartao.mjs, uns 300 KB), e as dos cartões à vista carregam-se
     antes de o rato lá chegar -- mas em fila: todas ao mesmo tempo dividiam
     a rede, e a do cartão onde o rato estava chegava mais tarde do que se
     nada se tivesse carregado antes (a dona, 20 out 2026: «está a demorar
     mais tempo do que antes»). O cartão onde o rato entra não espera pela
     fila: pede o seu logo. */
  const fila = [];
  let aCarregar = false;
  const seguinte = () => {
    if (aCarregar) return;
    const card = fila.shift();
    if (!card) return;
    aCarregar = true;
    const v = card.prepararVideo();
    let t = 0;
    const feito = () => {
      clearTimeout(t);
      v.removeEventListener('canplaythrough', feito); v.removeEventListener('error', feito);
      aCarregar = false; seguinte();
    };
    if (v.readyState >= 4) { feito(); return; }
    t = setTimeout(feito, 5000);
    v.addEventListener('canplaythrough', feito); v.addEventListener('error', feito);
  };
  const vistos = !poupar && 'IntersectionObserver' in window
    ? new IntersectionObserver((entradas) => {
      for (const e of entradas) if (e.isIntersecting) { vistos.unobserve(e.target); fila.push(e.target); }
      seguinte();
    }, { rootMargin: '200px 0px' })
    : null;
  for (const card of $$('[data-video]')) {
    const frame = $('.card__frame', card);
    if (!frame) continue;
    /* O VÍDEO É DA FOTOGRAFIA, não do cartão inteiro (a dona, 20 out 2026:
       «quando clico nas imagens não para de dar o vídeo»). Tocava com o rato
       em qualquer sítio do cartão -- nas miniaturas também --, e escolher
       uma miniatura mudava a fotografia por baixo do vídeo, que continuava a
       tapá-la. Agora toca com o rato na fotografia; vai-se às miniaturas e
       pára; escolhe-se uma e fica a fotografia escolhida, sem o vídeo, até
       se voltar à primeira (data-escolhida, posto pela deriva). */
    const zona = $('.card__media', card) ?? frame;
    let v = null;
    let dentro = false;
    const preparar = () => {
      if (v) return v;
      v = document.createElement('video');
      v.className = 'card__video';
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.setAttribute('aria-hidden', 'true');
      v.src = `${BASE}${card.dataset.video}`;
      frame.append(v);
      return v;
    };
    card.prepararVideo = preparar;
    let espera = 0;
    const tocar = () => {
      dentro = true;
      clearTimeout(espera);
      if (card.dataset.escolhida) return;
      espera = setTimeout(() => {
        if (!dentro || card.dataset.escolhida) return;
        preparar().play().then(() => { if (dentro) card.dataset.aTocar = 'yes'; else v.pause(); }).catch(() => {});
      }, ATRASO);
    };
    const parar = () => { dentro = false; clearTimeout(espera); delete card.dataset.aTocar; v?.pause(); };
    card.pararVideo = parar;
    zona.addEventListener('pointerenter', tocar);
    zona.addEventListener('pointerleave', parar);
    /* Uma miniatura carregada pára-o já (o rato pode ter voltado à
       fotografia a meio, ou o clique ter vindo do teclado). */
    card.addEventListener('click', (e) => { if (e.target.closest('.card__thumb')) parar(); });
    vistos?.observe(card);
  }
  /* Ao sair da página (um clique num produto) os vídeos param: o browser
     guarda a página como estava para o botão «voltar», e um vídeo deixado a
     tocar voltava a tocar sem rato nenhum em cima. */
  addEventListener('pagehide', () => { for (const c of $$('[data-video]')) c.pararVideo?.(); });
}

function gallery() {
  const g = $('[data-gallery]');
  if (!g) return;
  const track = $('[data-gallery-track]', g);
  const slides = $$('.gallery__slide', track);
  const thumbs = $$('[data-gallery-go]');
  let at = 0;
  /* Os vídeos da galeria tocam quando ficam à vista (sem som, em ciclo) e
     param quando saem; para quem pediu menos movimento ficam parados, com os
     controlos à mão. A lupa esconde-se num vídeo: não há fotografia para
     ampliar. */
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const go = (i) => {
    at = (i + slides.length) % slides.length;
    track.style.translate = `${-at * 100}% 0`;
    for (const t of thumbs) t.setAttribute('aria-selected', String(Number(t.dataset.galleryGo) === at));
    slides.forEach((sl, k) => {
      const v = $('video', sl);
      if (!v) return;
      if (k === at && !calmo) v.play().catch(() => {}); else v.pause();
    });
    if ($('video', slides[at])) g.dataset.video = 'yes'; else delete g.dataset.video;
  };
  $('[data-gallery-prev]', g)?.addEventListener('click', () => go(at - 1));
  $('[data-gallery-next]', g)?.addEventListener('click', () => go(at + 1));
  for (const t of thumbs) t.addEventListener('click', () => go(Number(t.dataset.galleryGo)));
  /* A lupa, ao fechar, deixa a galeria na fotografia que se estava a ver. */
  g.addEventListener('galeria-ir', (e) => { if (e.detail !== at) go(e.detail); });
  /* Com «Mostrar o vídeo primeiro», a galeria abre num vídeo: toca já (como
     tocaria ao chegar lá) e a lupa esconde-se. */
  if ($('video', slides[0])) go(0);

  // Swipe, because this is a phone-first shop.
  let x0 = null;
  g.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  g.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 40) go(at + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });
}

/* --- add to basket -------------------------------------------------------- */
function productForm() { ligarFormulario($('[data-product-form]')); }

/* O FORMULÁRIO DE UMA PEÇA: o da ficha e o mesmo dentro do cesto no cartão
   (cestoNoCartao), que o vai buscar à própria ficha -- os mesmos campos, as
   mesmas regras e os mesmos avisos nos dois sítios. `depois` corre quando a
   peça entra no cesto (o painel do cartão fecha-se). */
/* --- a fotografia do comprador ----------------------------------------------
   As bolas, os globos e as medalhas com fotografia (a Cathia, 15 nov 2026).
   A imagem não viaja no cesto: reduz-se aqui (até 2000 px, em JPEG -- o que
   também lhe tira os metadados, e com eles o sítio onde foi tirada), vai para
   o Worker (POST /fotografia), e o id que ele devolve é o valor do campo, como
   o texto de uma gravação. O Worker guarda-a sete dias; presa a uma
   encomenda, o tempo da encomenda (src/fotografias.js do Worker). */
const FOTO_LADO = 2000;

async function reduzirFotografia(ficheiro) {
  const url = URL.createObjectURL(ficheiro);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, FOTO_LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * escala));
    c.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const g = c.getContext('2d');
    /* Um PNG transparente em JPEG ficava com o fundo preto. */
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
    if (!blob) throw Object.assign(new Error('toBlob'), { codigo: 'nao_abre' });
    return blob;
  } catch (e) {
    throw e?.codigo ? e : Object.assign(new Error(String(e?.message ?? e)), { codigo: 'nao_abre' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function enviarFotografia(blob) {
  if (!API) throw Object.assign(new Error('sem API'), { codigo: 'photos_unavailable' });
  let r;
  try {
    r = await fetch(`${API}/fotografia`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
  } catch {
    throw Object.assign(new Error('rede'), { codigo: 'sem_ligacao' });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw Object.assign(new Error(j.error || String(r.status)), { codigo: j.error || 'erro' });
  return j.id;
}

function fraseDaFotografia(codigo) {
  const FRASES = {
    nao_abre: 'foto.naoAbre', photo_invalid: 'foto.naoAbre', photo_too_big: 'foto.grande',
    photo_limit: 'foto.limite', too_many_requests: 'foto.limite', sem_ligacao: 'foto.semLigacao',
    photos_unavailable: 'foto.indisponivel',
  };
  return tj(Object.hasOwn(FRASES, codigo) ? FRASES[codigo] : 'foto.indisponivel');
}

function ligarFotografias(form) {
  for (const caixa of $$('[data-foto]', form)) {
    const ficheiro = $('[data-foto-ficheiro]', caixa);
    const idCampo = $('[data-foto-id]', caixa);
    const mostra = $('[data-foto-mostra]', caixa);
    const rotulo = $('[data-foto-rotulo]', caixa);
    const tirar = $('[data-foto-tirar]', caixa);
    const estado = $('[data-foto-estado]', caixa);
    if (!ficheiro || !idCampo) continue;
    let url = null;
    /* Cada escolha conta: uma resposta que chega depois de outra escolha (ou
       de «Tirar») já não manda. */
    let vez = 0;
    const largar = () => {
      idCampo.value = '';
      if (url) URL.revokeObjectURL(url);
      url = null;
      if (mostra) { mostra.hidden = true; mostra.removeAttribute('src'); }
      if (tirar) tirar.hidden = true;
      if (rotulo) rotulo.textContent = tj('foto.escolher');
    };
    const mudou = () => form.dispatchEvent(new Event('change', { bubbles: true }));
    ficheiro.addEventListener('change', async () => {
      const f = ficheiro.files?.[0];
      if (!f) return;
      const minha = ++vez;
      largar();
      ficheiro.setCustomValidity('');
      caixa.dataset.aEnviar = '';
      if (estado) estado.textContent = tj('foto.aEnviar');
      try {
        const blob = await reduzirFotografia(f);
        const id = await enviarFotografia(blob);
        if (minha !== vez) return;
        idCampo.value = id;
        url = URL.createObjectURL(blob);
        if (mostra) { mostra.src = url; mostra.hidden = false; }
        if (tirar) tirar.hidden = false;
        if (rotulo) rotulo.textContent = tj('foto.trocar');
        if (estado) estado.textContent = tj('foto.pronta');
      } catch (e) {
        if (minha !== vez) return;
        ficheiro.value = '';
        if (estado) estado.textContent = fraseDaFotografia(e?.codigo);
      } finally {
        if (minha === vez) { delete caixa.dataset.aEnviar; mudou(); }
      }
    });
    tirar?.addEventListener('click', () => {
      vez++;
      largar();
      ficheiro.value = '';
      delete caixa.dataset.aEnviar;
      if (estado) estado.textContent = '';
      mudou();
      ficheiro.focus();
    });
  }
}

function ligarFormulario(form, { depois } = {}) {
  const add = form ? $('[data-add]', form) : null;
  if (!form || !add) return;
  // The id comes from the FORM, which is the only element that knows which
  // product this page is about. It used to come from `$('[data-product]')`,
  // and on a product page the first element with that attribute is a related
  // product at the bottom: adding a fox to the basket put a mouse in it. It
  // only shows by driving the page, never by reading it.
  const slug = form.dataset.productId;
  ligarFotografias(form);

  const qty = $('.qty__input', form);
  /* O TECTO VEM DO PRÓPRIO CAMPO, e não de um 20 escrito aqui três vezes.
     As duas marcas não vendem o mesmo: o markup do ithos diz 20 e o do
     cathelier diz 200, porque lá vendem-se lembranças às centenas -- e o
     servidor aceita 200 (`MAX_QTY`). Com o 20 à mão, quem pedia 150 e voltava
     a carregar em Adicionar via o cesto passar a VINTE, sem uma palavra:
     medido, 150 + 150 = 20. Ler o `max` do campo faz do markup a única fonte,
     e o markup é o que o comprador tem à frente. */
  const tecto = Number(qty?.max) || 20;
  $('[data-qty-down]', form)?.addEventListener('click', () => { qty.value = Math.max(1, +qty.value - 1); });
  $('[data-qty-up]', form)?.addEventListener('click', () => { qty.value = Math.min(tecto, +qty.value + 1); });

  /* OS CAMPOS CONDICIONAIS aparecem quando a escolha de que dependem os pede,
     e desaparecem (desligados: o browser não os valida nem os envia) quando
     não. Registado antes do total, que lê os campos já no estado certo. */
  const condicionais = $$('[data-so-com]', form);
  const aplicarCondicoes = () => {
    for (const w of condicionais) {
      const marcado = form.querySelector(`input[data-option="${CSS.escape(w.dataset.soCom)}"]:checked`);
      const sim = Boolean(marcado) && w.dataset.soComValores.split(' ').includes(marcado.value);
      w.hidden = !sim;
      for (const i of $$('input, textarea, select', w)) i.disabled = !sim;
    }
  };
  if (condicionais.length) { form.addEventListener('change', aplicarCondicoes); aplicarCondicoes(); }

  /* O TOTAL AO PÉ DO BOTÃO (20 out 2026): com os conjuntos («O conjunto dos
     12, +16,20 €» sobre «desde 1,80 €») e os preços por quantidade, quem
     compra tinha de fazer a conta de cabeça. A mesma conta do cesto e do
     Worker: o escalão da quantidade, o preço de revendedor se for mais baixo,
     e as escolhas pagas por cima. Só a quantidade deste formulário -- o que já
     estiver no cesto da mesma peça o cesto junta. Sem catálogo, não aparece. */
  /* O AVISO DOS DIAS DE LIVRE RESOLUÇÃO APARECE QUANDO SE ESCREVE (o Renato,
     8 nov 2026: menos texto na ficha). A lei pede-o antes de a pessoa ficar
     vinculada (DL 24/2014, art. 4.º n.º 1 al. p)): está junto do campo assim
     que há um nome ou uma frase, e o cesto volta a dizê-lo antes do botão.
     Os campos que personalizam apontam para ele por aria-describedby (também
     com os ids da janela rápida, que o semIdsRepetidos acerta nos dois lados). */
  const avisosAoEscrever = $$('[data-aviso-ao-escrever]', form);
  if (avisosAoEscrever.length) {
    const pintarAvisos = () => {
      for (const a of avisosAoEscrever) {
        a.hidden = !$$(`[aria-describedby~="${a.id}"]`, form).some((i) => !i.disabled && String(i.value || '').trim() !== '');
      }
    };
    form.addEventListener('input', pintarAvisos);
    form.addEventListener('change', pintarAvisos);
    pintarAvisos();
  }

  const total = $('[data-product-total]', form);
  if (total) {
    catalogue().then((c) => {
      const p = c.products[slug];
      if (!p) return;
      const pintar = () => {
        const q = Math.min(tecto, Math.max(1, Math.floor(Number(qty?.value)) || 1));
        const cada = precoCada(p, slug, q, escolhaDe(form));
        total.textContent = q > 1
          ? tj('ficha.totalVarios', { n: q, cada: dinheiro(cada), total: dinheiro(cada * q) })
          : tj('ficha.total', { total: dinheiro(cada) });
        /* Com uma unidade e o preço de cima (sem extras), o total só o repetia
           (o Renato, 8 nov 2026): esconde-se. data-preco-mostrado só vem nas
           fichas com um preço único (ithos.mjs). */
        const mostrado = Number(total.dataset.precoMostrado);
        total.hidden = q === 1 && total.dataset.precoMostrado !== undefined && Math.abs(cada - mostrado) < 0.005;
      };
      form.addEventListener('input', pintar);
      form.addEventListener('change', pintar);
      /* Os botões − e + mudam o valor sem evento de input. */
      form.addEventListener('click', (ev) => { if (ev.target.closest('[data-qty-up], [data-qty-down]')) pintar(); });
      pintar();
    }).catch(() => {});
  }

  /* Uma linha por baixo do botão, com o mesmo desenho da do checkout: o cesto
     nunca deve mudar de ideias em silêncio. */
  function dizer(texto) {
    let caixa = $('[data-add-msg]', form);
    if (!caixa) {
      caixa = document.createElement('p');
      caixa.dataset.addMsg = '';
      caixa.className = 'small';
      caixa.style.cssText = 'margin-block-start:.75rem;color:#8C2F1F';
      caixa.setAttribute('role', 'status');
      add.after(caixa);
    }
    caixa.textContent = texto;
  }

  const juntar = (ev) => {
    /* `submit` e não `click`: assim o Enter dentro de um campo também põe a
       peça no cesto, e o browser valida ANTES de nós. O `preventDefault`
       impede a página de recarregar. */
    ev?.preventDefault();
    if (add.getAttribute('aria-disabled') === 'true') return;

    /* APARAR ANTES DE VALIDAR, e voltar a perguntar.
       O `required` do HTML só olha para o vazio, e um espaço satisfá-lo. A
       seguir o `value.trim()` aqui em baixo deitava a opção fora, e a peça ia
       para o cesto SEM a gravação -- o mesmo defeito com um passo a mais. */
    for (const el of $$('input[data-option]', form)) {
      if (el.type !== 'radio') el.value = el.value.trim();
    }
    /* A FOTOGRAFIA: a meio do envio a peça ainda não pode ir (o id não
       chegou), e uma obrigatória sem fotografia diz-se como os outros campos,
       pelo browser. */
    for (const caixa of $$('[data-foto]', form)) {
      const f = $('[data-foto-ficheiro]', caixa);
      if (!f || f.disabled) continue;
      f.setCustomValidity('aEnviar' in caixa.dataset ? tj('foto.aindaAEnviar')
        : f.dataset.obrigatoria !== undefined && !$('[data-foto-id]', caixa)?.value ? tj('foto.falta') : '');
    }
    /* O browser mostra os erros dele e põe o foco no primeiro campo em falta,
       na língua de quem lá está -- é o que o checkout faz, e é melhor do que
       qualquer mensagem que eu escrevesse. Sem isto, um disco de nascimento
       com os SEIS campos obrigatórios vazios entrava no cesto e só era
       recusado no pagamento, sem dizer o que faltava nem onde. */
    if (!form.reportValidity()) return;

    /* Um campo escondido (condicional que não se aplica) ou vazio não vai. */
    const options = escolhaDe(form);
    const quantas = Math.min(tecto, Math.max(1, Number(qty.value) || 1));
    const { ficaram, cortou } = juntarAoCesto(slug, options, quantas, tecto);

    /* Se o tecto cortou o pedido, diz-se. Cortar e calar é o defeito que
       estava aqui. */
    if (cortou) dizer(tj('cesto.tecto', { max: tecto, n: ficaram }));
    else dizer('');

    add.textContent = tj('botao.adicionado');
    setTimeout(() => { add.textContent = tj('botao.adicionar'); }, 1600);
    depois?.({ cortou });
  };

  form.addEventListener('submit', juntar);
}

/* --- o cesto no cartão ------------------------------------------------------
   A dona, 21 out 2026, com capturas de outra loja de candeeiros no telefone:
   «dá para pôr o carrinho de compras só para telefones e com estas opções?» e
   «depois têm logo a escolha assim sem ter de entrar no candeeiro»; o Renato:
   «também devia aparecer quando o ecrã está grande» e «para o Cathelier
   também … nos produtos todos».
   O botão do cesto no canto da fotografia de cada produto abre um painel (por
   baixo, no telemóvel; ao centro, num ecrã grande) com O FORMULÁRIO DA PRÓPRIA
   FICHA, ido buscar à página dela quando se toca: as mesmas escolhas, os
   mesmos campos do nome e das datas, os mesmos avisos (uma peça com um nome
   não tem os 14 dias), a quantidade, os preços por quantidade, o total e a
   frase do prazo -- e ligado pelas mesmas funções (ligarFormulario,
   ligarPrazo, trancarSeEmPausa). Uma cópia do formulário escrita aqui ia,
   um dia, dizer outra coisa do que a ficha. Sem rede, o botão leva à ficha.
   É um <dialog> nativo com showModal(): o foco vai para dentro e lá fica, o
   Esc fecha, e ao fechar o foco volta ao botão. */
const fichasLidas = new Map();     // morada → o HTML da ficha (a segunda vez é imediata)
function lerFicha(href) {
  if (!fichasLidas.has(href)) {
    fichasLidas.set(href, fetch(href).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .catch((e) => { fichasLidas.delete(href); throw e; }));
  }
  return fichasLidas.get(href);
}
/* Os ids da ficha levam um sufixo: no ecrã de uma ficha (as peças parecidas,
   por baixo dela) dois campos com o mesmo id trocavam as etiquetas. */
function semIdsRepetidos(raiz, sufixo) {
  const ids = new Set();
  for (const el of raiz.querySelectorAll('[id]')) { ids.add(el.id); el.id += sufixo; }
  for (const el of raiz.querySelectorAll('label[for]')) if (ids.has(el.htmlFor)) el.htmlFor += sufixo;
  for (const a of ['aria-describedby', 'aria-labelledby', 'aria-controls']) {
    for (const el of raiz.querySelectorAll(`[${a}]`)) {
      el.setAttribute(a, el.getAttribute(a).split(/\s+/).map((x) => (ids.has(x) ? x + sufixo : x)).join(' '));
    }
  }
}
function cestoNoCartao() {
  const botoes = $$('[data-rapido]');
  if (!botoes.length) return;
  let painel = null;
  let deQuem = null;
  const criar = () => {
    painel = document.createElement('dialog');
    painel.className = 'rapido';
    painel.setAttribute('aria-labelledby', 'rapido-nome');
    /* Um toque fora do painel (no fundo escurecido) fecha. */
    painel.addEventListener('click', (ev) => { if (ev.target === painel) painel.close(); });
    painel.addEventListener('close', () => {
      deQuem?.setAttribute('aria-expanded', 'false');
      deQuem?.focus();
      deQuem = null;
    });
    document.body.append(painel);
  };

  const abrir = async (botao) => {
    const card = botao.closest('[data-product]');
    const link = card?.querySelector('.card__link');
    const ficha = link?.getAttribute('href');
    if (!ficha) return;
    botao.setAttribute('aria-busy', 'true');
    let doc = null;
    try { doc = new DOMParser().parseFromString(await lerFicha(ficha), 'text/html'); } catch { /* sem rede */ }
    botao.removeAttribute('aria-busy');
    const form = doc?.querySelector('[data-product-form]');
    if (!form) { location.href = ficha; return; }
    if (!painel) criar();
    const detalhe = form.closest('.product__detail') ?? doc;
    const foto = card.querySelector('.card__frame img');
    painel.innerHTML = `<div class="rapido__corpo">
      <div class="rapido__topo">
        ${foto ? `<img class="rapido__foto" src="${escRv(foto.currentSrc || foto.src)}" alt="" width="64" height="64">` : '<span></span>'}
        <h2 class="rapido__nome" id="rapido-nome">${escRv(link.textContent.trim())}</h2>
        <button class="icon-btn rapido__fechar" type="button" data-rapido-fechar aria-label="${escRv(tj('rapido.fechar'))}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>
      <div class="rapido__ficha-corpo" data-rapido-ficha></div>
      <a class="rapido__ficha small" href="${escRv(ficha)}">${escRv(tj('rapido.ficha'))}</a>
    </div>`;
    const sitio = $('[data-rapido-ficha]', painel);
    for (const n of [detalhe.querySelector('.product__lead'), detalhe.querySelector('.product__tiers'), form]) {
      if (n) sitio.append(document.importNode(n, true));
    }
    semIdsRepetidos(sitio, '-rapido');
    /* O «Avise-me» de uma escolha esgotada vem com o formulário, mas a janela
       do aviso é da ficha: o toque leva lá, com ela aberta (avisoNaFicha). */
    for (const b of $$('[data-avisar-opcao]', sitio)) {
      b.addEventListener('click', () => {
        location.href = `${ficha}#avisar=${encodeURIComponent(b.dataset.avisarOpcao)}:${encodeURIComponent(b.dataset.avisarValor)}`;
      });
    }
    const f = $('[data-product-form]', sitio);
    ligarFormulario(f, { depois: ({ cortou }) => setTimeout(() => { if (painel.open) painel.close(); }, cortou ? 2600 : 900) });
    const linha = $('[data-lead]', sitio);
    if (linha) ligarPrazo(linha, f);
    const cat = await catalogue().catch(() => null);
    if (cat?.preview) trancarSeEmPausa(sitio, cat);
    $('[data-rapido-fechar]', painel).addEventListener('click', () => painel.close());
    deQuem = botao;
    botao.setAttribute('aria-expanded', 'true');
    painel.showModal();
  };
  for (const b of botoes) b.addEventListener('click', () => abrir(b));
}

/* --- the film on the cover -------------------------------------------------
   WHAT DECIDES, AND WHAT MERELY FOLLOWS

   Nothing here "starts the film". Three questions decide whether it runs and
   which cut of it runs, and not one of them is asked once: the screen can be
   resized, the reader can change their motion setting while the page is open,
   the connection can change, and the cover scrolls away. So `settle()` asks
   them all, looks at whether the cover is on screen, and makes the element
   agree -- the same shape as the drawer's lock, and for the same reason: it
   can be called from any of the five listeners, in any order, and the answer
   is always the state the page should be in.

   The first call is what fetches a file. Until then there is no `src`, so a
   reader who asked for stillness and anyone on a metered connection pay
   nothing at all -- not a request, not a redirect.

   TWO CUTS, BECAUSE A FILM IS A SHAPE AND NOT JUST A FILE

   The cover is a tall frame on a phone and a wide one on a laptop. Pouring the
   wide film into the phone's frame keeps only 37% of its width, and the lamps
   live near the edges: the visitor would get the middle of a close-up, at the
   full weight of the wide file. So there are two encodes, cut from the same
   master to the two shapes, and `data-film-at` names the width where the page
   stops asking for the tall one. That number mirrors the stylesheet, is
   written in ONE place, and is read from the attribute rather than copied into
   this file -- a media query here that drifts from the one in the CSS is a bug
   this project has already paid for once. scripts/guards.mjs checks the two
   still agree, and checks the shapes against the real files on disk.

   Crossing that width mid-visit swaps the source, which means the film stops
   and the photograph shows through until the new cut has a frame to paint.
   That is the honest behaviour and not a flaw to paper over: the resting state
   is the photograph, and anything that is not yet playing should be showing it.

   AND THE FADE WAITS FOR A REAL FRAME

   `data-on` goes on at `playing`, never at `loadeddata`: a video that has
   loaded has not necessarily painted, and fading in on the earlier event shows
   a black rectangle for a beat where the photograph used to be. */
function coverFilm() {
  const film = $('.cover__film');
  if (!film || !film.dataset.film || !film.dataset.filmTall || !film.dataset.filmAt) return;

  const wide = matchMedia(`(min-width: ${film.dataset.filmAt})`);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /* Chrome and the Android browsers answer this; Safari and Firefox do not,
     and an absent answer is not a no -- it is silence, and silence means carry
     on. Only an explicit "this connection is metered or very slow" stops it. */
  const link = navigator.connection;
  const metered = () => !!link
    && (link.saveData === true || /(^|-)2g$/.test(link.effectiveType || ''));

  const allowed = () => !calm.matches && !metered();
  const cut = () => (wide.matches ? film.dataset.film : film.dataset.filmTall);
  let onScreen = true;

  const settle = () => {
    if (!allowed()) {
      delete film.dataset.on;
      if (film.getAttribute('src')) film.pause();
      return;
    }
    /* Compared through getAttribute, because reading `.src` gives an absolute
       URL back and would never equal the path we asked for -- which would set
       the source again on every scroll frame and restart the download. */
    if (film.getAttribute('src') !== cut()) {
      delete film.dataset.on;
      film.muted = true;          // the attribute says so too; Safari wants both
      film.setAttribute('src', cut());
    }
    if (!onScreen || document.visibilityState === 'hidden') { film.pause(); return; }
    /* A refused autoplay is not a failure to handle, it is an answer: the
       photograph stays, which is where the cover started. */
    film.play().catch(() => { delete film.dataset.on; });
  };

  film.addEventListener('playing', () => { if (allowed()) film.dataset.on = ''; });
  wide.addEventListener('change', settle);
  calm.addEventListener('change', settle);
  document.addEventListener('visibilitychange', settle);

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      settle();
    }).observe(film);
  }
  settle();
}

/* --- the shop is not open yet --------------------------------------------
   Every button that leads to money is switched off, with the reason written
   under it. `aria-disabled` and not `disabled`, so the button keeps its place
   in the tab order and a screen reader can still read why. The real stop is at
   the Worker, which refuses to open a payment session while the catalogue says
   preview — this is only so nobody wastes their time. */
async function previewLock() {
  const cat = await catalogue().catch(() => null);
  if (cat?.preview) trancarSeEmPausa(document, cat);
}
/* Os botões de comprar de um sítio (a página, ou o painel do cesto no cartão)
   desligados, com a razão por baixo. */
function trancarSeEmPausa(raiz, cat) {
  /* EM PAUSA (férias: o painel, «Vendas online») diz-se assim, com a data de
     regresso se a dona a escreveu; «ainda não abriu» era o antes do lançamento. */
  const titulo = cat.pausa ? tj('loja.pausa') : tj('loja.fechada');
  const nota = notaDaPausa(cat);
  for (const b of $$('[data-add], [data-pay], [data-to-checkout]', raiz)) {
    b.setAttribute('aria-disabled', 'true');
    b.title = titulo;
    /* Com a loja fechada não se valida nada: o botão de adicionar é agora um
       botão de submissão, e sem isto clicá-lo numa loja fechada mostrava os
       balões de «preencha este campo» a quem não pode comprar de qualquer
       maneira. O travão a sério é o `aria-disabled`, lido no `juntar`. */
    if (b.type === 'submit') b.setAttribute('formnovalidate', '');
    const note = document.createElement('p');
    note.className = 'small muted';
    note.style.marginBlockStart = '.5rem';
    note.textContent = nota;
    b.after(note);
  }
}

/* --- a campanha: as datas e a janela ----------------------------------------
 * AS DATAS DA CAMPANHA contam no dia de Lisboa, aqui (o carrinho, a linha de
 * cima, a janela) e no Worker (o que se cobra) -- com a mesma conta, para o
 * carrinho nunca mostrar portes grátis que a caixa depois cobra.
 *
 * A JANELA (a dona, 18 out 2026): aparece quando a pessoa já passou os
 * segundos escolhidos no painel (data-segundos; 10 se nada) no site -- somados de página em página, e só com o separador à
 * vista --, uma vez por visita (sessionStorage), e nunca no pagamento nem por
 * cima do menu aberto. Fecha no X, no botão, com Esc ou clicando fora. Uma
 * campanha diferente (outro valor, outras datas, outro título) volta a
 * aparecer, porque a chave é ela. Sem sessionStorage (navegação privada em
 * alguns browsers), aparece uma vez por página -- nunca rebenta. */
function hojeEmLisboa() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function dentroDasDatas(de, ate) {
  const h = hojeEmLisboa();
  return (!de || h >= de) && (!ate || h <= ate);
}
document.addEventListener('DOMContentLoaded', () => {
  /* Com várias campanhas em vigor no mesmo dia, vale a primeira da lista --
     a regra do Worker, que é o que se cobra (src/lib/campanhas.mjs,
     campanhasDaLoja). Se essa for sem faixa (data-sem-faixa), não há faixa:
     nunca a de uma campanha que não é a que vale. */
  const faixas = [...document.querySelectorAll('.announce[data-de], [data-sem-faixa]')];
  const faixa = faixas.find((l) => dentroDasDatas(l.dataset.de, l.dataset.ate));
  for (const l of faixas) if (l !== faixa || l.hasAttribute('data-sem-faixa')) l.remove();
  /* Os portes na ficha de um candeeiro (ithos.mjs, linhasDoEnvio): com uma
     campanha de portes grátis no dia, a linha do preço dos portes esconde-se
     (a campanha lê-se na faixa do topo); sem nenhuma, fica o preço. As marcas
     das campanhas nunca aparecem. O build já escolheu; aqui conta o dia de hoje. */
  const linhasDosPortes = [...document.querySelectorAll('[data-envio-campanha]')];
  if (linhasDosPortes.length) {
    const vale = linhasDosPortes.find((l) => dentroDasDatas(l.dataset.de, l.dataset.ate));
    const gratis = Boolean(vale) && !vale.hasAttribute('data-sem-portes');
    const base = document.querySelector('[data-envio-base]');
    if (base) base.hidden = gratis;
  }
  const d = [...document.querySelectorAll('dialog.aviso-campanha, [data-sem-janela]')].find((x) => dentroDasDatas(x.dataset.de, x.dataset.ate));
  if (!d || d.tagName !== 'DIALOG' || typeof d.showModal !== 'function') return;
  /* O Chrome devolve o `open` de um <dialog> num recarregar (ver o menu, mais
     acima): aberta assim, a janela não era modal e o showModal() rebentava. */
  if (d.open) d.close();
  if (/\/(pay|thank-you|order-cancelled)\//.test(location.pathname)) return;
  if (!dentroDasDatas(d.dataset.de, d.dataset.ate)) return;
  const chave = `aviso-campanha:${d.dataset.chave}`;
  const ler = () => { try { return sessionStorage.getItem(chave); } catch { return null; } };
  const escrever = (v) => { try { sessionStorage.setItem(chave, v); } catch { /* sem memória da visita */ } };
  if (ler() === 'visto') return;
  /* Os segundos escolhidos no painel, em cada campanha (sem nada, 10). */
  const s = Number(d.dataset.segundos);
  const ALVO = (Number.isFinite(s) && s >= 0 ? s : 10) * 1000;
  let gasto = Number(ler()) || 0;
  let desde = null; let relogio = null;
  const contar = () => { if (desde !== null) { gasto += performance.now() - desde; desde = null; } escrever(String(Math.round(gasto))); };
  const mostrar = () => {
    /* Com o menu (ou outra janela) aberto, espera mais um pouco. */
    if (document.querySelector('dialog[open]')) { gasto = ALVO - 2000; desde = null; escrever(String(gasto)); agendar(); return; }
    contar();
    escrever('visto');
    d.showModal();
  };
  function agendar() {
    clearTimeout(relogio);
    if (document.visibilityState !== 'visible') return;
    desde = performance.now();
    relogio = setTimeout(mostrar, Math.max(0, ALVO - gasto));
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { clearTimeout(relogio); if (ler() !== 'visto') contar(); } else if (ler() !== 'visto') agendar();
  });
  window.addEventListener('pagehide', () => { if (ler() !== 'visto') contar(); });
  /* Clicar fora (no fundo escuro) fecha: o alvo é o próprio <dialog>. */
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  /* O CÓDIGO DA CAMPANHA (shell.mjs): «Copiar» põe-no na área de
     transferência e no cesto, como uma ligação com ?cupao= (cupaoDaMorada), e
     o cesto confere-o quando abrir. Sem área de transferência (um browser que a
     recusa), fica no cesto na mesma, e a janela di-lo. */
  for (const b of d.querySelectorAll('[data-copiar-codigo]')) {
    b.addEventListener('click', async () => {
      const codigo = b.dataset.copiarCodigo;
      const cur = basket();
      cur.cupaoPendente = codigo;
      setBasket(cur);
      try { await navigator.clipboard.writeText(codigo); } catch { /* fica no cesto */ }
      b.textContent = b.dataset.copiado;
      const s = d.querySelector('[data-codigo-no-cesto]');
      if (s) s.textContent = b.dataset.noCesto;
    });
  }
  agendar();
});

/* ——— assinatura-r-digital 1.5.0: vem de ~/Websites/_ferramentas/assinatura-r-digital; atualiza-se com o instalar.mjs de lá ——— */
/* No iPhone, por trás da barra do Safari vê-se a página até ao fundo do ecrã; por baixo do fim dela, só a cor de fundo da página: a faixa parecia cortada.
   Ao chegar devagar, o fundo da página passa a ser o da faixa, e a cor de sempre fica por cima dele, numa imagem lisa: à vista não muda nada, e por baixo
   da faixa a cor segue. Mas o Safari mostra o fundo em tudo o que ainda não pintou, e mudá-lo obriga-o a pintar tudo: num impulso, o ecrã ficava escuro 0,1 s.
   Por isso, num impulso até ao fim, e com a página parada nele, a cor vem de uma tira fixa de 12 px, que o Safari estica até ao fundo do ecrã.
   Nos outros programas do iPhone, e com ele deitado, em que os lados também mostram o fundo, há só a tira, que entra quando a faixa a tapa. Por baixo da
   faixa vai mais um bocado da mesma cor, que só se vê no ressalto. Num rodapé em cartão não faz nada.
   Em todos os aparelhos, o <html> tem a classe assinatura-rd-rodape enquanto o rodapé está no ecrã, e assinatura-rd-vista enquanto está a faixa: com a
   primeira sai a barra de compra, com a segunda desviam-se os botões. O ponto e vírgula do princípio separa-o do que o site tiver antes. */
;(function () {
  var html = document.documentElement, body = document.body, faixa = document.querySelector('.assinatura-rd'), rodape, safari, tira, cauda, cimo, pagina = '', escrito, fechada = false, posta = false, dentro = false,
    suja = false, olhou = -1e3, prazo = 0, vez, desce = false, calmo = true, pressa = 0, sobe = 0, toques, andou, dedo, passos = [[0, 0]], seguidas = 0, impulso = 0, partida = 0, tocou = 0, entrada = 0, vem, calma,
    capa, menu, corDoMenu, atento, quadro, espera;
  if (!faixa || !window.IntersectionObserver) return;
  rodape = faixa.closest('footer') || faixa;
  function diz(quem, classe) { new IntersectionObserver(function (es) { html.classList.toggle(classe, es[es.length - 1].isIntersecting); }).observe(quem); }
  diz(faixa, 'assinatura-rd-vista');
  if (!window.CSS || !CSS.supports('-webkit-touch-callout', 'none')) return diz(rodape, 'assinatura-rd-rodape'); // no iPhone é o ver() que a põe
  safari = /iPhone.+Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent); // o Safari com a barra por cima da página: desde o iOS 26
  // a cor de um elemento tal como se vê: o véu dele por cima do que tiver atrás
  function cor(e) {
    var soma = [0, 0, 0], falta = 1, c, n, k, i;
    for (; falta > .001; e = e && e.parentElement) {
      c = e === body && pagina || (e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)');
      n = (c.match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number); k = /^rgb/.test(c) ? 1 : /^color\(srgb /.test(c) ? 255 : 0;
      if (!k || n.length < 3) return '';
      if (n.length < 4) n[3] = 1;
      for (i = 0; i < 3; i++) soma[i] += n[i] * k * n[3] * falta;
      falta *= 1 - n[3];
    }
    return 'rgb(' + soma.map(Math.round).join(', ') + ')';
  }
  // o que está preso a uma altura do ecrã, de lado a lado: é a meio dela que o Safari lê
  function largo(e) { return e.offsetWidth >= innerWidth * .9; }
  function preso(e) { return largo(e) && /fixed|sticky/.test(getComputedStyle(e).position); }
  function presoEm(y) { for (var e = document.elementFromPoint(innerWidth / 2, y); e; e = e.parentElement) if (e !== tira && preso(e)) return e; }
  // A faixa da hora é ele que a pinta, com a cor do que estiver preso no cimo. Mas se essa cor for meio transparente, ou se houver desfoque, entra nela a do
  // fundo da página: enquanto essa for a da faixa, uma peça que não se vê, por cima do cabeçalho, dá-lhe a cor que lá estava. Por baixo de um menu aberto, não.
  // Num cabeçalho sem cor nenhuma ele não a pinta (vê-se a página a passar), e a peça não entra
  function doCimo() {
    var e = document.elementFromPoint(innerWidth / 2, 4), z = 'auto', turva, c, s;
    if (!presoEm(4)) e = [].find.call(document.querySelectorAll('header'), function (h) { var r = h.getBoundingClientRect(); return preso(h) && r.top < 4 && r.bottom > 4; }); // não se deixa tocar
    for (;; e = e.parentElement) {
      if (!e || e === body) return;
      s = getComputedStyle(e);
      if ((s.backdropFilter || s.webkitBackdropFilter || 'none') !== 'none') turva = true;
      else if (!c && largo(e) && !/, 0\)$/.test(s.backgroundColor)) c = e;
      if ((turva || c) && preso(e)) break;
    }
    if (!turva && /^rgb\(/.test(getComputedStyle(c).backgroundColor)) return;
    cimo.style.backgroundColor = cor(turva ? body : c);
    for (; e; e = e.parentElement) if ((s = getComputedStyle(e).zIndex) !== 'auto') z = s;
    cimo.style.zIndex = z; cimo.style.display = 'block';
  }
  // Por baixo do fim da página o Safari mostra a cor do <body> por cima da do <html>, e às imagens não liga: por isso a cor de sempre passa a imagem, no
  // <html>, que fica atrás de tudo
  function fundo(c) {
    var i = getComputedStyle(html).backgroundImage, d = c && cor(body), h = html.style, b = body.style;
    if (!c === !pagina || c && !d) return;
    cimo.style.display = 'none';
    if (c) { doCimo(); escrito = [h.backgroundColor, h.backgroundImage, b.backgroundColor]; }
    pagina = d;
    h.backgroundColor = c || escrito[0]; b.backgroundColor = c ? 'transparent' : escrito[2];
    h.backgroundImage = c ? (i === 'none' ? '' : i + ', ') + 'linear-gradient(' + d + ', ' + d + ')' : escrito[1];
  }
  // A tira entra na página e sai dela (display), e não só da vista: o Safari só torna a ler o que está fixo na borda de baixo quando uma peça fixa entra ou sai
  function por(c) {
    tira.style.display = 'none';
    if (!c) return;
    tira.getBoundingClientRect(); tira.style.backgroundColor = c; tira.style.display = 'block';
  }
  function presa() { return !!presoEm(innerHeight - 4); }
  // Uma barra de compra ou um aviso que saem a deslizar continuam a existir, e o Safari guardava a cor deles por trás da barra dele. Com o sítio livre, e fora
  // do ressalto (onde não lê), a tira entra um instante com a cor do que lá está a passar e sai: ele larga a cor, e torna a ver-se a página. Se ela for a
  // caminho do fim num impulso, espera: a tira vai entrar para ficar, e faz o mesmo
  function larga() {
    cancelAnimationFrame(vez); if (!posta) por(''); prazo = performance.now() + 2000;
    vez = requestAnimationFrame(function tenta() {
      if (!dentro || posta) return;
      if (presa() || pressa > 4 && entrada < 1 / 0 || scrollY > html.scrollHeight - innerHeight + .5) { if (performance.now() < prazo) vez = requestAnimationFrame(tenta); return; }
      por(cor([faixa, rodape].filter(function (e) { return e.getBoundingClientRect().top < innerHeight + 30; })[0] || body));
      vez = requestAnimationFrame(function () { if (posta) return; por(''); suja = presa(); if (suja) vez = requestAnimationFrame(tenta); });
    });
  }
  // De pé, no Safari, de onde vem a cor: 1 do fundo da página, 2 da tira, 0 de lado nenhum. Até 4 px por ms é o fundo, que só muda com o rodapé a entrar (ou
  // um pouco antes, se ele for baixo): o que aparece por pintar enquanto o Safari pinta tudo outra vez já é o rodapé, e não a página clara
  function sitio(falta, vista, ressalta) {
    var ja = posta ? 2 : pagina ? 1 : 0, livre = scrollY > 0 || !scrollY && (calmo || desce); // em cima, ao puxar a página para baixo, também se vê o fundo
    if (ressalta) return ja || 1; // aqui o Safari não lê a tira: não se troca nada
    if (calmo) return falta > 160 ? 0 : falta > 1 && livre ? 1 : 2;
    if (desce) return ja || (pressa > 4 ? performance.now() > entrada ? 2 : 0 : vista || falta < pressa * 150 + 130 ? 1 : 0);
    // a subir devagar, já é o fundo; num impulso, é a tira até o fim da página sair de trás da barra
    return !ja || falta > 160 ? 0 : livre && sobe < (posta ? .5 : 2) ? 1 : falta < 120 ? 2 : 0;
  }
  function ver() {
    var f = faixa.getBoundingClientRect(), topo = rodape.getBoundingClientRect().top, alto = html.scrollHeight, dePe = safari && innerHeight > innerWidth, t = performance.now(), tapada = f.top <= innerHeight - 11.5, c,
      fecha = f.bottom + scrollY >= alto - 1 && f.width >= html.clientWidth - 1, // a faixa tem de fechar a página, de lado a lado
      lugar = !fecha ? 0 : dePe ? sitio(f.bottom - innerHeight, topo - pressa * 40 < innerHeight, scrollY > alto - innerHeight + .5) : tapada ? 2 : 0, quer = lugar > 1,
      entra = dePe && quer || topo - pressa * 120 < innerHeight && (dentro || !dePe || pressa <= 4 || entrada === 1 / 0); // com a tira a caminho, é quando ela entrar
    if (safari && !suja && (entra !== dentro || t - olhou > 250)) { olhou = t; suja = presa(); }
    if (entra !== dentro) { // já, e não quando o observador avisar: a barra de compra tem de largar o sítio antes de o Safari ler
      html.classList.toggle('assinatura-rd-rodape', dentro = entra);
      if (suja && entra) larga();
    }
    c = fecha ? cor(faixa) : '';
    fundo(lugar === 1 ? c : '');
    if (fecha !== fechada || quer !== posta) { cauda.style.color = c; cauda.style.display = c ? 'block' : 'none'; } // a cauda está sempre posta: a meio de um impulso, o Safari já não a mostrava a tempo
    fechada = fecha;
    if (quer === posta) return;
    posta = quer; por(quer ? c : '');
    if (safari && !quer) { suja = presa(); if (suja && dentro) larga(); }
  }
  function peca(nome, onde) { var e = document.createElement('i'); e.className = 'assinatura-rd__' + nome; e.setAttribute('aria-hidden', 'true'); e.style.display = 'none'; return onde.appendChild(e); }
  tira = peca('tira', faixa); cauda = peca('cauda', faixa); cimo = peca('cimo', body);
  new IntersectionObserver(ver, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] }).observe(rodape);
  addEventListener('resize', ver);
  // Num impulso forte, o Safari só diz por onde vai a página de 100 em 100 ms, ou menos vezes ainda: a primeira notícia já vinha do fim. Por isso conta-se com a
  // pressa e faz-se a conta às horas: um impulso a tantos px por ms ainda anda 499 vezes isso, sempre a abrandar. A tira entra com o rodapé, mas nunca mais de
  // 0,2 s nem menos de 0,11 s antes de a página chegar ao fim. Se afinal ela parar antes, volta tudo atrás; acabado de largar o dedo espera-se mais, que com o
  // telemóvel ocupado ela pode demorar a mexer-se
  function corre(v, largou) {
    var t = performance.now(), x, fim;
    function hora(d) { return d <= 0 ? t : d < x ? t + Math.log(x / (x - d)) * 499 : 1 / 0; } // a que horas já terá andado d px
    calmo = false; pressa = Math.max(0, Math.min(v, 12)); sobe = Math.max(0, -v); x = pressa * 499; fim = hora(faixa.getBoundingClientRect().bottom - innerHeight);
    entrada = Math.max(fim - 200, Math.min(fim - 110, hora(rodape.getBoundingClientRect().top - innerHeight)));
    ver(); clearTimeout(vem); clearTimeout(calma);
    if (entrada > t && entrada < t + 300) vem = setTimeout(ver, entrada - t + 5); // mais do que isto sem notícias é a página que ainda não arrancou
    calma = setTimeout(function () { clearTimeout(vem); calmo = true; pressa = sobe = 0; ver(); }, Math.abs(v) > 1 ? largou ? 1000 : 400 : 200);
  }
  // Sem dedo há pouco tempo, é a própria página que anda: ao deslizar, com um link do menu, avisa a cada desenho; um salto de uma vez só não tem pressa.
  // A pressa mede-se em 60 ms, ou na última notícia se vier de mais longe: entre duas seguidas, um atraso do telemóvel fazia-a parecer metade, ou o dobro.
  // Depois de um impulso do dedo há uma conta mais segura, que não depende das horas: por cada 499 px andados perdeu 1 px por ms. Vale a maior das duas
  addEventListener('scroll', function () {
    var t = performance.now(), u = passos[passos.length - 1], d = scrollY - u[1], w = impulso - (scrollY - partida) / 499, a, v;
    passos = passos.filter(function (x) { return x === u || t - x[0] < 60 && (u[1] - x[1]) * d > 0; }).concat([[t, scrollY]]);
    a = passos[0]; v = (scrollY - a[1]) / Math.max(16, Math.min(t - a[0], calmo ? 100 : 400)); // parada, não se sabe quando arrancou
    if (d && !toques && u[1] >= 0 && u[1] <= html.scrollHeight - innerHeight) desce = d > 0; // o regresso de um ressalto não conta
    if (!toques && t - Math.max(u[0], tocou) > 1500) dedo = false;
    seguidas = t - u[0] < 40 ? seguidas + 1 : 0;
    if (d && (dedo || seguidas > 1)) corre(w * impulso > 0 && w / v > 1 ? w : v); else ver();
  }, { passive: true });
  if (safari) ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (nome, i) {
    addEventListener(nome, function (e) {
      var y = i < 2 ? e.touches[0].clientY : 0, d, a; // o clientY, que é a posição do dedo no ecrã: o pageY e o screenY andam com a página
      if (i < 1) { toques = []; andou = false; dedo = true; impulso = 0; }
      if (i < 2) {
        toques = (toques || []).concat([[e.timeStamp, y]]).slice(-6); d = toques[0][1] - y;
        if (Math.abs(d) <= 10) return; // um dedo a tremer
        andou = true; desce = d > 0;
      }
      a = (toques || []).filter(function (x) { return e.timeStamp - x[0] < 100; }); if (i > 1) toques = null; tocou = performance.now(); partida = scrollY;
      dedo = i < 2 || i < 3 && andou; // um toque num link não é impulso: o salto que se segue é da própria página
      impulso = dedo && a[1] ? (a[0][1] - a[a.length - 1][1]) / Math.max(16, e.timeStamp - a[0][0]) : 0;
      if (andou) corre(impulso, i > 1);
    }, { passive: true });
  });
  // Um menu que vai de cima a baixo do ecrã fica com a cor que o Safari já tiver para a borda de baixo, em vez de lhe dar a dele: aberto no fim da página, ficava
  // por baixo dele uma barra da cor da faixa. E se só mudar de sítio ou de opacidade, sem entrar na página nem sair dela, o Safari nem torna a ler. Por isso,
  // depois de cada toque olha-se para a borda e, no desenho em que o menu lá chega, entra por cima dele uma peça da cor dele, que não se vê nem se deixa tocar:
  // a essa o Safari lê-a sempre. Quando o menu já não se vê, a peça sai, e ele torna a ler o que lá estava.
  // O visto() diz se um menu chega à borda, a meio dela, e se tem mais do que tanto de opacidade. O elementFromPoint não chega para isso: num <dialog>, também dá
  // com o véu que ele põe à volta, e não dá com um menu que, ao fechar, já não se deixa tocar
  function visto(e, tanto) {
    var r = e.getBoundingClientRect(), s = getComputedStyle(e), x = innerWidth / 2, y = innerHeight - 4;
    if (r.left > x || r.right < x || r.top > y || r.bottom < y || s.visibility !== 'visible') return;
    if (s.clipPath !== 'none' && s.pointerEvents !== 'none' && !e.contains(document.elementFromPoint(x, y))) return; // um que se feche em círculo larga a borda antes de sair
    for (y = 1; e; e = e.parentElement) y *= getComputedStyle(e).opacity;
    return y > tanto;
  }
  function alto(e) { return e.offsetHeight > innerHeight * .8; }
  function tapa() {
    for (var e = document.elementFromPoint(innerWidth / 2, innerHeight - 4), c, s; e; e = e.parentElement) {
      s = getComputedStyle(e);
      if (!c && e.offsetWidth > innerWidth / 2 && /^rgb\(|^color\([^/]+$|[,/] 0?\.9\d*\)$/.test(s.backgroundColor)) c = e; // um véu, que deixa ver a página, não conta
      // preso ao ecrã, ou pendurado de um cabeçalho que o está; uma secção que pare a meio da página (sticky, da altura do ecrã) não é um menu
      if (c && (s.position === 'fixed' || s.position === 'sticky' && !alto(e) && alto(c))) return (alto(e) || alto(c)) && visto(c, .5) && { menu: c, cor: cor(c) };
    }
  }
  // Por cima de um <dialog> só fica o que está dentro dele (um popover também ficaria, mas o Safari não o lê). O estilo vai aqui, para o do menu não lhe chegar
  function cobre(c) {
    corDoMenu = c;
    if (capa) capa.remove();
    if (!c) return;
    capa = peca('capa', menu.closest('dialog') || body);
    capa.style.cssText = ['all:initial', 'position:fixed', 'inset:auto 0 0', 'z-index:2147483647', 'height:12px', 'pointer-events:none', '-webkit-background-clip:text', 'background-clip:text', 'background-color:' + c, ''].join('!important;');
  }
  function olha() {
    var t = tapa();
    if (t && t.cor) { if (t.menu !== menu || t.cor !== corDoMenu) { menu = t.menu; cobre(t.cor); } } else if (menu && !visto(menu, .05)) { menu = null; cobre(''); }
    clearTimeout(espera); cancelAnimationFrame(quadro);
    if (performance.now() < atento) quadro = requestAnimationFrame(olha); else if (menu) espera = setTimeout(olha, 150); // com ele aberto, para o caso de se fechar sem um toque
  }
  if (safari) addEventListener('click', function () { atento = performance.now() + 1500; cancelAnimationFrame(quadro); quadro = requestAnimationFrame(olha); }, true);
  // acabou de sair o que estava fixo por cima: o Safari tem de tornar a ler
  addEventListener('transitionend', function (e) {
    var q = e.target;
    if (q.nodeType !== 1 || getComputedStyle(q).position !== 'fixed') return;
    if (posta) por(cor(faixa));
    else if (safari && q.offsetWidth >= innerWidth * .9 && q.getBoundingClientRect().top > innerHeight / 2) { suja = true; larga(); }
  });
})();
/* ——— fim da assinatura-r-digital ——— */
