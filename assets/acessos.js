// Visor de acessos da rádio no Estúdio. O servidor só devolve os totais para a conta do admin.
const URL_CONTADOR = "https://zwlvqrypqajfmzjzbfdj.supabase.co/rest/v1/rpc/radio_acessos";

export function iniciarAcessos(chave, lerToken) {
  const digitos = document.getElementById("contadorDigitos");
  const leitor = document.getElementById("contadorLeitor");
  const detalhe = document.getElementById("contadorHoje");

  function mostrar(total, doDia) {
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
    leitor.textContent = `${total.toLocaleString("pt-BR")} acessos à página da rádio`;
    detalhe.textContent = `${doDia.toLocaleString("pt-BR")} hoje`;
  }

  async function consultar() {
    try {
      const r = await fetch(URL_CONTADOR, {
        method: "POST",
        headers: { apikey: chave, Authorization: `Bearer ${lerToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ contar: false }),
      });
      if (r.status === 401) { // o login vale por 1 hora
        clearInterval(relogio);
        detalhe.textContent = "Saia e entre de novo para atualizar.";
        return;
      }
      if (!r.ok) throw new Error(r.status);
      const dados = await r.json();
      if (!dados) throw new Error("sem permissão");
      mostrar(Number(dados.total) || 0, Number(dados.hoje) || 0);
    } catch (e) {
      console.warn("Acessos indisponíveis", e);
      detalhe.textContent = "Não foi possível atualizar agora.";
    }
  }

  const relogio = setInterval(() => { if (!document.hidden) consultar(); }, 60 * 1000);
  consultar();
}
