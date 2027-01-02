/* Playlist do ouvinte: escolhe músicas, muda a ordem e guarda no próprio aparelho.
   Quem toca é o player.js; aqui ficam só a lista e a tela. */
import { escapar, formatarTempo, normalizarGenero } from "./motor.js?v=sorteio-1";
import { CORACAO, favoritas } from "./favoritas.js?v=2";
import { aoMudarEmOutraAba, guardarLista, lerLista } from "./guardado.js?v=1";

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
  let ids = lerLista(GUARDADA), apagada = null, atual = null, tocando = false, soFavoritas = false;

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
    guardarLista(GUARDADA, ids);
    if (texto) anuncio.textContent = texto;
    desenhar();
    mudou();
  }

  // nova ordem do que está na tela; as que estão fora do ar continuam guardadas, no fim
  const comForaDoAr = (ordem) => [...ordem, ...ids.filter((id) => !ordem.includes(id))];

  function desenharAcervo() {
    const termo = normalizarGenero(busca.value);
    const ordem = favoritas.ids(), favoritasNoAr = musicas().filter((m) => favoritas.tem(m.id));
    const lista = (soFavoritas ? favoritasNoAr : musicas())
      .filter((m) => !termo || normalizarGenero(`${m.titulo} ${m.artista || ""} ${m.genero || ""}`).includes(termo))
      .sort((a, b) => (soFavoritas ? ordem.indexOf(a.id) - ordem.indexOf(b.id)
        : a.titulo.localeCompare(b.titulo, "pt-BR", { sensitivity: "base" })));
    $("plTodas").setAttribute("aria-pressed", !soFavoritas);
    $("plFavoritas").setAttribute("aria-pressed", soFavoritas);
    $("plQuantas").textContent = favoritasNoAr.length || "";
    const faltam = favoritasNoAr.filter((m) => !ids.includes(m.id)).length;
    $("plJuntar").hidden = !soFavoritas || !faltam;
    acervo.replaceChildren(...lista.map((m) => {
      const dentro = ids.includes(m.id), curtida = favoritas.tem(m.id), li = document.createElement("li");
      li.innerHTML = `<button type="button" class="pl-escolha" data-id="${escapar(m.id)}" aria-pressed="${dentro}">
        <span class="c"></span><span class="t">${escapar(m.titulo)}<small>${escapar([m.artista, m.genero].filter(Boolean).join(" · ") || "Artista IA")}</small></span>
        <span class="g">${formatarTempo(m.duracao)}</span><span class="pl-marca">${svg(dentro ? "feito" : "mais")}</span></button>
        <button type="button" class="curtir" data-curtir="${escapar(m.id)}" aria-pressed="${curtida}" aria-label="Curtir ${escapar(m.titulo)}">${CORACAO}</button>`;
      li.querySelector(".c").replaceWith(capa(m));
      return li;
    }));
    if (!lista.length) {
      acervo.innerHTML = `<li class="vazio">${soFavoritas && !favoritasNoAr.length
        ? "Você ainda não curtiu nenhuma música. Toque no coração das que mais gostar." : "Nenhuma música com esse nome."}</li>`;
    }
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
    alterar(comForaDoAr(lista), `${porId().get(id).titulo} agora é a número ${j + 1}.`);
  }

  acervo.addEventListener("click", (e) => {
    const c = e.target.closest("button[data-curtir]");
    if (c) {
      const { curtir: id } = c.dataset, nome = porId().get(id)?.titulo || "", y = acervo.scrollTop;
      const i = [...acervo.querySelectorAll("[data-curtir]")].indexOf(c);
      anuncio.textContent = favoritas.alternar(id) ? `${nome} está nas suas favoritas.` : `${nome} saiu das suas favoritas.`;
      acervo.scrollTop = y;
      const botoes = [...acervo.querySelectorAll("[data-curtir]")];
      (botoes.find((x) => x.dataset.curtir === id) || botoes[Math.min(i, botoes.length - 1)] || $("plFavoritas")).focus({ preventScroll: true });
      return;
    }
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const id = b.dataset.id, nome = porId().get(id)?.titulo || "", tinha = ids.includes(id), rolagem = acervo.scrollTop;
    apagada = null;
    alterar(tinha ? ids.filter((x) => x !== id) : [...ids, id], tinha ? `${nome} saiu da sua playlist.` : `${nome} entrou na sua playlist.`);
    acervo.scrollTop = rolagem;
    [...acervo.querySelectorAll("button[data-id]")].find((x) => x.dataset.id === id)?.focus({ preventScroll: true });
  });
  busca.addEventListener("input", desenharAcervo);
  favoritas.aoMudar(desenharAcervo);
  const filtrar = (so) => { soFavoritas = so; acervo.scrollTop = 0; desenharAcervo(); };
  $("plTodas").addEventListener("click", () => filtrar(false));
  $("plFavoritas").addEventListener("click", () => filtrar(true));
  $("plJuntar").addEventListener("click", () => {
    const mapa = porId(), novas = favoritas.ids().filter((id) => mapa.has(id) && !ids.includes(id));
    apagada = null;
    alterar([...ids, ...novas], `${novas.length} ${novas.length === 1 ? "favorita entrou" : "favoritas entraram"} na sua playlist.`);
    $("plTocar").focus({ preventScroll: true });
  });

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
      if (novos.join("|") !== validos().join("|")) alterar(comForaDoAr(novos), "Ordem da playlist atualizada.");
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

  aoMudarEmOutraAba(GUARDADA, (novos) => { ids = novos; apagada = null; desenhar(); mudou(); });

  desenhar();
  return {
    ids: validos,
    incluir(id) { if (!ids.includes(id)) alterar([...ids, id], `${porId().get(id)?.titulo || "Música"} entrou na sua playlist.`); },
    atualizar: desenhar,
    marcar(id, noAr) { if (id === atual && noAr === tocando) return; atual = id; tocando = noAr; desenharMinha(); },
  };
}
