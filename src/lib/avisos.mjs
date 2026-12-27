/* OS AVISOS PRÓPRIOS DE UMA PEÇA DA CATHELIER (gpsr.warnings), lidos num sítio
 * só: a ficha (cathelier.mjs) e a página de cuidados (pages.mjs) mostram os
 * mesmos.
 *
 * O que a dona escreve no painel ganha sempre. Uma peça de Natal SEM aviso
 * nenhum leva o dos enfeites (Reg. (UE) 2023/988, art. 19.º: os avisos fazem
 * parte da oferta): a 22 dez 2026 faltava em 10 das 29, e uma peça nova criada
 * no painel nasce sem ele. */
import { t } from './i18n.mjs';

const deNatal = (p) => [p?.occasion, ...(p?.alsoIn ?? [])].includes('christmas');

export function avisosProprios(p) {
  const escritos = (p?.gpsr?.warnings ?? []).map((w) => String(w ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (escritos.length) return escritos;
  return deNatal(p) ? [t('cathelier.ficha.avisoNatal')] : [];
}
