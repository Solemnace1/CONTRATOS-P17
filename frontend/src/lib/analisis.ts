// Traduce al inglés los textos que genera el analizador por reglas (resúmenes, riesgos y
// evidencia de reglas). Son plantillas fijas; lo que no coincide (texto de la IA, títulos)
// se deja tal cual. El texto de los contratos nunca se traduce.
import { idioma } from "@/lib/idioma";

const P: [RegExp, string][] = [
  [/^Prohíbe trabajar o hacer negocios con la competencia\. En un contrato de trabajo esta prohibición suele ser inválida porque limita la libertad de trabajo \(art\. 5 constitucional\)\.$/, "Bars working or doing business with competitors. In an employment contract this restriction is usually invalid because it limits the freedom to work (art. 5 of the Mexican Constitution)."],
  [/^Prohíbe trabajar o hacer negocios con la competencia\.$/, "Bars working or doing business with competitors."],
  [/^Se renueva sola y no fija un plazo para avisar que no se quiere renovar\. Pide al menos 30 días de aviso\.$/, "It renews by itself and sets no deadline to opt out. Ask for at least 30 days' notice."],
  [/^Se renueva sola si nadie avisa con (\d+) días de anticipación: es poco tiempo y es fácil que se pase\. Pide al menos 30 días o anota la fecha\.$/, "It renews by itself unless someone gives $1 days' notice: that's short and easy to miss. Ask for at least 30 days or note the date."],
  [/^Se renueva automáticamente salvo aviso con (\d+) días de anticipación\. Anota la fecha para no quedar atado otro periodo\.$/, "It renews automatically unless notice is given $1 days ahead. Note the date so you aren't bound for another term."],
  [/^Cobra una penalización por cada día de retraso, sin tope\. El monto puede crecer sin límite\.$/, "It charges a penalty for every day of delay, with no cap. The amount can grow without limit."],
  [/^La penalización es del ([\d.,]+) %, un monto alto\. Revisa si es proporcional al daño real\.$/, "The penalty is $1%, a high amount. Check whether it's proportional to the actual harm."],
  [/^Hay una penalización por incumplimiento\. Verifica el monto y a quién se le aplica\.$/, "There's a penalty for breach. Check the amount and who it applies to."],
  [/^Intereses moratorios del ([\d.,]+) % mensual: muy por encima de lo usual y podrían considerarse usura\.$/, "Late-payment interest of $1% per month: far above the norm and could be considered usury."],
  [/^Una de las partes asume responsabilidad sin límite o renuncia a reclamar\. Conviene ponerle tope\.$/, "One party takes on unlimited liability or waives its claims. It's worth adding a cap."],
  [/^Solo una de las partes puede terminar el contrato en cualquier momento\. Revisa si tu cliente también puede\.$/, "Only one party can terminate at any time. Check whether your client can too."],
  [/^Da solo (\d+) día\(s\) para cumplir o responder\. Es un plazo muy corto en la práctica\.$/, "It gives only $1 day(s) to comply or respond. That's very short in practice."],
  [/^La confidencialidad no tiene fecha de fin\. Es común, pero confirma que tu cliente pueda cumplirla\.$/, "The confidentiality has no end date. It's common, but confirm your client can comply."],
  [/^Fija los tribunales que resolverán un conflicto\. Revisa que no le quede lejos a tu cliente\.$/, "Sets which courts will resolve disputes. Check that they aren't far from your client."],
  [/^Pago de (.+?); vence a los (\d+) días\.$/, "Payment of $1; due in $2 days."],
  [/^Pago de (.+?)\.$/, "Payment of $1."],
  [/^Vigencia de (\d+) meses\.$/, "Term of $1 months."],
  [/^Penalización del ([\d.,]+) % por incumplimiento\.$/, "Penalty of $1% for breach."],
  [/^Penalización de (.+) por incumplimiento\.$/, "Penalty of $1 for breach."],
  [/^Se renueva automáticamente salvo aviso con (\d+) días de anticipación\.$/, "Renews automatically unless notice is given $1 days ahead."],
  [/^Se renueva automáticamente sin plazo de aviso claro\.$/, "Renews automatically with no clear notice period."],
  [/^Prohíbe trabajar para la competencia o en actividades similares\.$/, "Bars working for competitors or in similar activities."],
  [/^Obliga a guardar en secreto la información del otro sin fecha de fin\.$/, "Requires keeping the other party's information secret with no end date."],
  [/^Obliga a guardar en secreto la información del otro\.$/, "Requires keeping the other party's information secret."],
  [/^Esta regla se escribe en lenguaje natural: la revisa la IA o el abogado\.$/, "This rule is written in natural language: the AI or the lawyer checks it."],
  [/^Regla en lenguaje natural: en la demo no hay IA; con la API de Claude se revisa automáticamente\.$/, "Natural-language rule: the demo has no AI; with the Claude API it's checked automatically."],
  [/^La regla no aplica a este tipo de contrato\.$/, "The rule doesn't apply to this contract type."],
  [/^Se encontró en la cláusula (\d+) \((.*)\)\.$/, "Found in clause $1 ($2)."],
  [/^El contrato no tiene una cláusula de este tipo\.$/, "The contract has no clause of this type."],
  [/^La cláusula (\d+) \((.*)\) contiene lo que la regla prohíbe\.$/, "Clause $1 ($2) contains what the rule prohibits."],
  [/^El contrato no contiene cláusulas de este tipo\.$/, "The contract contains no clauses of this type."],
  [/^El contrato no tiene penalizaciones\.$/, "The contract has no penalties."],
  [/^La cláusula (\d+) cobra un porcentaje por cada día, sin tope\.$/, "Clause $1 charges a percentage per day, with no cap."],
  [/^La cláusula (\d+) fija ([\d.,]+) %, más del ([\d.,]+) % permitido\.$/, "Clause $1 sets $2%, more than the $3% allowed."],
  [/^Ninguna penalización expresada en porcentaje supera el ([\d.,]+) %\.$/, "No percentage penalty exceeds $1%."],
  [/^El contrato no se renueva automáticamente\.$/, "The contract doesn't renew automatically."],
  [/^La cláusula (\d+) no fija un plazo de aviso para evitar la renovación\.$/, "Clause $1 sets no notice period to avoid renewal."],
  [/^La cláusula (\d+) da (\d+) días de aviso; la regla pide ([\d.,]+)\.$/, "Clause $1 gives $2 days' notice; the rule requires $3."],
  [/^La cláusula (\d+) da (\d+) días de aviso\.$/, "Clause $1 gives $2 days' notice."],
  [/^El patrón de la regla no es válido\.$/, "The rule's pattern isn't valid."],
  [/^No se encontró el texto requerido en ninguna cláusula\.$/, "The required text wasn't found in any clause."],
];

/** Devuelve el texto en inglés si la interfaz está en inglés y el texto es una plantilla conocida. */
export function analisis(texto: string | null | undefined): string {
  if (!texto) return texto ?? "";
  if (idioma() !== "en") return texto;
  for (const [re, en] of P) if (re.test(texto)) return texto.replace(re, en);
  return texto;
}
