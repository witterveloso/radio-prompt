import { desenharCapa } from "./motor.js?v=agenda-1";

function criarElemento(tag, classe, texto) {
  const elemento = document.createElement(tag);
  if (classe) elemento.className = classe;
  if (texto) elemento.textContent = texto;
  return elemento;
}

function mostrarCapaGerada(arte, musica) {
  const canvas = criarElemento("canvas");
  canvas.width = canvas.height = 160;
  desenharCapa(canvas, musica.id, musica.genero);
  arte.replaceChildren(canvas);
}

function criarCartaoCapa(musica, indice, urlDe) {
  const titulo = musica.titulo || "Faixa sem título";
  const cartao = criarElemento("article", "capa-card");
  const arte = criarElemento("div", "capa-card-arte");
  arte.setAttribute("aria-hidden", "true");

  const info = criarElemento("div", "capa-card-info");
  const genero = criarElemento("p", "capa-card-genero", musica.genero || "Sem gênero");
  const status = criarElemento("p", "capa-card-status", musica.capa ? "Capa personalizada" : "Capa gerada");
  info.append(criarElemento("h3", "", titulo), genero, status);

  if (musica.capa) {
    const imagem = criarElemento("img");
    imagem.alt = "";
    imagem.loading = "lazy";
    imagem.addEventListener("error", () => {
      mostrarCapaGerada(arte, musica);
      status.textContent = "Capa personalizada indisponível";
    }, { once: true });
    imagem.src = urlDe(musica.capa);
    arte.append(imagem);
  } else {
    mostrarCapaGerada(arte, musica);
  }

  const editar = criarElemento("button", "btn fantasma capa-card-editar", "Editar capa");
  editar.type = "button";
  editar.dataset.capaIndice = indice;
  editar.setAttribute("aria-label", `Editar capa de ${titulo}`);
  cartao.append(arte, info, editar);
  return cartao;
}

export function renderizarMarca(config) {
  document.querySelector("#identidadeNome").textContent = config.nome || "Rádio Prompt";
  document.querySelector("#identidadeSlogan").textContent = config.slogan || "";
}

export function renderizarCapas(musicas, urlDe) {
  const personalizadas = musicas.filter((musica) => musica.capa).length;
  const geradas = musicas.length - personalizadas;
  const resumo = document.querySelector("#resumoCapas");
  resumo.textContent = `${personalizadas} ${personalizadas === 1 ? "personalizada" : "personalizadas"} · ${geradas} ${geradas === 1 ? "gerada" : "geradas"}`;

  const lista = document.querySelector("#listaCapas");
  const itens = musicas.map((musica, indice) => criarCartaoCapa(musica, indice, urlDe));
  if (!itens.length) itens.push(criarElemento("p", "capa-card-vazio", "Cadastre uma faixa para administrar a capa."));
  lista.replaceChildren(...itens);
}

export function configurarIdentidade(toast) {
  for (const botao of document.querySelectorAll("[data-copiar-cor]")) {
    botao.addEventListener("click", async () => {
      const cor = botao.dataset.copiarCor;
      try {
        await navigator.clipboard.writeText(cor);
        toast(`Cor ${cor} copiada.`);
      } catch {
        toast(`Não foi possível copiar. Use o código ${cor}.`);
      }
    });
  }
}
