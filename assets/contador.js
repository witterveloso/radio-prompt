/* Contador de acessos da página. Guarda só o total por dia: nenhum dado de visitante.
   A chave é a "publishable" do Supabase, a mesma do login do Estúdio, feita para ficar no navegador. */
const URL_CONTADOR = "https://zwlvqrypqajfmzjzbfdj.supabase.co/rest/v1/rpc/radio_acessos";
const CHAVE_PUBLICA = "sb_publishable_2wvPPLx1Ls8LOzoTtb6Nvg_8w8JESoe";
const ULTIMO = "radioPrompt.ultimoAcesso";
const INTERVALO = 30 * 60 * 1000; // recarregar a página em menos de 30 min não conta de novo

const caixa = document.getElementById("contador");
const digitos = document.getElementById("contadorDigitos");
const hoje = document.getElementById("contadorHoje");

function acessoNovo() {
  if (!/(^|\.)radioprompt\.com\.br$/.test(location.hostname)) return false; // testes locais não contam
  try { return !(Date.now() - Number(localStorage.getItem(ULTIMO)) < INTERVALO); } catch { return true; }
}

function mostrar({ total, hoje: doDia }) {
  const texto = String(total).padStart(6, "0");
  if (digitos.dataset.valor !== texto) {
    digitos.dataset.valor = texto;
    digitos.replaceChildren(...[...texto].map((n, i) => {
      const d = document.createElement("span");
      d.textContent = n;
      d.style.setProperty("--i", i);
      return d;
    }));
  }
  document.getElementById("contadorLeitor").textContent = `${total.toLocaleString("pt-BR")} acessos à página`;
  hoje.textContent = `${doDia.toLocaleString("pt-BR")} hoje`;
  caixa.hidden = false;
}

async function consultar(contar) {
  try {
    const r = await fetch(URL_CONTADOR, {
      method: "POST",
      headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" },
      body: JSON.stringify({ contar }),
    });
    if (!r.ok) throw new Error(r.status);
    const dados = await r.json();
    if (contar) try { localStorage.setItem(ULTIMO, String(Date.now())); } catch { /* sem armazenamento */ }
    mostrar({ total: Number(dados.total) || 0, hoje: Number(dados.hoje) || 0 });
  } catch (e) {
    console.warn("Contador de acessos indisponível", e); // a rádio segue normal, sem o contador
  }
}

consultar(acessoNovo());
setInterval(() => { if (!document.hidden) consultar(false); }, 60 * 1000);
