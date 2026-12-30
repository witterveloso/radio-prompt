/* Conta os acessos da página, sem mostrar nada ao visitante: os números aparecem só no Estúdio (acessos.js).
   Guarda só a soma por dia e por cidade aproximada: nem IP nem dado de visitante.
   A chave é a "publishable" do Supabase, a mesma do login do Estúdio, feita para ficar no navegador. */
const SERVIDOR = "https://zwlvqrypqajfmzjzbfdj.supabase.co";
const CHAVE_PUBLICA = "sb_publishable_2wvPPLx1Ls8LOzoTtb6Nvg_8w8JESoe";
const ULTIMO = "radioPrompt.ultimoAcesso";
const INTERVALO = 30 * 60 * 1000; // recarregar a página em menos de 30 min não conta de novo

function acessoNovo() {
  if (!/(^|\.)radioprompt\.com\.br$/.test(location.hostname)) return false; // testes locais não contam
  try { return !(Date.now() - Number(localStorage.getItem(ULTIMO)) < INTERVALO); } catch { return true; }
}

async function contar() {
  try {
    const opcoes = (body) => ({ method: "POST", headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" }, body });
    let r = await fetch(`${SERVIDOR}/functions/v1/radio-acesso`, opcoes("{}")); // total e cidade
    if (!r.ok) r = await fetch(`${SERVIDOR}/rest/v1/rpc/radio_acessos`, opcoes('{"contar":true}')); // reserva: só o total
    if (!r.ok) throw new Error(r.status);
    try { localStorage.setItem(ULTIMO, String(Date.now())); } catch { /* sem armazenamento */ }
  } catch (e) {
    console.warn("Contador de acessos indisponível", e); // a rádio segue normal
  }
}

if (acessoNovo()) contar();
