import { desenharCapa } from "./motor.js?v=sem-repique-1";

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

/* visor de LED do rádio: redesenha as 17 barras da foto, em movimento */
export function animarVisor(canvas) {
  // medidas em pixels da foto original (1050 x 525), a partir do canto do visor
  const L = 209, A = 50, BARRAS = 17, NIVEIS = 14;
  const PARADO = [1, 4, 2, 7, 2, 3, 6, 13, 8, 5, 3, 8, 3, 2, 7, 4, 3];
  const niveis = PARADO.slice();
  const g = canvas.getContext("2d");
  const reduzido = matchMedia("(prefers-reduced-motion: reduce)");

  function desenhar() {
    const escala = devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * escala), h = Math.round(canvas.clientHeight * escala);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.setTransform(w / L, 0, 0, h / A, 0, 0);
    g.shadowBlur = 0;
    const fundo = g.createLinearGradient(0, 0, 0, A);
    fundo.addColorStop(0, "#020d18"); fundo.addColorStop(1, "#012733");
    g.fillStyle = fundo;
    g.fillRect(0, 0, L, A);
    g.shadowColor = "#00e5e5"; g.shadowBlur = 5 * (w / L);
    g.fillStyle = "#12e6e6";
    g.beginPath();
    niveis.forEach((n, i) => {
      for (let k = 0; k < Math.round(n); k++) g.rect(3.8 + i * 11.78, 44.4 - k * 3.08, 10, 2.3);
    });
    g.fill();
  }

  let ultimo = 0;
  function quadro(t) {
    if (reduzido.matches) { PARADO.forEach((n, i) => { niveis[i] = n; }); desenhar(); return; }
    if (t - ultimo > 55 && canvas.offsetParent) { // 18 quadros por segundo, só com a aba visível
      ultimo = t;
      const s = t / 1000;
      const batida = Math.pow(1 - ((s * 1.9) % 1), 2); // cerca de 114 bpm
      for (let i = 0; i < BARRAS; i++) {
        const onda = 0.5 + 0.28 * Math.sin(s * 3.1 + i * 0.9) + 0.22 * Math.sin(s * 5.3 - i * 1.7);
        const alvo = 1 + PARADO[i] * (0.25 + 0.75 * onda) + batida * (i < 9 ? 4 : 2) * Math.random() + Math.random() * 2;
        niveis[i] = Math.min(NIVEIS, alvo > niveis[i] ? alvo : Math.max(1, niveis[i] - 0.7)); // sobe rápido, desce devagar
      }
      desenhar();
    }
    requestAnimationFrame(quadro);
  }
  reduzido.addEventListener("change", () => requestAnimationFrame(quadro));
  requestAnimationFrame(quadro);
}
