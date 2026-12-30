// Visor de acessos da rádio no Estúdio. O servidor só devolve os totais para a conta do admin.
const URL_CONTADOR = "https://zwlvqrypqajfmzjzbfdj.supabase.co/rest/v1/rpc/radio_acessos";

const UF = { "acre": "AC", "alagoas": "AL", "amapa": "AP", "amazonas": "AM", "bahia": "BA", "ceara": "CE", "distrito federal": "DF", "federal district": "DF", "espirito santo": "ES", "goias": "GO", "maranhao": "MA", "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", "para": "PA", "paraiba": "PB", "parana": "PR", "pernambuco": "PE", "piaui": "PI", "rio de janeiro": "RJ", "rio grande do norte": "RN", "rio grande do sul": "RS", "rondonia": "RO", "roraima": "RR", "santa catarina": "SC", "sao paulo": "SP", "sergipe": "SE", "tocantins": "TO" };
const semAcento = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function nomePais(sigla) {
  try { return new Intl.DisplayNames("pt-BR", { type: "region" }).of(sigla); } catch { return sigla; }
}

// "Jundiaí, SP" no Brasil; "Lisboa, Portugal" fora; sem cidade, o estado ou só o país
function nomeLocal({ cidade, estado, pais }) {
  const regiao = pais === "BR" ? UF[semAcento(estado)] ?? estado : nomePais(pais);
  if (cidade) return [cidade, regiao].filter(Boolean).join(", ");
  return `${estado || nomePais(pais)} (cidade não identificada)`;
}

export function iniciarAcessos(chave, lerToken) {
  const digitos = document.getElementById("contadorDigitos");
  const leitor = document.getElementById("contadorLeitor");
  const detalhe = document.getElementById("contadorHoje");

  const lista = document.getElementById("acessosCidades");
  const semCidade = document.getElementById("acessosSemCidade");
  const numero = (n) => n.toLocaleString("pt-BR");

  function mostrarCidades(cidades, total) {
    const maior = Math.max(1, ...cidades.map((c) => Number(c.total)));
    lista.replaceChildren(...cidades.map((c) => {
      const tr = document.createElement("tr");
      const nome = document.createElement("th");
      nome.scope = "row";
      nome.textContent = nomeLocal(c);
      nome.style.setProperty("--parte", `${(100 * c.total) / maior}%`);
      const celulas = [c.hoje, c.total].map((n) => {
        const td = document.createElement("td");
        td.textContent = numero(Number(n));
        return td;
      });
      tr.append(nome, ...celulas);
      return tr;
    }));
    const falta = total - cidades.reduce((s, c) => s + Number(c.total), 0);
    document.getElementById("acessosTabela").hidden = !cidades.length;
    semCidade.textContent = !cidades.length
      ? "As cidades aparecem aqui a partir dos próximos acessos."
      : falta > 0 ? `${numero(falta)} ${falta === 1 ? "acesso" : "acessos"} sem local registrado.` : "";
  }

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
      mostrarCidades(dados.cidades ?? [], Number(dados.total) || 0);
    } catch (e) {
      console.warn("Acessos indisponíveis", e);
      detalhe.textContent = "Não foi possível atualizar agora.";
    }
  }

  let titulos = null;
  async function consultarCurtidas() {
    const avisoCurtidas = document.getElementById("curtidasAviso");
    try {
      titulos ??= new Map((await (await fetch("data/musicas.json", { cache: "no-store" })).json()).map((m) => [m.id, m.titulo]));
      const r = await fetch(URL_CONTADOR.replace("radio_acessos", "radio_curtidas"), {
        method: "POST",
        headers: { apikey: chave, Authorization: `Bearer ${lerToken()}`, "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error(r.status);
      const curtidas = ((await r.json()) ?? []).filter((c) => titulos.has(c.musica));
      document.getElementById("curtidasLista").replaceChildren(...curtidas.map((c) => {
        const tr = document.createElement("tr"), nome = document.createElement("th"), td = document.createElement("td");
        nome.scope = "row";
        nome.textContent = titulos.get(c.musica);
        nome.style.setProperty("--parte", `${(100 * c.total) / curtidas[0].total}%`);
        td.textContent = numero(Number(c.total));
        tr.append(nome, td);
        return tr;
      }));
      document.getElementById("curtidasTabela").hidden = !curtidas.length;
      avisoCurtidas.textContent = curtidas.length ? "" : "As músicas aparecem aqui quando os ouvintes começarem a curtir.";
    } catch (e) {
      console.warn("Curtidas indisponíveis", e);
      avisoCurtidas.textContent = "Não foi possível atualizar as curtidas agora.";
    }
  }

  const relogio = setInterval(() => { if (!document.hidden) { consultar(); consultarCurtidas(); } }, 60 * 1000);
  consultar();
  consultarCurtidas();
}
