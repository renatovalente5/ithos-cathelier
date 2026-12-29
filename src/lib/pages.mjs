import { esc, money, safeHref, paraFora, fora, noutroSeparador } from './html.mjs';
import { icon } from './icons.mjs';
import { prazos, ateSemanas } from './prazos.mjs';
import { avisosProprios } from './avisos.mjs';
import { t, tn, lingua } from './i18n.mjs';
import * as legal from './legal.mjs';
import { campanhasDe, emCondicoes, tipoDe, daLoja } from './campanhas.mjs';

/* ===========================================================================
   The pages that are prose, plus the three that are not.
   ===========================================================================

   The prose ones are Markdown with {{MARKERS}} in them. Contacts, deadlines and
   the shipping table are NEVER typed into a legal page by hand: on another
   project the address on a terms page and the address in the settings drifted
   apart in silence, and the one people read was the wrong one. The markers are
   filled from the settings at build time, and an unknown marker kills the
   build rather than reaching a page.

   AS FRASES SÃO DA LÍNGUA DA PÁGINA, OS DADOS NÃO. O nome, o NIF e as moradas
   ficam como estão; o que é frase -- o custo da chamada, a nota do IVA, a
   tabela dos portes -- sai de src/i18n/<língua>/paginas.json. Isto é chamado
   depois de o gerador escolher a língua, por isso t() já sabe qual é. */

/* O preço na tabela dos portes: money() (html.mjs) já põe o € onde a língua
   o põe. */
const preco = (n) => money(n);

/* A MORADA POSTAL DE QUEM VENDE, numa linha. Uma função só, porque a lei a
   pede em dois sítios das páginas -- as páginas legais (DL 7/2004, art. 10.º,
   pelo marcador {{ADDRESS}}) e a ficha de cada produto (Reg. (UE) 2023/988,
   art. 19.º) -- e duas maneiras de a juntar são duas maneiras de ela divergir.
   (O catálogo do Worker leva-a às linhas, e junta-as ele.) */
export const enderecoDe = (i) => [i.street, [i.postcode, i.town].filter(Boolean).join(' '), i.country]
  .filter(Boolean).join(', ');

/* O FABRICANTE NA OFERTA (Reg. (UE) 2023/988, art. 19.º al. a)): nome, morada
   postal e endereço eletrónico, em cada ficha de produto. A dona é quem faz as
   peças e quem as vende, e os três dados saem de content/settings/identity.json
   -- nunca escritos aqui, pela mesma razão das páginas legais: no dia em que a
   morada mudar, muda em todo o lado ou em lado nenhum. */
/* E A REFERÊNCIA DO PRODUTO (al. b) do mesmo artigo), quando a ficha a tem
   (gpsr.type: «ITH-RAP» na raposa; vazia nas peças da cathelier até a dona a
   preencher no painel). Sem referência não se inventa nada: a linha fica como
   estava, e a guarda da construção avisa. */
export function fabricante(identity, produto) {
  const i = identity;
  const ref = String(produto?.gpsr?.type ?? '').trim();
  return `<p class="product__maker"><strong>${esc(t('paginas.fabricante.rotulo'))}:</strong> `
    + `${esc(i.legalName)}, ${esc(enderecoDe(i))} · `
    + `<a href="mailto:${esc(i.email)}">${esc(i.email)}</a>`
    + (ref ? ` · <strong>${esc(t('paginas.fabricante.referencia'))}:</strong> <span class="product__ref">${esc(ref)}</span>` : '')
    + '</p>';
}

/* UM TEXTO DA DONA NUMA LINHA DE MARKDOWN. O aviso de uma peça escreve-se no
   painel numa caixa de duas linhas, e uma quebra no meio de um item de lista
   partia-o em dois: o resto saía como um parágrafo solto, fora da lista. */
const numaLinha = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/* OS AVISOS PRÓPRIOS DE CADA PEÇA, para a página de cuidados da cathelier
   ({{SAFETY_BY_PIECE}}). Saem dos ficheiros das peças (gpsr.warnings), os
   mesmos que a ficha de cada uma mostra -- nunca escritos na página à mão: no
   dia em que a dona muda o aviso da vela no painel, muda nos dois sítios.
   Só as peças publicadas (as outras não têm ficha para onde ligar), pela ordem
   do catálogo, e na língua do passo: `pieces` já vem traduzido, com os nomes e
   os avisos de content/i18n/<língua>/. O nome liga à ficha; o prefixo da
   língua junta-o o gerador, como a todas as ligações internas. */
function avisosPorPeca(pieces) {
  const com = pieces
    .map((p) => ({ p, avisos: avisosProprios(p) }))
    .filter((x) => x.avisos.length);
  if (!com.length) return `_${t('paginas.avisosPorPeca.nenhum')}_`;
  /* Um parêntese recto no nome fechava a ligação do Markdown a meio. */
  const nome = (p) => numaLinha(p.name).replace(/\[/g, '(').replace(/\]/g, ')');
  return com.map(({ p, avisos }) => `### [${nome(p)}](/cathelier/pieces/${p.slug}/)\n\n`
    + avisos.map((a) => `- ${a}`).join('\n')).join('\n\n');
}

export function markers({ identity, shop, shipping, pieces = [] }) {
  const i = identity;
  const address = enderecoDe(i);

  const rows = shipping.zones
    .filter((z) => z.countries.some((c) => shipping.active.includes(c.slice(0, 2))))
    .map((z) => `| ${z.name} | ${preco(z.price)} | ${t('paginas.envios.dias', { min: z.daysMin, max: z.daysMax })} |`);
  const table = rows.length
    ? [`| ${t('paginas.envios.onde')} | ${t('paginas.envios.portes')} | ${t('paginas.envios.prazo')} |`, '|---|---|---|', ...rows].join('\n')
    : `_${t('paginas.envios.nenhum')}_`;
  /* AS ENCOMENDAS PEQUENAS (a Cathia, 20 nov 2026: «2,50 € até 3 peças»; «os
     candeeiros não»; «ilhas igual»): uma frase debaixo da tabela, dos mesmos
     números que o cesto e o Worker cobram (portesDaZona, no shop.js e no
     catalogue.js do Worker). Só nas zonas onde a loja vende e onde ficam
     mesmo mais baratos. */
  const pq = shipping.encomendasPequenas;
  const zonasPq = pq?.active === true && typeof pq.price === 'number' && pq.price >= 0 && Number.isInteger(pq.ate) && pq.ate >= 1
    ? shipping.zones.filter((z) => (pq.zones ?? []).includes(z.id) && z.countries.some((c) => shipping.active.includes(c.slice(0, 2))) && pq.price < z.price)
    : [];
  const pequenas = zonasPq.length
    ? t(pq.marca ? 'paginas.envios.pequenasMarca' : 'paginas.envios.pequenas', { zonas: zonasPq.map((z) => z.name).join(', '), ate: pq.ate, preco: preco(pq.price), marca: pq.marca ?? '' })
    : '';
  /* OS PORTES GRÁTIS DE UMA CAMPANHA SEM DATAS (a Cathia, 21 nov 2026: «temos
     lá essa indicação que a partir dos 500 € não se paga portes» -- não havia,
     em lado nenhum). Uma frase por campanha de portes ligada e sem datas (a
     página só se refaz ao publicar: uma com datas passava o prazo e a frase
     ficava), nas zonas onde a loja vende. Só se, em cada loja que cobre,
     nenhuma campanha ligada vier antes na lista: o cesto e o Worker
     (campanhaDeHoje) usam a primeira, e a de trás deixava de valer. Mede-se
     ao preço de venda ao público, para todos, como o Worker cobra. */
  const ligadas = campanhasDe(shipping).filter(emCondicoes);
  const lojasDe = (c) => (c.marca ? [c.marca] : ['ithos', 'cathelier']);
  const zonasDa = (c) => shipping.zones.filter((z) => z.countries.some((k) => shipping.active.includes(k.slice(0, 2)))
    && (!(c.countries ?? []).length || z.countries.every((k) => c.countries.includes(k))));
  const gratis = ligadas
    .filter((c, n) => tipoDe(c) === 'portes' && !c.from && !c.to
      && lojasDe(c).every((m) => !ligadas.slice(0, n).some((antes) => daLoja(antes, m))))
    .map((c) => ({ c, zonas: zonasDa(c) }))
    .filter((x) => x.zonas.length)
    .map(({ c, zonas }) => t(`paginas.envios.gratis${c.sempre === true ? 'Sempre' : ''}${c.marca ? 'Marca' : ''}`,
      /* «500 €», como a faixa (shell.mjs, condicaoDaCampanha); com cêntimos, «64,50 €». */
      { zonas: zonas.map((z) => z.name).join(', '), valor: Number.isInteger(c.freeOver) ? t('build.euros', { n: String(c.freeOver) }) : preco(c.freeOver), marca: c.marca ?? '' }));

  return {
    LEGAL_NAME: i.legalName, TRADING_NAME: i.tradingName, LEGAL_FORM: i.legalForm,
    TAX_NUMBER: i.taxNumber, ADDRESS: address || i.town,
    EMAIL: i.email, PHONE: i.phone, PHONE_TEXT: i.phoneText,
    /* A mesma frase da moldura (shell.json): é a que a lei manda pôr ao lado
       do número, e uma frase que a lei exige não se escreve em dois sítios. */
    CALL_COST: t('shell.custoChamada'),
    COMPLAINTS_BOOK: i.complaintsBook,
    ADR_NAME: i.adr.name, ADR_SITE: i.adr.site, ADR_EMAIL: i.adr.email,
    ADR_PHONE: i.adr.phone, ADR_ADDRESS: i.adr.address,
    CARRIER: shipping.carrier,
    /* Onde se levanta a encomenda (a privacidade diz quem fica a saber o nome). */
    PICKUP_NAME: numaLinha(shipping.pickup?.name) || t('paginas.levantamento.local'),
    /* O NOME DE QUEM RECEBE O PAGAMENTO VIVE NUM SÍTIO SÓ.
       Estava escrito à mão nos termos e na privacidade, e no dia em que a loja
       trocou de processador as duas páginas passaram a mentir -- publicadas,
       em quatro moradas. Um marcador obriga a que mudem juntas. */
    PAYMENT_PROVIDER: shop.payment?.provider ?? t('paginas.pagamento.prestador'),
    PAYMENT_METHODS: shop.payment?.methods ?? t('paginas.pagamento.metodos'),
    PAYMENT_REFERENCE_DAYS: String(shop.payment?.referenceDays ?? 2),
    /* Os prazos saem dos mesmos dois números que a ficha do produto e os
       emails usam. */
    IN_STOCK_DAYS: prazos(shop.lead).dias,
    TO_ORDER_WEEKS: prazos(shop.lead).semanas,
    /* O máximo, «4 semanas»: o que a ficha da cathelier promete (até 19 out
       2026 as peças diziam «3 a 4 semanas», que parecia um mínimo de 3). */
    TO_ORDER_MAX: ateSemanas(shop.lead),
    COOLING_OFF_DAYS: String(shop.returns.coolingOffDays),
    WARRANTY_YEARS: String(shop.returns.warrantyYears),
    FORM_URL: '/legal/returns-form/',
    SHIPPING_TABLE: rows.length ? [table, pequenas, ...gratis].filter(Boolean).join('\n\n') : table,
    SAFETY_LIST: (shop.safetyIthos || []).map((s) => `- ${s}`).join('\n'),
    /* Os da cathelier, na página de cuidados dela: os de todas as peças
       (shop.json) e os de cada peça (os ficheiros delas). */
    SAFETY_LIST_CATHELIER: (shop.safetyCathelier || []).map(numaLinha).filter(Boolean).map((s) => `- ${s}`).join('\n'),
    SAFETY_BY_PIECE: avisosPorPeca(pieces),
    // Under the Portuguese small-business exemption there is no VAT to state,
    // and saying so is required rather than optional.
    VAT_NOTE: t('paginas.iva'),
    /* AS PEÇAS LEGAIS COMUNS (legal-comum/, pelo src/lib/legal.mjs): são HTML
       já feito, e entram na página DEPOIS do Markdown (ver render()), para o
       Markdown não as escapar. A lista dos centros de arbitragem, o aviso da
       retoma, os passos da encomenda, a tabela dos destinatários e o mapa. O
       Livro de Reclamações não entra nas páginas: está só no rodapé (o
       Renato, 27 out 2026). */
    RAL: legal.ralBloco(),
    RETOMA: legal.blocoRetoma(),
    COMO_SE_FAZ_A_ENCOMENDA: legal.comoSeFazBloco({ shop }),
    DESTINATARIOS: legal.destinatariosBloco(),
    COOKIES_MAPA: legal.cookiesMapaBloco(),
  };
}

/* OS MESMOS MARCADORES EM TEXTO, para o ficheiro das condições de venda que o
   Worker mete no PDF da confirmação (data/condicoes-<língua>.txt). `abs` faz
   de uma morada relativa uma absoluta. */
export function markersTexto({ shop, abs = (u) => u }) {
  return {
    RAL: legal.ralTextoDoSite(),
    RETOMA: legal.avisoRetoma(),
    COMO_SE_FAZ_A_ENCOMENDA: legal.comoSeFazTexto({ shop, abs }),
    DESTINATARIOS: legal.destinatariosTexto(),
    COOKIES_MAPA: legal.cookiesMapaTextos().join('\n\n'),
  };
}

/* OS MARCADORES QUE VIRAM LISTA OU TABELA levam linhas em branco à volta: colado
   a um parágrafo, um «- aviso» era lido como texto corrido e a lista de
   segurança saía numa linha só. O painel já o exige; isto é a rede por baixo. */
const MARCADORES_DE_BLOCO = new Set(['SHIPPING_TABLE', 'SAFETY_LIST', 'SAFETY_LIST_CATHELIER', 'SAFETY_BY_PIECE']);
/* OS MARCADORES QUE SÃO HTML FEITO (as peças da legal-comum). O leitor de
   Markdown escapa tudo o que lê, e é assim que deve ser -- o conteúdo é da
   dona. Estes entram só depois dele: fill() deixa no lugar um sinal sem
   sublinhados nem sinais de pontuação (o Markdown lia «_» como itálico), e
   render() troca-o pelo HTML quando a página já está feita. */
export const MARCADORES_HTML = new Set(['RAL', 'RETOMA', 'COMO_SE_FAZ_A_ENCOMENDA', 'DESTINATARIOS', 'COOKIES_MAPA']);
export function fill(text, table, { blocos = null } = {}) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => {
    if (!(key in table)) throw new Error(`Unknown marker ${whole} — a legal page would ship with a hole in it`);
    if (MARCADORES_HTML.has(key) && /^\s*</.test(String(table[key]))) {
      if (!blocos) throw new Error(`${whole} is HTML and this text is not rendered with render() — it would be escaped`);
      blocos.push(table[key]);
      return `\n\n@@BLOCO${blocos.length - 1}@@\n\n`;
    }
    return MARCADORES_DE_BLOCO.has(key) || MARCADORES_HTML.has(key) ? `\n\n${table[key]}\n\n` : table[key];
  });
}

/** Uma página de Markdown com marcadores, feita: os de texto dentro do
 *  Markdown, os de HTML no lugar deles depois. */
export function render(text, table) {
  const blocos = [];
  const html = markdown(fill(text, table, { blocos }));
  return html.replace(/<p>@@BLOCO(\d+)@@<\/p>/g, (_, n) => blocos[Number(n)]);
}

/* A MESMA PÁGINA EM TEXTO SIMPLES: para o Worker a pôr inteira no PDF da
   confirmação (DL 7/2004, art. 31.º: os termos em suporte duradouro). Títulos
   de secção em maiúsculas numa linha só (é assim que o Worker os reconhece),
   ligações com a morada entre parênteses, listas com «-», tabelas linha a
   linha. O que não é texto (negrito, itálico, âncoras) sai. */
export function textoSimples(md, table, { abs = (u) => u } = {}) {
  const inline = (s) => String(s)
    .replace(/\s*\{#[a-z0-9-]+\}\s*$/, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, txt, h) => (/^(mailto|tel):/i.test(h) || h === txt ? txt : `${txt} (${abs(h)})`))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1$2')
    .replace(/_{3,}/g, '____________')
    .replace(/(^|[\s(])_([^_]+)_/g, '$1$2')
    .replace(/\s+/g, ' ').trim();
  const out = [];
  const lines = fill(md, table).split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^#{1,4} /.test(line)) { out.push(inline(line.replace(/^#+ /, '')).toUpperCase()); i++; continue; }
    if (/^---+\s*$/.test(line) || !line.trim()) { i++; continue; }
    if (/^\| /.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.split('|').slice(1, -1).map((c) => inline(c)).filter(Boolean);
      out.push(rows.filter((r) => !/^[|\s:-]+$/.test(r)).map((r) => cells(r).join(' — ')).join('\n'));
      continue;
    }
    if (/^(?:[-*]|\d+\.) /.test(line)) {
      const items = [];
      while (i < lines.length && /^(?:[-*]|\d+\.) /.test(lines[i])) {
        const m = lines[i++].match(/^((?:[-*]|\d+\.) )(.*)$/);
        items.push(`${m[1] === '- ' || m[1] === '* ' ? '- ' : m[1]}${inline(m[2])}`);
      }
      out.push(items.join('\n'));
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4} |[-*] |\d+\. |\||---)/.test(lines[i])) para.push(lines[i++]);
    out.push(inline(para.join(' ')));
  }
  return `${out.join('\n\n')}\n`;
}

/* A deliberately small Markdown reader. It understands what these pages use and
   nothing else: headings, paragraphs, lists, tables, links, bold, italics,
   rules. Anything more would be a dependency, and this has to still build in
   three years. */
export function markdown(src) {
  // A run of underscores is one unbreakable 47-character word, and at 320px it
  // pushed the cancellation form sideways off the screen. A blank line to write
  // on is a RULE, not punctuation — drawn in CSS it fits any width and reads
  // the same to a screen reader, which would otherwise announce forty-seven
  // underscores.
  const inline = (s) => esc(s).replace(/_{3,}/g, '<span class="blank" aria-hidden="true"></span>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, h) => (paraFora(h) ? `<a href="${safeHref(h, `the link «${t}»`)}" ${fora}>${t}${noutroSeparador()}</a>` : `<a href="${safeHref(h, `the link «${t}»`)}">${t}</a>`))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>');

  const out = [];
  const lines = src.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^#{1,4} /.test(line)) {
      const level = line.match(/^#+/)[0].length;
      /* `## Title {#anchor}` gives the heading an id, the way Pandoc and
         kramdown do, so a page can be linked to one section -- the reseller
         conditions are, from the sign-in page and from every reseller email. */
      const comId = line.replace(/^#+ /, '').match(/^(.*?)\s*\{#([a-z0-9-]+)\}\s*$/);
      const titulo = comId ? comId[1] : line.replace(/^#+ /, '');
      out.push(`<h${level}${comId ? ` id="${comId[2]}"` : ''}>${inline(titulo)}</h${level}>`);
      i++; continue;
    }
    if (/^---+\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

    if (/^\| /.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.split('|').slice(1, -1).map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(rows[1] && /^[|\s:-]+$/.test(rows[1]) ? 2 : 1);
      const hasHead = head.some(Boolean);
      out.push(`<div class="table-wrap"><table>`
        + (hasHead ? `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : '')
        + `<tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody>`
        + `</table></div>`);
      continue;
    }

    if (/^[-*] /.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*] /.test(lines[i])) items.push(lines[i++].replace(/^[-*] /, ''));
      out.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }

    if (!line.trim()) { i++; continue; }

    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4} |[-*] |\||---)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('\n');
}

/* UM BLOCO DO CÓDIGO NUMA PÁGINA ESCRITA EM MARKDOWN.
   O texto das páginas legais é da dona (content/pages/*.md, editável no
   painel e traduzido aos bocados); o que não pode ser texto -- o aviso oficial
   da garantia legal, o formulário de retratação, o botão que leva a ele --
   entra aqui, antes do primeiro título de secção: a seguir ao título e à
   introdução da página. Sem nenhum «##», fica no fim. */
export function comBloco(html, bloco) {
  if (!bloco) return html;
  const i = html.indexOf('<h2');
  return i < 0 ? `${html}\n${bloco}` : `${html.slice(0, i)}${bloco}\n${html.slice(i)}`;
}

/* --- o aviso harmonizado da garantia legal ---------------------------------
 *
 * O FICHEIRO É O DA COMISSÃO, TAL COMO VEM. O Regulamento de Execução (UE)
 * 2025/1960 (anexo I, nota 1) proíbe editar qualquer elemento do aviso, e a
 * nota 5 quer-no a cores quando é mostrado online. Os SVG e os PDF estão em
 * assets/legal/, copiados dos arquivos oficiais sem lhes tocar (ver o LEIA.md
 * de lá, e a guarda em scripts/guards.mjs que lhes confere o SHA-256).
 *
 * O TEXTO ALTERNATIVO É O TEXTO OFICIAL, palavra por palavra: o SVG tem as
 * letras convertidas em contornos, e um leitor de ecrã não leria nada.
 *
 * NO TELEMÓVEL, O AVISO NÃO ENCOLHE. Uma folha A4 inteira em 343 px deixa as
 * letras com cinco ou seis píxeis, e as orientações da Comissão pedem que se
 * leia no tamanho em que é mostrado. Por isso fica na largura dele, numa caixa
 * que se desloca para o lado, com o PDF oficial ao lado para quem preferir.
 *
 * A língua do aviso é a da página. Uma língua nova no site sem o aviso dela
 * pára o gerador: o arquivo da Comissão traz as 24, e é só copiar o ficheiro. */
const AVISO_GARANTIA = {
  pt: { svg: '/assets/legal/aviso-garantia-legal-pt.svg', pdf: '/assets/legal/aviso-garantia-legal-pt.pdf' },
  en: { svg: '/assets/legal/aviso-garantia-legal-en.svg', pdf: '/assets/legal/aviso-garantia-legal-en.pdf' },
};

export function avisoGarantia() {
  const a = AVISO_GARANTIA[lingua()];
  if (!a) {
    throw new Error(`Não há aviso harmonizado da garantia legal em «${lingua()}». Copie-o do arquivo SVG `
      + 'da Comissão para assets/legal/ e junte-o a AVISO_GARANTIA em src/lib/pages.mjs.');
  }
  const ligacao = `<a href="${esc(t('paginas.garantia.url'))}" ${fora}>${esc(t('paginas.garantia.urlTexto'))}${noutroSeparador()}</a>`;
  return `<figure class="aviso-garantia">
      <div class="aviso-garantia__caixa" role="region" tabindex="0" aria-label="${esc(t('paginas.garantia.avisoRegiao'))}">
        <img src="${a.svg}" width="595" height="842" decoding="async" alt="${esc(t('paginas.garantia.avisoAlt'))}">
      </div>
      <figcaption>
        <p class="aviso-garantia__deslizar">${esc(t('paginas.garantia.deslizar'))}</p>
        <p>${t('paginas.garantia.portal', { ligacao })}</p>
        <p><a class="aviso-garantia__pdf" href="${a.pdf}" type="application/pdf">${esc(t('paginas.garantia.pdf'))}</a></p>
      </figcaption>
    </figure>`;
}

/* --- a função de retratação --------------------------------------------------
 *
 * Artigo 11.º-A da Diretiva 2011/83, pela Diretiva (UE) 2023/2673: numa loja
 * online, o consumidor tem de se poder retratar por uma função própria, que
 * pede o nome, o que identifica o contrato e o email para onde vai o aviso de
 * receção, e que se envia com um botão «confirmar retratação». Em Portugal, o
 * artigo 11.º n.º 4 do DL 24/2014 já obriga a acusar a receção em 24 horas,
 * em suporte duradouro, quando o site deixa desistir por via eletrónica.
 *
 * O FORMULÁRIO NASCE ESCONDIDO e é o shop.js que o mostra, quando há Worker
 * para onde o enviar. Sem JavaScript, um formulário que não vai a lado nenhum
 * seria uma promessa falsa; o texto da página (content/pages/legal/withdraw.md)
 * explica como fazer o mesmo por email, e isso vale sempre.
 *
 * TUDO PINTADO AQUI, como na página de pagamento: o script escolhe o bloco
 * que se mostra e escreve a data e a hora que o Worker devolveu -- a hora do
 * servidor, e não a do telemóvel de quem se retrata.
 *
 * AS RESPOSTAS DE SUCESSO, e cada uma diz só o que é verdade para ela
 * (o contrato está no shop.js, em retratacao()):
 *   · uma declaração nova -- também quando a encomenda já tinha outra, com
 *     outros artigos: «Recebemos», a hora dela, e o aviso de receção;
 *   · `repetido: true` -- ESTA declaração, igual, já tinha chegado: a data é a
 *     da primeira, e não se promete aviso novo (não sai nenhum);
 *   · `emailDiferente: true` -- o email escrito não é o da encomenda: o aviso
 *     foi para o da encomenda, e a página di-lo em vez de apontar para o
 *     email escrito;
 *   · `revenda: true` -- a encomenda foi feita como revendedor: a declaração
 *     fica registada, mas a livre resolução não se aplica, e a página não
 *     fala de aviso nem de prazo para devolver.
 * Quando o aviso de receção não saiu (`aviso: false`), a frase diz que a dona
 * o escreve em 24 horas -- com uma frase própria na repetida, que acabou de
 * dizer «não a registámos outra vez» e não pode continuar com «ficou
 * registada». E o parágrafo de devolver as peças diz que as personalizadas
 * não se devolvem: a declaração pode ser sobre elas.
 * A hora diz-se sempre da mesma maneira, como no aviso de receção do Worker:
 * a hora em que a pessoa a ENVIOU, em hora de Lisboa (art. 11.º-A n.º 4 da
 * Diretiva 2011/83: «a data e a hora do envio»). */
export function formularioRetratacao() {
  /* A mesma encomenda, data e hora nas duas frases (a nova e a repetida): o
     script escreve em todos os elementos com a marca. */
  const quando = {
    encomenda: '<strong data-retratacao-encomenda></strong>',
    data: '<strong data-retratacao-data></strong>',
    hora: '<strong data-retratacao-hora></strong>',
  };
  const campo = (id, rotulo, input, { ajuda = '', opcional = false } = {}) => `<div class="field">
        <label for="rt-${id}">${esc(rotulo)}${opcional ? ` <span class="field__optional">${esc(t('paginas.entrega.opcional'))}</span>` : ''}</label>
        ${ajuda ? `<p class="field__help" id="rt-${id}-ajuda">${esc(ajuda)}</p>` : ''}
        ${input.replace('<input', `<input id="rt-${id}"${ajuda ? ` aria-describedby="rt-${id}-ajuda"` : ''}`)
          .replace('<textarea', `<textarea id="rt-${id}"${ajuda ? ` aria-describedby="rt-${id}-ajuda"` : ''}`)}
      </div>`;
  return `<form class="retratar" data-retratacao novalidate hidden aria-labelledby="rt-titulo">
      <h2 id="rt-titulo">${esc(t('paginas.retratacao.titulo'))}</h2>
      ${campo('nome', t('paginas.retratacao.nome'),
        '<input type="text" name="nome" autocomplete="name" required maxlength="120">')}
      ${campo('encomenda', t('paginas.retratacao.encomenda'),
        '<input type="text" name="encomenda" required maxlength="24" pattern="IC-[A-Z0-9]{12}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="IC-">',
        { ajuda: t('paginas.retratacao.encomendaAjuda') })}
      ${campo('email', t('paginas.retratacao.email'),
        '<input type="email" name="email" autocomplete="email" required maxlength="160">',
        { ajuda: t('paginas.retratacao.emailAjuda') })}
      ${campo('artigos', t('paginas.retratacao.artigos'),
        '<textarea name="artigos" rows="3" maxlength="600"></textarea>',
        { ajuda: t('paginas.retratacao.artigosAjuda'), opcional: true })}
      <button class="btn" type="submit" data-retratacao-confirmar>${esc(t('paginas.retratacao.confirmar'))}</button>
    </form>
    <p class="retratar__msg" data-retratacao-msg role="status" hidden></p>
    <div class="retratar__ok" data-retratacao-ok hidden>
      <h2 tabindex="-1" data-retratacao-ok-titulo data-retratacao-nova>${esc(t('paginas.retratacao.recebida.titulo'))}</h2>
      <h2 tabindex="-1" data-retratacao-ok-titulo data-retratacao-repetida hidden>${esc(t('paginas.retratacao.repetida.titulo'))}</h2>
      <p data-retratacao-nova>${t('paginas.retratacao.recebida.texto', quando)}</p>
      <p data-retratacao-repetida hidden>${t('paginas.retratacao.repetida.texto', quando)}</p>
      ${/* O AVISO DE RECEÇÃO SÓ SE PROMETE QUANDO SAIU. O Worker responde
          `aviso: false` quando gravou a retratação mas o email ao comprador
          falhou -- e nesse caso é a dona quem o escreve (o Worker diz-lho).
          Dizer «vai receber» nessa altura era uma promessa que o código não
          cumpre. E o aviso vai SEMPRE para o email da encomenda: quando o
          escrito é outro, a página não aponta para ele. */ ''}<p data-retratacao-com-aviso hidden>${esc(t('paginas.retratacao.recebida.aviso'))}</p>
      <p data-retratacao-email-diferente hidden>${esc(t('paginas.retratacao.recebida.emailDiferente'))}</p>
      <p data-retratacao-aviso-antigo hidden>${esc(t('paginas.retratacao.repetida.aviso'))}</p>
      <p data-retratacao-sem-aviso hidden>${esc(t('paginas.retratacao.recebida.semAviso'))}</p>
      <p data-retratacao-repetida-sem-aviso hidden>${esc(t('paginas.retratacao.repetida.semAviso'))}</p>
      ${/* UMA ENCOMENDA DE REVENDEDOR NÃO TEM LIVRE RESOLUÇÃO (as condições para
          revendedores dizem-no), e o Worker aceita a declaração na mesma e
          responde «revenda: true». A página diz isso, e não promete o que é
          do consumidor: nem o aviso de receção das 24 horas, nem os catorze
          dias para devolver. */ ''}<p data-retratacao-revenda hidden>${esc(t('paginas.retratacao.revenda'))}</p>
      <p data-retratacao-devolver>${t('paginas.retratacao.recebida.devolver', { n: DIAS_PARA_DEVOLVER })}</p>
    </div>`;
}

/* O PRAZO PARA DEVOLVER AS PEÇAS DEPOIS DE SE RETRATAR É DA LEI, NÃO DA LOJA:
   14 dias a contar da comunicação da decisão (art. 13.º n.º 1 do DL 24/2014),
   o mesmo que o Worker põe no aviso de receção (PRAZOS_DA_LEI.devolverDias,
   em src/messages.js). `shop.returns.coolingOffDays` é outra coisa -- o prazo
   para desistir, que a loja pode alargar; se o alargar, este não se mexe. */
export const DIAS_PARA_DEVOLVER = 14;

/* A porta para a função de retratação, na página do direito de livre
   resolução: um botão, logo a seguir ao título, com as palavras que a
   diretiva manda usar. */
export const botaoRetratar = () => `<p class="retratar-ja"><a class="btn" href="/legal/withdraw/">${esc(t('paginas.retratacao.ligacao'))}</a></p>`;

export const prosePage = (html) => `
<section class="section">
  <div class="shell shell--narrow page-prose">
    ${html}
  </div>
</section>`;

/* --- contact --------------------------------------------------------------- */

export function contact({ identity, shop, faq }) {
  const i = identity;
  return `
<section class="section">
  <div class="shell shell--narrow page-prose">
    <h1>${esc(t('paginas.contacto.titulo'))}</h1>
    <p class="lede">${esc(t('paginas.contacto.entrada'))}</p>

    <div class="contact-cards">
      ${i.whatsapp ? `<a class="contact-card" href="https://wa.me/${esc(i.whatsapp)}" ${fora}>
        ${icon('whatsapp', 22)}<span><strong>WhatsApp</strong><br>${esc(t('paginas.contacto.whatsapp'))}${noutroSeparador()}</span>
      </a>` : ''}
      <a class="contact-card" href="mailto:${esc(i.email)}">
        ${icon('mail', 22)}<span><strong>${esc(i.email)}</strong><br>${esc(t('paginas.contacto.email'))}</span>
      </a>
      <a class="contact-card" href="tel:${esc(i.phone)}">
        ${icon('phone', 22)}<span><strong>${esc(i.phoneText)}</strong><br>${esc(t('shell.custoChamada'))}</span>
      </a>
    </div>

    <h2>${esc(t('paginas.contacto.ondeEstamos'))}</h2>
    <p>${esc(t('paginas.contacto.oficina', { cidade: i.town, pais: i.country }))}</p>

    <!-- The map is the only third-party content on this site, and it is the
         whole reason a consent question exists at all. It is asked HERE, in
         front of the map, by whoever wants to see it — not as a banner over
         every page for visitors who will never come near it. -->
    <div class="map" data-map>
      <button class="map__ask" type="button" data-map-load>
        ${icon('pin', 22)}
        <span><strong>${esc(t('paginas.contacto.mapa'))}</strong><br>
        ${esc(t('paginas.contacto.mapaAviso'))}</span>
      </button>
    </div>
    ${/* RETIRAR TEM DE SER TÃO FÁCIL COMO DAR (Lei 41/2004, art. 5.º). A escolha
        de mostrar o mapa fica no aparelho (ic-map-v1, src/js/shop.js); este
        botão apaga-a e tira o mapa na hora. Escondido enquanto não há nada
        para retirar; o script mostra-o. A política de privacidade diz como
        ({{COOKIES_MAPA}}, pela legal-comum). */ ''}
    <p class="map__retirar-linha"><button class="map__retirar" type="button" data-map-forget hidden>${esc(t('paginas.contacto.mapaRetirar'))}</button></p>

    <h2 id="faq">${esc(faq.titulo || t('paginas.contacto.perguntas'))}</h2>
    ${faq.entrada}
    <div class="faq">
      ${faq.itens.map(([q, a]) => `<details class="faq__item">
        <summary>${esc(q)}</summary>
        <div>${a}</div>
      </details>`).join('\n      ')}
    </div>
  </div>
</section>`;
}

/* AS PERGUNTAS DA PÁGINA DE CONTACTOS escreve-as a dona, em «Páginas» (a
   dona, 21 out 2026, com uma fotografia delas: «onde consigo alterar estes
   textos?» -- estavam no dicionário do código, e nenhum ecrã as mudava).
   Vivem em content/pages/faq.md, com os mesmos marcadores das outras páginas
   ({{IN_STOCK_DAYS}}, {{COOLING_OFF_DAYS}}…), já preenchidos quando chegam
   aqui; as outras línguas traduzem-se como as outras páginas. O «# » é o
   título da secção; cada «## » é uma pergunta, e o que está por baixo, até à
   seguinte, a resposta. O texto antes da primeira pergunta, se houver, vai
   por baixo do título. Uma pergunta sem resposta não entra. */
export function perguntas(md) {
  let titulo = ''; const entrada = []; const itens = []; let actual = null;
  for (const linha of String(md ?? '').split('\n')) {
    if (!titulo && !itens.length && /^# /.test(linha)) { titulo = linha.replace(/^# +/, '').trim(); continue; }
    if (/^## /.test(linha)) { actual = { q: linha.replace(/^## +/, '').replace(/\s*\{#[a-z0-9-]+\}\s*$/, '').trim(), a: [] }; itens.push(actual); continue; }
    (actual ? actual.a : entrada).push(linha);
  }
  const corpo = (ls) => ls.join('\n').trim();
  return {
    titulo,
    entrada: corpo(entrada) ? markdown(corpo(entrada)) : '',
    itens: itens.filter((x) => x.q && corpo(x.a)).map((x) => [x.q, markdown(corpo(x.a))]),
  };
}

/* --- quote ---------------------------------------------------------------- */

/** A mensagem directa de uma conta de Instagram (https://www.instagram.com/<conta>/), ou null. */
const dmDoInstagram = (url) => {
  const m = /^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?$/.exec(String(url ?? '').trim());
  return m ? `https://ig.me/m/${m[1]}` : null;
};

export function quote({ identity }) {
  return `
<section class="section">
  <div class="shell shell--narrow page-prose">
    <h1>${esc(t('paginas.orcamento.titulo'))}</h1>
    <p class="lede">${esc(t('paginas.orcamento.entrada'))}</p>
    <p>${esc(t('paginas.orcamento.texto'))}</p>

    <div class="contact-cards">
      ${identity.whatsapp ? `<a class="contact-card" href="https://wa.me/${esc(identity.whatsapp)}" ${fora}>
        ${icon('whatsapp', 22)}<span><strong>WhatsApp</strong><br>${esc(t('paginas.orcamento.whatsapp'))}${noutroSeparador()}</span>
      </a>` : ''}
      ${/* O INSTAGRAM (a dona, 21 out 2026: «dá para pôr as mensagens do
           Instagram?»): ig.me/m/<conta> abre logo uma mensagem directa, na
           aplicação ou no browser. A conta é a do rodapé (identity.json). */ ''}${dmDoInstagram(identity.instagramCathelier) ? `<a class="contact-card" href="${esc(dmDoInstagram(identity.instagramCathelier))}" ${fora}>
        ${icon('instagram', 22)}<span><strong>Instagram</strong><br>${esc(t('paginas.orcamento.instagram'))}${noutroSeparador()}</span>
      </a>` : ''}
      <a class="contact-card" href="mailto:${esc(identity.email)}?subject=${esc(encodeURIComponent(t('paginas.orcamento.assunto')))}">
        ${icon('mail', 22)}<span><strong>${esc(identity.email)}</strong><br>${esc(t('paginas.orcamento.email'))}</span>
      </a>
    </div>

    <h2>${esc(t('paginas.orcamento.ajuda'))}</h2>
    <ul>
      <li>${esc(t('paginas.orcamento.ajuda.quantas'))}</li>
      <li>${esc(t('paginas.orcamento.ajuda.para'))}</li>
      <li>${t('paginas.orcamento.ajuda.palavras')}</li>
      <li>${esc(t('paginas.orcamento.ajuda.imagem'))}</li>
    </ul>

    <h2>${esc(t('paginas.orcamento.passos'))}</h2>
    <ol>
      <li>${esc(t('paginas.orcamento.passos.preco'))}</li>
      <li>${esc(t('paginas.orcamento.passos.desenho'))}</li>
      <li>${esc(t('paginas.orcamento.passos.fazemos'))}</li>
    </ol>
  </div>
</section>`;
}

/* --- basket ---------------------------------------------------------------- */

/* O LOGÓTIPO DE UM MÉTODO DE PAGAMENTO.
 *
 * `alt=""` de propósito, e não por esquecimento: o nome da marca já está no
 * `.pay-choice__name` a dois centímetros dali, e um `alt="MB WAY"` fazia um
 * leitor de ecrã dizer «MB WAY MB WAY». Aqui a imagem é mesmo decoração — quem
 * não a vê não perde nada, porque tudo o que ela diz está escrito.
 *
 * As DIMENSÕES vão no atributo para o browser reservar o espaço antes de o SVG
 * chegar: sem elas a lista dá um salto quando os três carregam.
 *
 * AS TRÊS ALTURAS SÃO DIFERENTES E ISSO NÃO É DISTRACÇÃO. O logótipo do
 * Multibanco é ao alto (o símbolo com a palavra por baixo) e os outros dois
 * são deitados; à mesma altura, «MULTIBANCO» fica uma mancha. Medido: lê-se a
 * partir dos ~38px, enquanto o MB WAY se lê aos 24. Cada
 * marca vai ao seu tamanho óptico. O porquê por extenso, e a proveniência da
 * obra-de-arte, estão em assets/brand/pay/LEIA.md. */
/* A APPLE E A GOOGLE PROÍBEM AS DUAS mostrar a sua marca mais pequena do que as
   outras identidades de pagamento «em formato semelhante». As marcas deitadas
   desta loja são o MB WAY (24); estas duas vão a 28, que não é menor. O Multibanco fica nos 38 e não entra na comparação: é
   um logótipo AO ALTO, outro formato, e a palavra dele deixa de se ler abaixo
   disso. Medi a alternativa de pôr tudo a 38 -- cumpre à letra e fica pior,
   com o Apple Pay e o Google Pay a dominar a lista. */
const MARCAS = {
  mbway: { w: 480, h: 234, alto: 24 },
  multibanco: { w: 153.98, h: 181.88, alto: 38 },
  applepay: { w: 165.52107, h: 105.9651, alto: 28 },
  googlepay: { w: 41, h: 17, alto: 28 },
};

/* O CARTÃO LEVA UM ÍCONE NOSSO E NÃO AS MARCAS DA VISA E DA MASTERCARD.
   A obra-de-arte da Visa que a ifthenpay distribui é o logótipo ANTIGO, que a
   Visa proíbe por escrito; a oficial das duas está atrás de acordos de
   descarga. E mostrar marcas de aceitação é opcional: não as mostrar não custa
   nada, mostrá-las mal custa. O porquê por extenso está em
   assets/brand/pay/LEIA.md. */
/* O CARTÃO MOSTRA AS MARCAS DA VISA E DA MASTERCARD (20 out 2026), oficiais,
   das páginas de marca das duas (assets/brand/pay/LEIA.md). A Mastercard quer
   a sua marca onde se mostram as dos outros meios de pagamento, ao mesmo
   nível; a Visa pede a dela a quem a aceita online. À mesma altura do MB WAY
   (24px) cabem as duas na caixa de 5,25rem, porque os ficheiros já trazem a
   área livre de cada uma. Aqui o `alt` diz qual é qual: o nome da opção é só
   «Cartão», e quem não vê os logótipos perdia que cartões são. */
const CARTOES = { visa: { w: 295.2, h: 144, nome: 'Visa' }, mastercard: { w: 152.4, h: 108, nome: 'Mastercard' } };
function marca(qual) {
  if (qual === 'cartao') {
    return `<span class="pay-choice__marca pay-choice__marca--duas">${Object.entries(CARTOES).map(([q, m]) => `<img src="/assets/pay/${q}.svg" alt="${m.nome}" width="${Math.round((m.w / m.h) * 24)}" height="24" style="height:24px" loading="lazy" decoding="async">`).join('')}</span>`;
  }
  const m = MARCAS[qual];
  if (!m) throw new Error(`logótipo desconhecido: ${qual}`);
  const largura = Math.round((m.w / m.h) * m.alto);
  return `<span class="pay-choice__marca">`
    + `<img src="/assets/pay/${esc(qual)}.svg" alt="" width="${largura}" height="${m.alto}"`
    + ` style="height:${m.alto}px" loading="lazy" decoding="async">`
    + `</span>`;
}

export function basket({ shipping, shop }) {
  return `
<section class="section">
  <div class="shell">
    <h1>${esc(t('paginas.cesto.titulo'))}</h1>

    <div data-basket-empty hidden>
      <p class="lede" style="margin-block-start:1rem">${esc(t('paginas.cesto.vazio'))}</p>
      <p style="margin-block-start:1.5rem">
        <a class="btn" href="/lamps/">${esc(t('paginas.botao.verCandeeiros'))}</a>
        <a class="btn btn--ghost" href="/cathelier/pieces/" style="margin-inline-start:.5rem">${esc(t('paginas.botao.verPecas'))}</a>
      </p>
    </div>

    <div class="basket" data-basket hidden>
      <div class="basket__lines" data-basket-lines></div>

      <aside class="basket__total">
        <h2>${esc(t('paginas.cesto.total'))}</h2>
        <label class="field" for="country" style="margin-block-start:1rem">
          <span style="display:block;margin-block-end:.5rem">${esc(t('paginas.cesto.enviarPara'))}</span>
          <span class="select"><select id="country" data-country>
            ${shipping.zones.flatMap((z) => z.countries
              .filter((c) => shipping.active.includes(c.slice(0, 2)))
              .map((c) => `<option value="${esc(c)}">${esc(nomeDoPais(c))}</option>`)).join('\n            ')}
          </select></span>
        </label>
        ${/* LEVANTAR SEM PORTES (a dona, 14 nov 2026). O sítio vem de
            settings/shipping.json (pickup), e só aparece para os países
            dele: o script mostra-o, tira os portes e deixa de pedir a morada. */
          shipping.pickup?.active ? `<fieldset class="field basket__entrega" data-entrega hidden
          data-entrega-paises="${esc((shipping.pickup.countries?.length ? shipping.pickup.countries : ['PT']).join(' '))}">
          <legend>${esc(t('paginas.cesto.entrega.titulo'))}</legend>
          <div class="choices">
            <label class="choice"><input type="radio" name="entrega" value="envio" checked> <span>${esc(t('paginas.cesto.entrega.envio'))}</span></label>
            <label class="choice"><input type="radio" name="entrega" value="levantamento"> <span>${esc(t('paginas.cesto.entrega.levantar', { onde: shipping.pickup.name }))}
              <small class="basket__entrega-onde">${esc([shipping.pickup.address, shipping.pickup.hours].filter(Boolean).join(' · '))}</small></span></label>
          </div>
        </fieldset>` : ''}
        <dl class="basket__sums">
          <dt>${esc(t('paginas.cesto.pecas'))}</dt><dd data-sum-goods>—</dd>
          <dt>${esc(t('paginas.cesto.portes'))}</dt><dd data-sum-shipping>—</dd>
          <dt data-sum-cupao-rotulo hidden><span data-sum-cupao-nome></span> <button class="basket__cupao-tirar" type="button" data-cupao-tirar>${esc(t('paginas.cesto.cupao.remover'))}</button></dt><dd class="basket__cupao-valor" data-sum-cupao hidden></dd>
          <dt class="basket__grand">${esc(t('paginas.cesto.aPagar'))}</dt><dd class="basket__grand" data-sum-total>—</dd>
        </dl>
        ${/* O CUPÃO (src/js/shop.js; o Worker confere-o em src/cupoes.js).
            Escondido até o script o ligar: sem script não há quem pergunte
            pelo código, e numa sessão de revendedor fica escondido. */ ''}
        <div class="basket__cupao" data-cupao hidden>
          <details class="basket__cupao-abrir" data-cupao-abrir>
            <summary>${esc(t('paginas.cesto.cupao.pergunta'))}</summary>
            <form class="basket__cupao-form" data-cupao-form novalidate>
              <label class="sr-only" for="cupao">${esc(t('paginas.cesto.cupao.rotulo'))}</label>
              <input id="cupao" name="cupao" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="30" enterkeyhint="done">
              <button class="btn btn--ghost" type="submit">${esc(t('paginas.cesto.cupao.aplicar'))}</button>
            </form>
          </details>
          <p class="basket__cupao-nota" data-cupao-nota role="status" hidden></p>
        </div>
        <!-- O escalão do revendedor (desconto maior em encomendas maiores),
             escrito pelo script só numa sessão de revendedor. -->
        <p class="small muted" data-rv-escalao hidden></p>
        <!-- O prazo da encomenda inteira, escrito pelo script depois de
             perguntar ao Worker pelo stock. As frases vêm daqui, dos mesmos
             números da ficha e dos emails (src/lib/prazos.mjs). -->
        <p class="basket__lead" data-basket-lead hidden
           data-lead-stock="${esc(prazos(shop.lead).stock)}"
           data-lead-stock-desenho="${esc(prazos(shop.lead).stockDesenho)}"
           data-lead-order="${esc(prazos(shop.lead).encomenda)}"
           data-lead-few="${esc(t('paginas.cesto.stockInsuficiente'))}"
           data-lead-together="${esc(prazos(shop.lead).junto)}"
           data-lead-weeks="${esc(prazos(shop.lead).semanas)}"></p>
        <p class="small muted">${esc(t('paginas.iva'))}</p>
      </aside>
    </div>

    <!-- QUEM PERGUNTA ISTO SOMOS NÓS, AGORA.
         A página de pagamento anterior recolhia o nome, a morada, o telefone e
         o contribuinte, e a loja lia-os de volta. O Pay by Link da ifthenpay
         recebe um valor e um identificador, e não pergunta nada a ninguém --
         por isso, ou isto está aqui, ou não há para onde enviar a encomenda.

         É um <form> a sério e não campos soltos: assim o Enter funciona, o
         browser valida sozinho, e quem usa leitor de ecrã ouve os erros sem
         que ninguém os tenha de escrever à mão. -->
    <form class="checkout" data-checkout-form novalidate>
      <h2>${esc(t('paginas.entrega.titulo'))}</h2>
      <div class="checkout__grid">
        <label class="field field--wide"><span>${esc(t('paginas.entrega.nome'))}</span>
          <input type="text" name="nome" autocomplete="name" required maxlength="120"></label>
        <label class="field field--wide"><span>${esc(t('paginas.entrega.email'))}</span>
          <input type="email" name="email" autocomplete="email" required maxlength="160"></label>
        <label class="field field--wide" data-morada><span>${esc(t('paginas.entrega.morada'))}</span>
          <input type="text" name="linha1" autocomplete="address-line1" required maxlength="160"></label>
        <label class="field" data-morada><span>${esc(t('paginas.entrega.postal'))}</span>
          <input type="text" name="postal" autocomplete="postal-code" required maxlength="20"></label>
        <label class="field" data-morada><span>${esc(t('paginas.entrega.localidade'))}</span>
          <input type="text" name="cidade" autocomplete="address-level2" required maxlength="80"></label>
        <label class="field"><span>${esc(t('paginas.entrega.telefone'))} <span class="field__optional">${esc(t('paginas.entrega.opcional'))}</span></span>
          <input type="tel" name="telefone" autocomplete="tel" maxlength="40"></label>
        <label class="field"><span>${esc(t('paginas.entrega.nif'))} <span class="field__optional">${esc(t('paginas.entrega.nifNota'))}</span></span>
          <input type="text" name="nif" inputmode="numeric" maxlength="20"></label>
        <!-- COMO NOS CONHECEU (o Renato, 16 nov 2026: saber se os anúncios
             resultam). Opcional, e a única forma de o saber sem cookies: a
             resposta vai com a encomenda (o Worker só aceita estas). -->
        <label class="field field--wide"><span>${esc(t('paginas.entrega.origem'))} <span class="field__optional">${esc(t('paginas.entrega.opcional'))}</span></span>
          <span class="select"><select name="origem">
            <option value="">${esc(t('paginas.entrega.origem.escolher'))}</option>
            <option value="anuncio">${esc(t('paginas.entrega.origem.anuncio'))}</option>
            <option value="instagram">${esc(t('paginas.entrega.origem.instagram'))}</option>
            <option value="facebook">${esc(t('paginas.entrega.origem.facebook'))}</option>
            <option value="google">${esc(t('paginas.entrega.origem.google'))}</option>
            <option value="recomendacao">${esc(t('paginas.entrega.origem.recomendacao'))}</option>
            <option value="outro">${esc(t('paginas.entrega.origem.outro'))}</option>
          </select></span></label>
        <!-- O VALE PARA A PRÓXIMA COMPRA (29 dez 2026): vinte dias depois de a
             encomenda sair, um vale de desconto por email. A lei deixa
             enviá-lo a quem já comprou, desde que possa recusar já aqui e em
             cada email (Lei 41/2004, art. 13.º-A, n.º 3). O Worker guarda a
             resposta com a encomenda. -->
        <label class="checkout__vales"><input type="checkbox" name="semVales"><span>${esc(t('paginas.entrega.semVales'))}</span></label>
      </div>
      <!-- A ESCOLHA DO MÉTODO PASSOU A SER AQUI.
           Era feita numa página da ifthenpay, depois de sair daqui. Agora o
           pagamento acontece numa página nossa, e por isso a pergunta é feita
           antes de o botão ser carregado -- o que também é o que a lei quer:
           o consumidor tem de saber o que vai acontecer ANTES de assumir a
           obrigação de pagar (artigo 4.º n.º 1 do DL 24/2014). -->
      <h2 style="margin-block-start:2rem">${esc(t('paginas.metodo.titulo'))}</h2>
      <div class="pay-choice" data-pay-methods>
        <label class="pay-choice__opt">
          <input type="radio" name="metodo" value="MBWAY" required>
          ${marca('mbway')}
          <span class="pay-choice__body">
            <span class="pay-choice__name">MB WAY</span>
            <span class="pay-choice__note">${esc(t('paginas.metodo.mbway.nota'))}</span>
          </span>
        </label>
        <!-- SÓ APARECE COM O MB WAY ESCOLHIDO: pedir um telemóvel a quem vai
             pagar uma referência Multibanco é pedir um dado que não serve para
             nada, que é o teste do artigo 5.º n.º 1 alínea c) do RGPD.
             E VIVE COLADO À OPÇÃO A QUE PERTENCE, e não no fim da lista, onde
             ficava órfão debaixo das três como se fosse mais um campo da
             morada. Fora do <label> do rádio de propósito: um campo de texto
             dentro do rótulo de um rádio faz cada clique no campo mexer no
             rádio. -->
        <label class="field pay-choice__extra" data-mbway-phone>
          <span>${esc(t('paginas.metodo.mbway.telemovel'))}</span>
          <!-- A linha que dizia «Portuguese mobile. We send it to ifthenpay…»
               saiu a pedido da dona. O que ela dizia não se perdeu: o formato
               está no atributo placeholder, um número que não sirva devolve uma
               frase que o explica (bad_mbway_number, em shop.js), e a ida do
               telefone para a ifthenpay continua escrita na página de
               privacidade, que é onde o RGPD a quer -- o artigo 13.º admite o
               aviso em camadas, e a camada existe.
               SEM CRASES AQUI DENTRO: isto vive dentro de um template literal,
               e uma crase fecha-o. Foi a quinta vez neste projecto. -->
          <input type="tel" name="mbway" inputmode="tel" autocomplete="tel"
                 placeholder="912 345 678" maxlength="20">
        </label>

        <label class="pay-choice__opt">
          <input type="radio" name="metodo" value="MB" required>
          ${marca('multibanco')}
          <span class="pay-choice__body">
            <span class="pay-choice__name">${esc(t('paginas.metodo.mb.nome'))}</span>
            <span class="pay-choice__note">${esc(t('paginas.metodo.mb.nota'))}</span>
          </span>
        </label>
        <!-- OS TRÊS ÚLTIMOS LEVAM O COMPRADOR DAQUI PARA FORA, e as notas
             dizem-no. O cartão vai para um formulário seguro onde escreve o
             número -- que é como tem de ser, porque esses dados nunca podem
             passar por nós. O Google Pay e o Apple Pay não têm outra porta: a
             ifthenpay só os serve pela página dela. -->
        <label class="pay-choice__opt">
          <input type="radio" name="metodo" value="CCARD" required>
          ${marca('cartao')}
          <span class="pay-choice__body">
            <span class="pay-choice__name">${esc(t('paginas.metodo.cartao.nome'))}</span>
            <span class="pay-choice__note">${esc(t('paginas.metodo.cartao.nota'))}</span>
          </span>
        </label>
        <label class="pay-choice__opt">
          <input type="radio" name="metodo" value="GOOGLE" required>
          ${marca('googlepay')}
          <span class="pay-choice__body">
            <span class="pay-choice__name">Google Pay</span>
            <span class="pay-choice__note">${esc(t('paginas.metodo.google.nota'))}</span>
          </span>
        </label>
        <label class="pay-choice__opt">
          <input type="radio" name="metodo" value="APPLE" required>
          ${marca('applepay')}
          <span class="pay-choice__body">
            <span class="pay-choice__name">Apple Pay</span>
            <span class="pay-choice__note">${esc(t('paginas.metodo.apple.nota'))}</span>
          </span>
        </label>
      </div>


      <!-- O RÓTULO DO BOTÃO É UMA EXIGÊNCIA LEGAL, não uma escolha de estilo.
           O artigo 5.º n.º 4 do DL 24/2014 obriga a que o botão diga, sem
           ambiguidade, que a encomenda implica pagar. «Checkout» ou «Continuar»
           não cumprem: a sanção é o contrato não vincular o consumidor. -->
      ${/* AS PEÇAS PERSONALIZADAS SÓ SE DESISTEM ATÉ COMEÇARMOS A FAZÊ-LAS, e
           isso tem de ser dito ANTES de encomendar, com a circunstância em que
           o direito se perde (DL 24/2014, art. 4.º n.º 1 al. p)). Aparece só
           quando o cesto leva uma linha com um nome, uma data ou uma frase: o
           script decide, pela mesma marca «personalises» que o Worker usa. E
           numa sessão de revendedor o script esconde-o, com a ligação da
           garantia legal: a caixa «compro para a minha empresa» já diz que os
           direitos do consumidor não se aplicam. Um comentário dentro de
           ${…} e não em HTML: não vai para a página servida. */ ''}
      <p class="basket__aviso" data-basket-personal hidden>${esc(t('paginas.aviso.personalizada', { n: shop.returns.coolingOffDays }))}</p>
      ${/* O RESUMO, LOGO ACIMA DO BOTÃO (DL 7/2004, art. 27.º; DL 24/2014,
          art. 5.º n.º 3): quantos artigos, o total já com os portes e o prazo,
          no último ecrã antes de assumir a obrigação de pagar, com as duas
          ligações que mais importam ali. As frases vêm daqui; os números, da
          mesma paint() que pinta o cesto (src/js/shop.js). A retoma (no fim
          do formulário) só aparece com um candeeiro no cesto. */ ''}
      <section class="basket__resumo" data-basket-resumo aria-labelledby="resumo-titulo" hidden
         data-um="${esc(t('paginas.cesto.resumoArtigos.um'))}"
         data-varios="${esc(t('paginas.cesto.resumoArtigos.varios'))}"
         data-total="${esc(t('paginas.cesto.resumoTotal'))}">
        <h2 id="resumo-titulo">${esc(t('paginas.cesto.resumo'))}</h2>
        <p class="basket__resumo-linha" data-resumo-linha></p>
        <ul class="basket__resumo-lista" data-resumo-lista></ul>
        <p class="basket__resumo-prazo" data-resumo-prazo hidden></p>
        <p class="small muted" style="margin-block-start:.4rem">${esc(t('paginas.cesto.resumoNota'))}</p>
        <p class="basket__resumo-ligacoes"><a href="/legal/terms/">${esc(t('shell.rodape.condicoesVenda'))}</a><a href="/legal/cancellation/">${esc(t('shell.rodape.resolucao'))}</a></p>
      </section>
      <button class="btn btn--wide" type="submit" data-to-checkout style="margin-block-start:1.25rem">
        ${esc(t('paginas.botao.encomendarEPagar'))}</button>
      <p class="small muted" style="margin-block-start:.6rem">
        ${esc(t('paginas.cesto.ifthenpay'))}</p>
      <p class="small basket__direitos"><a href="/legal/guarantee/">${esc(t('paginas.garantia.ligacao'))}</a></p>
      <p class="basket__retoma retoma" data-basket-retoma hidden>${esc(legal.avisoRetoma())}</p>
    </form>
  </div>
</section>`;
}

/* Os países que a loja sabe nomear. O nome é da língua da página
   (paginas.json, «pais.<código>»); um código que não esteja aqui aparece como
   está, como antes. É uma lista de CÓDIGOS e não de nomes porque é avaliada
   ao importar, antes de o gerador escolher a língua. */
const PAISES = [
  'PT', 'PT-20', 'PT-30',
  'ES', 'FR', 'GB', 'DE', 'CH',
  'AT', 'BE', 'NL', 'LU', 'IT',
  'IE', 'DK', 'SE', 'FI', 'PL',
  'CZ', 'SK', 'HU', 'SI', 'HR',
  'RO', 'BG', 'GR', 'EE', 'LV',
  'LT', 'MT', 'CY', 'NO',
];
const nomeDoPais = (c) => (PAISES.includes(c) ? t(`paginas.pais.${c}`) : c);

export function notFound() {
  return `
<section class="section">
  <div class="shell shell--narrow" style="text-align:center">
    <h1>${esc(t('paginas.naoEncontrada.titulo'))}</h1>
    <p class="lede" style="margin-block-start:1rem">
      ${esc(t('paginas.naoEncontrada.texto'))}
    </p>
    <p style="margin-block-start:2rem">
      <a class="btn" href="/lamps/">${esc(t('paginas.botao.verCandeeiros'))}</a>
      <a class="btn btn--ghost" href="/cathelier/" style="margin-inline-start:.5rem">${esc(t('paginas.botao.verPecas'))}</a>
    </p>
  </div>
</section>`;
}

/* --- depois do pagamento ---------------------------------------------------
   Two pages the payment page sends people back to. Both are noindex: they are the end of
   a private transaction, not content. */

/* O número de dias vem por argumento e NÃO por marcador: a substituição de
   `{{…}}` só corre nos ficheiros de texto do `content/`, e esta página é um
   template de JavaScript. O marcador saía literal para o ecrã -- e foi a
   contagem de marcadores por preencher do check-output que o apanhou, na
   mesma construção em que nasceu. */
/* «A sua encomenda é a X»: a referência é um elemento que o script preenche,
   e entra na frase por variável, para a marcação não ir para o dicionário. */
const aReferencia = (atributo) => t('paginas.encomenda.referencia', { ref: `<strong ${atributo}>—</strong>` });

export function thankYou(shop = {}) {
  return `
<section class="section">
  <div class="shell shell--narrow page-prose" style="text-align:center">
    <h1>${esc(t('paginas.obrigado.titulo'))}</h1>
    <p class="lede" data-order-state>${esc(t('paginas.obrigado.aVerificar'))}</p>

    <div data-order-ok hidden>
      <p>${aReferencia('data-order-ref')}</p>
      <p>${esc(t('paginas.encomenda.confirmacao'))}</p>
      <p style="margin-block-start:2rem">
        <a class="btn" href="/lamps/">${esc(t('paginas.botao.voltarCandeeiros'))}</a>
      </p>
    </div>

    <!-- O TERCEIRO ESTADO É O NORMAL, e não existia.
         Com uma referência Multibanco o comprador volta para aqui sem ter
         pagado -- vai pagar hoje à noite, ou amanhã. A página tinha só «pago»
         e «espere um minuto e recarregue», e a segunda dizia a quase toda a
         gente que algo tinha corrido mal quando não tinha corrido mal nada. -->
    <div data-order-waiting hidden>
      <p>${aReferencia('data-order-ref-waiting')}</p>
      <p>${esc(t('paginas.obrigado.porPagar', { dias: tn('paginas.dias', shop.payment?.referenceDays ?? 2) }))}</p>
      <p>${esc(t('paginas.obrigado.quandoChegar'))}</p>
      <p style="margin-block-start:2rem">
        <a class="btn btn--ghost" href="/lamps/">${esc(t('paginas.botao.voltarCandeeiros'))}</a>
      </p>
    </div>

    <div data-order-pending hidden>
      <p>${esc(t('paginas.encomenda.naoEncontrada'))}</p>
      <p>${esc(t('paginas.encomenda.escreva'))}</p>
    </div>
  </div>
</section>`;
}

/* A PÁGINA ONDE SE PAGA, QUE ATÉ AQUI ERA DA IFTHENPAY.
 *
 * Três desfechos e um deles não é um erro: uma referência Multibanco fica por
 * pagar durante dias, de propósito. A página tem de servir tão bem a quem
 * acabou de a receber como a quem volta dois dias depois para a reler -- por
 * isso não guarda nada em memória: lê tudo de `/order`, que é o único sítio
 * onde o estado vive.
 *
 * TUDO PINTADO E ESCONDIDO, e não construído por JavaScript. Quem chega com um
 * ecrã de leitura vê os títulos e a estrutura; o que o JavaScript faz é
 * escolher qual dos blocos se mostra e preencher os números. */
export function payPage(shop = {}) {
  const dias = shop.payment?.referenceDays ?? 2;
  return `
<section class="section">
  <div class="shell shell--narrow page-prose">
    <h1>${esc(t('paginas.pagar.titulo'))}</h1>
    <p class="lede" data-pay-state>${esc(t('paginas.pagar.aPreparar'))}</p>

    <!-- MB WAY: o comprador tem quatro minutos para aceitar na app. -->
    <div data-pay-mbway hidden>
      <h2>${esc(t('paginas.pagar.mbway.titulo'))}</h2>
      <p>${esc(t('paginas.pagar.mbway.texto'))}</p>
      <p class="pay-amount"><span data-pay-amount>—</span></p>
      <p class="pay-clock" role="status">
        ${t('paginas.pagar.mbway.tempo', { tempo: '<strong data-pay-countdown>4:00</strong>' })}</p>
      <p class="small muted">${esc(t('paginas.pagar.mbway.aviso'))}</p>
    </div>

    <!-- Multibanco: a referência é o produto. Grande, copiável, e com o valor
         exacto ao lado, porque pagar um cêntimo a menos não confirma nada. -->
    <div data-pay-mb hidden>
      <h2>${esc(t('paginas.pagar.mb.titulo'))}</h2>
      <p>${t('paginas.pagar.mb.como')}</p>
      <dl class="pay-ref">
        <div class="pay-ref__row">
          <dt>${esc(t('paginas.pagar.mb.entidade'))}</dt>
          <dd><span data-pay-entity>—</span>
            <button type="button" class="pay-copy" data-copy="entity">${esc(t('paginas.botao.copiar'))}</button></dd>
        </div>
        <div class="pay-ref__row">
          <dt>${esc(t('paginas.pagar.mb.referencia'))}</dt>
          <dd><span data-pay-reference>—</span>
            <button type="button" class="pay-copy" data-copy="reference">${esc(t('paginas.botao.copiar'))}</button></dd>
        </div>
        <div class="pay-ref__row">
          <dt>${esc(t('paginas.pagar.mb.valor'))}</dt>
          <dd><span data-pay-amount-mb>—</span>
            <button type="button" class="pay-copy" data-copy="amount">${esc(t('paginas.botao.copiar'))}</button></dd>
        </div>
      </dl>
      <p>${t('paginas.pagar.mb.validade', { dias: tn('paginas.dias', dias), data: '<strong data-pay-expiry-date>—</strong>' })}</p>
      <p class="small muted">${esc(t('paginas.pagar.mb.depois'))}</p>
    </div>

    <!-- Pago. Não se manda ninguém para outro lado: o comprador acabou de
         fazer uma coisa e quer ver que resultou, não um redireccionamento. -->
    <div data-pay-done hidden>
      <h2>${esc(t('paginas.pagar.pago'))}</h2>
      <p>${aReferencia('data-pay-ref')}</p>
      <p>${esc(t('paginas.encomenda.confirmacao'))}</p>
      <p style="margin-block-start:2rem"><a class="btn" href="/lamps/">${esc(t('paginas.botao.voltarCandeeiros'))}</a></p>
    </div>

    <!-- Recusado ou expirado no MB WAY. Não é uma avaria e o texto não trata
         disto como se fosse: é alguém que carregou em «não» ou deixou passar. -->
    <div data-pay-failed hidden>
      <h2 data-pay-failed-title>${esc(t('paginas.pagar.expirou.titulo'))}</h2>
      <p data-pay-failed-text>${esc(t('paginas.pagar.expirou.texto'))}</p>
      <p style="margin-block-start:2rem">
        <a class="btn" href="/cart/">${esc(t('paginas.botao.voltarCesto'))}</a></p>
    </div>

    <div data-pay-unknown hidden>
      <p>${esc(t('paginas.encomenda.naoEncontrada'))}</p>
      <p>${esc(t('paginas.encomenda.escreva'))}</p>
    </div>

    <p class="small muted" style="margin-block-start:2.5rem">
      ${t('paginas.pagar.ifthenpay', { ifthenpay: `<a href="https://ifthenpay.com/" ${fora}>ifthenpay${noutroSeparador()}</a>` })}</p>
  </div>
</section>`;
}

/* CONFIRMAR A INSCRIÇÃO NAS NOVIDADES (src/lib/avisar.mjs; a API, src/avisos.js).
   A ligação do email traz o resumo e a senha (?h=…&t=…) e a página mostra um
   BOTÃO: os filtros de correio abrem as ligações dos emails para as
   verificar, e uma página que confirmasse ao abrir confirmava por quem nunca
   a viu. O shop.js (paginaDaLista) manda o toque ao Worker e tira a senha da
   morada. Não se indexa. */
export function emailPage() {
  return `
<section class="section">
  <div class="shell shell--narrow page-prose" style="text-align:center" data-lista>
    <h1>${esc(t('paginas.email.titulo'))}</h1>
    <div data-lista-entrar>
      <p class="lede">${esc(t('paginas.email.entrada'))}</p>
      <p style="margin-block-start:1.5rem"><button class="btn" type="button" data-lista-confirmar>${esc(t('paginas.email.confirmar'))}</button></p>
    </div>
    ${/* SAIR (o Renato, 26 out 2026: a página da Resend só fala inglês): a
        ligação «Sair da lista» das promoções vem aqui, com ?sair=<a ligação
        da Resend>, e o shop.js mostra este bloco em vez do de cima. Pede um
        toque, como o de confirmar: os filtros de correio abrem as ligações. */ ''}<div data-lista-sair hidden>
      <p class="lede">${esc(t('paginas.email.sairEntrada'))}</p>
      <p style="margin-block-start:1.5rem"><button class="btn" type="button" data-lista-sair-botao>${esc(t('paginas.email.sair'))}</button></p>
    </div>
    ${/* OS VALES (29 dez 2026): o «Deixar de receber vales» do email do vale
        para a próxima compra vem aqui com ?vales=<token>. */ ''}<div data-lista-vales hidden>
      <p class="lede">${esc(t('paginas.email.valesEntrada'))}</p>
      <p style="margin-block-start:1.5rem"><button class="btn" type="button" data-lista-vales-botao>${esc(t('paginas.email.valesSair'))}</button></p>
    </div>
    <p data-lista-nota role="status" hidden></p>
  </div>
</section>`;
}

export function orderCancelled() {
  return `
<section class="section">
  <div class="shell shell--narrow page-prose" style="text-align:center">
    <!-- «Nothing was charged» deixou de ser verdade sempre.
         Quem chegou aqui pode ter uma referência Multibanco emitida e ainda por
         pagar: nesse caso nada foi cobrado AINDA, que é outra coisa. O texto
         diz o que se sabe -- não avançámos -- sem jurar o que não se sabe. -->
    <h1>${esc(t('paginas.cancelada.titulo'))}</h1>
    <p class="lede">${esc(t('paginas.cancelada.entrada'))}</p>
    <p>${esc(t('paginas.cancelada.texto'))}</p>
    <p style="margin-block-start:2rem">
      <a class="btn" href="/cart/">${esc(t('paginas.botao.voltarCesto'))}</a>
      <a class="btn btn--ghost" href="/lamps/" style="margin-inline-start:.5rem">${esc(t('paginas.botao.continuarAVer'))}</a>
    </p>
  </div>
</section>`;
}

/* The reseller sign-in. It carries no data at all: the price list is fetched
   from the Worker with a signed session, and a visitor who is not a reseller
   sees a form and nothing else. Not in the sitemap and not indexed -- it is a
   door for a handful of businesses, not a page for search engines. */
export function resellers() {
  return `
<section class="section">
  <div class="shell shell--narrow page-prose resellers" data-resellers>
    <h1>${esc(t('paginas.revenda.titulo'))}</h1>

    <div data-rv-fora>
      <p class="lede">${esc(t('paginas.revenda.entrada'))}</p>

      <form class="rv-form" data-rv-pedir novalidate>
        <label class="field"><span>${esc(t('paginas.revenda.nif'))}</span>
          <input type="text" name="nif" inputmode="numeric" autocomplete="off" maxlength="11" required></label>
        <button class="btn" type="submit">${esc(t('paginas.revenda.pedirLigacao'))}</button>
      </form>
      <p class="rv-msg" data-rv-pedir-msg role="status" hidden></p>
      ${legal.frasePrivacidade('revenda')}

      <h2>${esc(t('paginas.revenda.outroDispositivo'))}</h2>
      <form class="rv-form" data-rv-codigo novalidate>
        <label class="field"><span>${esc(t('paginas.revenda.nif'))}</span>
          <input type="text" name="nif" inputmode="numeric" autocomplete="off" maxlength="11" required></label>
        <label class="field"><span>${esc(t('paginas.revenda.codigo'))}</span>
          <input type="text" name="codigo" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="12" required></label>
        <label class="check"><input type="checkbox" name="manter"><span>${esc(t('paginas.revenda.manter'))}</span></label>
        <button class="btn" type="submit">${esc(t('paginas.revenda.entrar'))}</button>
      </form>
      <p class="rv-msg" data-rv-codigo-msg role="status" hidden></p>

      <p class="small muted">${t('paginas.revenda.aindaNao')}</p>
    </div>

    <div data-rv-dentro hidden>
      <p class="lede">${t('paginas.revenda.ativos', { firma: '<strong data-rv-firma></strong>', nif: '<span data-rv-nif></span>' })}</p>
      <label class="check"><input type="checkbox" data-rv-manter><span>${esc(t('paginas.revenda.manter'))}</span></label>
      <p><button class="btn btn--ghost" type="button" data-rv-sair>${esc(t('paginas.revenda.sair'))}</button></p>

      ${/* AS ENCOMENDAS DELE (a dona, 26 nov 2026), pedidas ao Worker com a
          sessão: o HTML não leva nenhuma. O Worker guarda-as noventa dias. */ ''}<h2>${esc(t('paginas.revenda.encomendas'))}</h2>
      <p class="small muted">${esc(t('paginas.revenda.encomendasNota'))}</p>
      <div class="rv-encomendas" data-rv-encomendas aria-busy="true"></div>

      <h2>${esc(t('paginas.revenda.tabela'))}</h2>
      <p class="small muted">${esc(t('paginas.revenda.precos'))}
        ${esc(t('paginas.iva'))}
        <a href="/legal/terms/#resellers">${esc(t('paginas.revenda.condicoes'))}</a>.</p>
      <div class="rv-table-wrap">
        <table class="rv-table" data-rv-tabela>
          <thead><tr><th scope="col">${esc(t('paginas.revenda.peca'))}</th><th scope="col">${esc(t('paginas.revenda.pvp'))}</th><th scope="col">${esc(t('paginas.revenda.seuPreco'))}</th><th scope="col">${esc(t('paginas.revenda.emStock'))}</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </div>
  </div>
</section>
`;
}
