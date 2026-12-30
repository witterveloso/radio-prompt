/* Playlist do ouvinte: escolhe músicas, muda a ordem e guarda no próprio aparelho.
   Quem toca é o player.js; aqui ficam só a lista e a tela. */
import { escapar, formatarTempo, normalizarGenero } from "./motor.js?v=sem-repique-1";

const GUARDADA = "radioPrompt.playlist";
const ICONE = {
  mais: '<path d="M12 5v14M5 12h14"/>',
  feito: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  sobe: '<path d="M6 14.5l6-6 6 6"/>',
  desce: '<path d="M6 9.5l6 6 6-6"/>',
  tira: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  arrasta: '<path d="M5 9h14M5 15h14"/>',
};
const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONE[n]}</svg>`;

export function configurarPlaylist({ musicas, miniCapa, tocar, mudou }) {
  const $ = (id) => document.getElementById(id);
  const acervo = $("plAcervo"), minha = $("plMinha"), busca = $("plBusca"), anuncio = $("plAnuncio");
  const capas = new Map();
  let ids = [], apagada = null, atual = null, tocando = false;

  try { const g = JSON.parse(localStorage.getItem(GUARDADA)); if (Array.isArray(g)) ids = [...new Set(g.map(String))]; } catch { /* sem armazenamento */ }

  const porId = () => new Map(musicas().map((m) => [m.id, m]));
  // músicas tiradas do ar pelo Estúdio somem da lista, mas voltam se forem reativadas
  const validos = () => { const mapa = porId(); return ids.filter((id) => mapa.has(id)); };

  function capa(m) {
    if (m.capa) return Object.assign(new Image(), { src: m.capa, alt: "", width: 34, height: 34 });
    if (!capas.has(m.id)) capas.set(m.id, miniCapa(m).toDataURL("image/webp", 0.8));
    return Object.assign(new Image(), { src: capas.get(m.id), alt: "", width: 34, height: 34 });
  }

  function alterar(novos, texto) {
    ids = novos;
    try { localStorage.setItem(GUARDADA, JSON.stringify(ids)); } catch { /* vale só nesta visita */ }
    if (texto) anuncio.textContent = texto;
    desenhar();
    mudou();
  }

  function desenharAcervo() {
    const termo = normalizarGenero(busca.value);
    const lista = musicas()
      .filter((m) => !termo || normalizarGenero(`${m.titulo} ${m.artista || ""} ${m.genero || ""}`).includes(termo))
      .sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR", { sensitivity: "base" }));
    acervo.replaceChildren(...lista.map((m) => {
      const dentro = ids.includes(m.id), li = document.createElement("li");
      li.innerHTML = `<button type="button" class="pl-escolha" data-id="${escapar(m.id)}" aria-pressed="${dentro}">
        <span class="c"></span><span class="t">${escapar(m.titulo)}<small>${escapar([m.artista, m.genero].filter(Boolean).join(" · ") || "Artista IA")}</small></span>
        <span class="g">${formatarTempo(m.duracao)}</span><span class="pl-marca">${svg(dentro ? "feito" : "mais")}</span></button>`;
      li.querySelector(".c").replaceWith(capa(m));
      return li;
    }));
    if (!lista.length) acervo.innerHTML = '<li class="vazio">Nenhuma música com esse nome.</li>';
  }

  function desenharMinha() {
    const mapa = porId(), lista = validos();
    minha.replaceChildren(...lista.map((id, i) => {
      const m = mapa.get(id), li = document.createElement("li"), nome = escapar(m.titulo);
      li.dataset.id = id;
      if (id === atual) { li.className = "atual"; li.setAttribute("aria-current", "true"); }
      li.innerHTML = `<span class="pl-alca" title="Arraste para mudar a ordem" aria-hidden="true">${svg("arrasta")}</span>
        <button type="button" class="pl-tocar" data-acao="tocar" aria-label="Tocar a partir de ${nome}"><span class="c"></span>
          <span class="t">${nome}<small>${id === atual ? (tocando ? "Tocando agora" : "Pausada") : formatarTempo(m.duracao)}</small></span></button>
        <span class="pl-acoes">
          <button type="button" data-acao="sobe" aria-label="Subir ${nome}" ${i === 0 ? "disabled" : ""}>${svg("sobe")}</button>
          <button type="button" data-acao="desce" aria-label="Descer ${nome}" ${i === lista.length - 1 ? "disabled" : ""}>${svg("desce")}</button>
          <button type="button" data-acao="tira" aria-label="Tirar ${nome} da playlist">${svg("tira")}</button>
        </span>`;
      li.querySelector(".c").replaceWith(capa(m));
      return li;
    }));
    const total = lista.reduce((s, id) => s + Number(mapa.get(id).duracao), 0);
    const min = Math.max(1, Math.round(total / 60));
    $("plVazia").hidden = lista.length > 0;
    $("plResumo").textContent = lista.length
      ? `${lista.length} ${lista.length === 1 ? "música" : "músicas"}, ${min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : `${min} min`}` : "";
    $("plTocar").disabled = !lista.length;
    $("plTocar").querySelector("span").textContent = atual ? "Tocar do começo" : "Tocar minha playlist";
    const limpar = $("plLimpar");
    limpar.hidden = !lista.length && !apagada;
    limpar.textContent = lista.length ? "Esvaziar" : "Desfazer";
  }

  function desenhar() { desenharAcervo(); desenharMinha(); }

  function mover(id, passo) {
    const lista = validos(), i = lista.indexOf(id), j = i + passo;
    if (i < 0 || j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    alterar(lista, `${porId().get(id).titulo} agora é a número ${j + 1}.`);
  }

  acervo.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const id = b.dataset.id, nome = porId().get(id)?.titulo || "", tinha = ids.includes(id), rolagem = acervo.scrollTop;
    apagada = null;
    alterar(tinha ? ids.filter((x) => x !== id) : [...ids, id], tinha ? `${nome} saiu da sua playlist.` : `${nome} entrou na sua playlist.`);
    acervo.scrollTop = rolagem;
    [...acervo.querySelectorAll("button")].find((x) => x.dataset.id === id)?.focus({ preventScroll: true });
  });
  busca.addEventListener("input", desenharAcervo);

  minha.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-acao]"), li = b?.closest("li");
    if (!li) return;
    const { id } = li.dataset, { acao } = b.dataset;
    if (acao === "tocar") { tocar(id); return; }
    const i = validos().indexOf(id);
    if (acao === "tira") alterar(ids.filter((x) => x !== id), `${porId().get(id).titulo} saiu da sua playlist.`);
    else mover(id, acao === "sobe" ? -1 : 1);
    // devolve o foco para quem usa teclado
    const linha = acao === "tira" ? minha.children[Math.min(i, minha.children.length - 1)] : [...minha.children].find((x) => x.dataset.id === id);
    (linha?.querySelector(`[data-acao="${acao}"]:not(:disabled)`) || linha?.querySelector("[data-acao=tocar]") || busca).focus({ preventScroll: true });
  });

  /* arrastar pela alça, com mouse ou dedo */
  minha.addEventListener("pointerdown", (e) => {
    const li = e.target.closest(".pl-alca")?.closest("li");
    if (!li || e.button > 0) return;
    e.preventDefault();
    li.classList.add("arrastando");
    const andar = (ev) => {
      const caixa = minha.getBoundingClientRect();
      if (ev.clientY < caixa.top + 36) minha.scrollTop -= 9;
      else if (ev.clientY > caixa.bottom - 36) minha.scrollTop += 9;
      const outros = [...minha.children].filter((x) => x !== li);
      const depois = outros.find((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if (depois ? li.nextElementSibling !== depois : li !== minha.lastElementChild) minha.insertBefore(li, depois || null);
    };
    const soltar = () => {
      window.removeEventListener("pointermove", andar);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      li.classList.remove("arrastando");
      const novos = [...minha.children].map((x) => x.dataset.id);
      if (novos.join("|") !== validos().join("|")) alterar(novos, "Ordem da playlist atualizada.");
    };
    window.addEventListener("pointermove", andar);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  });

  $("plTocar").addEventListener("click", () => tocar(validos()[0]));
  $("plLimpar").addEventListener("click", () => {
    if (validos().length) { apagada = ids; alterar([], "Playlist esvaziada."); }
    else if (apagada) { const volta = apagada; apagada = null; alterar(volta, "Playlist recuperada."); }
  });

  desenhar();
  return {
    ids: validos,
    atualizar: desenhar,
    marcar(id, noAr) { if (id === atual && noAr === tocando) return; atual = id; tocando = noAr; desenharMinha(); },
  };
}
