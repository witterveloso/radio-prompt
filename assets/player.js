import {
  carregarDados, Programacao, desenharCapa, paletaDe, formatarTempo, segParaHora,
  escapar, DIA, vinhetaLonga,
} from "./motor.js?v=sorteio-1";
import { configurarPlaylist } from "./playlist.js?v=destaque-1";
import { configurarDestaque } from "./destaque.js?v=1";
import { favoritas } from "./favoritas.js?v=2";

const $ = (id) => document.getElementById(id);
const audio = $("audio");
const el = {
  play: $("botaoPlay"), playTxt: document.querySelector(".botao-play-texto"),
  titulo: $("faixaTitulo"), artista: $("faixaArtista"), genero: $("faixaGenero"),
  bloco: $("blocoNome"), blocoHora: $("blocoHora"), selo: $("seloTipo"),
  capa: $("capa"), capaImg: $("capaImg"), modelo: $("faixaModelo"), prompt: $("promptTexto"),
  fill: $("progressoFill"), decorrido: $("tempoDecorrido"), total: $("tempoTotal"),
  relogio: $("relogio"), proximas: $("listaProximas"), anteriores: $("listaAnteriores"),
  linha: $("linha24h"), agora: $("linhaAgora"), blocos: $("listaBlocos"), espectro: $("espectro"),
  indicador: $("indicadorNoAr"), statusTransmissao: $("statusTransmissao"),
};

let prog, dados;
let tocando = false;
let chaveTela = null;      // item mostrado na tela
let dadosPendentes = null; // atualização da grade aguardando a troca de faixa
let analisador = null, ctxAudio = null;
let transmissaoAtiva;
let playlist = null;       // tela e lista do ouvinte (playlist.js)
let destaque = null;       // card do artista em destaque (destaque.js)
let minhaVez = null;       // tocando a playlist: { id, indice, falhas, vinheta } ou uma música só: { id, avulsa }
let ouvidas = 0;           // músicas da playlist desde a última vinheta
let vezDaVinheta = Math.floor(Math.random() * 1000); // cada visita começa por uma vinheta diferente

const chave = (a) => `${a.data}#${a.indice}`;

function aviso(txt) {
  const d = document.createElement("div");
  d.className = "aviso"; d.textContent = txt;
  d.setAttribute("role", "status");
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
}

/* ---------- interface da faixa ---------- */
function descreverItem(item) {
  const ref = item.ref;
  const nomeRadio = prog.config.nome || "Rádio Prompt";
  if (ref._episodio) {
    return { titulo: ref.titulo || "Episódio", artista: ref.artista || nomeRadio, tipo: "Episódio" };
  }
  if (item.tipo === "musica") {
    return { titulo: ref.titulo, artista: ref.artista || "Artista IA", tipo: "Música gerada por IA" };
  }
  return { titulo: ref.nome || "Vinheta", artista: nomeRadio, tipo: "Vinheta" };
}

function mostrarCapa(ref, genero) {
  if (ref.capa) {
    el.capaImg.src = ref.capa; el.capaImg.hidden = false;
  } else {
    el.capaImg.hidden = true;
    desenharCapa(el.capa, ref.id, genero);
  }
}

function mostrarItem(a) {
  if (minhaVez) return mostrarDaPlaylist();
  const { item, bloco } = a;
  const ref = item.ref;
  const { titulo, artista, tipo } = descreverItem(item);
  const ehMusica = item.tipo === "musica" && !ref._episodio;
  el.bloco.textContent = bloco.nome;
  el.blocoHora.textContent = bloco._livre ? "" : `${segParaHora(bloco._ini)} às ${segParaHora(bloco._fim)}`;
  el.titulo.textContent = titulo;
  el.artista.textContent = artista;
  el.genero.hidden = !ehMusica || !ref.genero;
  el.genero.textContent = ref.genero || "";
  el.selo.textContent = tipo;
  el.modelo.textContent = ehMusica ? (ref.modelo || "IA") : tipo;
  mostrarCurtir(ehMusica ? ref : null);
  mostrarCapa(ref, ehMusica ? ref.genero : "house");
  if (ehMusica) el.prompt.textContent = ref.prompt || "Prompt não informado para esta faixa.";
  else if (ref._episodio) el.prompt.textContent = ref.descricao || "Episódio da programação da rádio.";
  else el.prompt.textContent = prog.config.slogan || "Você está ouvindo a Rádio Prompt.";
  document.title = tocando
    ? `▶ ${el.titulo.textContent} · ${prog.config.nome || "Rádio Prompt"}`
    : `${prog.config.nome || "Rádio Prompt"} · música criada por IA, 24 horas no ar`;
  atualizarMediaSession(a);
  renderizarListas();
  renderizarGrade(a);
}

/* coração do player: vale para a música que está na tela */
let naTela = null;
function mostrarCurtir(ref) {
  naTela = ref || null;
  const b = $("botaoCurtir");
  b.hidden = !naTela;
  if (!naTela) return;
  const curtida = favoritas.tem(naTela.id);
  b.setAttribute("aria-pressed", curtida);
  b.setAttribute("aria-label", `Curtir ${naTela.titulo}`);
  b.title = curtida ? "Tirar das favoritas" : "Curtir esta música";
}

/* capa cadastrada quando existir; sem ela (ou se o arquivo falhar), a capa gerada */
function capaDaLista(ref) {
  if (!ref.capa) return miniCapa(ref);
  const img = Object.assign(new Image(), { alt: "", width: 88, height: 88, loading: "lazy" });
  img.onerror = () => img.replaceWith(miniCapa(ref));
  img.src = ref.capa;
  return img;
}

function miniCapa(ref) {
  const c = document.createElement("canvas");
  c.width = c.height = 88;
  desenharCapa(c, ref.id, ref.genero);
  return c;
}

function linhaLista(x) {
  const li = document.createElement("li");
  const { titulo, artista, tipo } = descreverItem(x);
  li.innerHTML = `<span class="hora">${segParaHora(x.inicio)}</span><span class="c"></span>
    <span class="t">${escapar(titulo)}<small>${escapar(artista)}</small></span>
    <span class="g">${escapar(x.ref._episodio ? tipo : x.ref.genero || "")}</span>`;
  li.querySelector(".c").replaceWith(capaDaLista(x.ref));
  return li;
}

function renderizarListas() {
  $("tituloProximas").textContent = minhaVez && !minhaVez.avulsa ? "A seguir na sua playlist" : "A seguir";
  const base = tocandoAoVivo() || undefined;
  const ant = prog.anteriores(5, base);
  if (minhaVez) {
    const resto = restoDaPlaylist().slice(0, 4).map((ref) => {
      const li = linhaLista({ tipo: "musica", ref, inicio: 0 });
      li.querySelector(".hora").textContent = formatarTempo(ref.duracao);
      return li;
    });
    el.proximas.replaceChildren(...resto, Object.assign(document.createElement("li"), { className: "vazio", textContent: `Quando a ${minhaVez.avulsa ? "música" : "playlist"} acabar, a rádio volta ao vivo.` }));
    return renderizarAnteriores(ant);
  }
  const prox = prog.proximas(4, base);
  el.proximas.replaceChildren(...(prox.length ? prox.map(linhaLista) : [Object.assign(document.createElement("li"), { className: "vazio", textContent: "A programação aparece aqui." })]));
  renderizarAnteriores(ant);
}

function renderizarAnteriores(ant) {
  el.anteriores.replaceChildren(...(ant.length ? ant.map(linhaLista) : [Object.assign(document.createElement("li"), { className: "vazio", textContent: "Você acabou de chegar. Fique por aqui." })]));
}

function renderizarGrade(a) {
  // só os blocos de hoje, já resolvidos por dia da semana
  const trechos = prog.trechosDoDia(a?.data || prog.partesNoFuso(prog.agoraMs()).data);
  const blocos = [...new Map(trechos.filter((x) => !x.bloco._livre).map((x) => [x.bloco.id, x.bloco])).values()];
  el.linha.querySelectorAll(".seg").forEach((s) => s.remove());
  trechos.forEach(({ bloco: b, ini, fim }) => {
    const s = document.createElement("div");
    s.className = "seg";
    s.style.width = `${((fim - ini) / DIA) * 100}%`;
    const [, c1, c2] = paletaDe((b.generos || [])[0], b.id);
    s.style.background = `linear-gradient(90deg, ${c1}55, ${c2}55)`;
    s.title = `${b.nome} (${segParaHora(ini)} às ${fim === DIA ? "24:00" : segParaHora(fim)})`;
    el.linha.insertBefore(s, el.agora);
  });
  el.blocos.innerHTML = blocos.map((b) => `
    <li class="${a && a.bloco.id === b.id ? "atual" : ""}">
      <span class="h">${escapar(b.inicio)} às ${escapar(b.fim)}</span>
      <h3>${escapar(b.nome)}</h3>
      <p>${escapar(b.descricao || "")}</p>
      <div class="gs">${(b.generos || []).map((g) => `<span class="tag">${escapar(g)}</span>`).join("")}</div>
    </li>`).join("") || `<li><h3>Programação livre</h3><p>Todas as músicas em rotação aleatória.</p></li>`;
}

/* ---------- áudio ---------- */
// No celular o áudio toca direto pelo <audio>: passar pelo Web Audio deixa o som mudo
// (botão de silencioso do iPhone, contexto suspenso, tela bloqueada).
const ehCelular = matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function prepararAnalisador() {
  if (ctxAudio || ehCelular || !audio.crossOrigin) return;
  try {
    ctxAudio = new (window.AudioContext || window.webkitAudioContext)();
    const fonte = ctxAudio.createMediaElementSource(audio);
    analisador = ctxAudio.createAnalyser();
    analisador.fftSize = 128;
    fonte.connect(analisador);
    analisador.connect(ctxAudio.destination);
  } catch (e) {
    console.warn("Visualizador indisponível", e);
  }
}

/* Quem manda na troca de faixa é o fim do áudio, não o relógio: cada faixa toca da primeira à última batida.
   O relógio só escolhe o ponto de entrada de quem aperta o play. A pequena diferença que se acumula
   é desfeita pulando uma música inteira, nunca cortando um pedaço. */
const DESDE_O_COMECO = 20;  // até este ponto (s), quem aperta o play ouve a faixa desde o começo
const ATRASO_MAXIMO = 600;  // passou disso (computador dormiu, por exemplo), volta para a faixa do relógio
let vez = null;       // faixa ao vivo que está no áudio: { item, data, indice, bloco }
let adiantada = null; // próxima faixa já baixada: { arquivo, url }

const vezDe = (item) => ({ item, data: item.data, indice: prog.linhaDoDia(item.data).indexOf(item), bloco: prog.blocoEm(item.inicio, item.data) });
const tocandoAoVivo = () => (tocando && !minhaVez ? vez : null);

/* segundos que o relógio da rádio já passou do fim previsto de uma faixa (negativo: ainda não chegou lá) */
function atrasoDe(item) {
  const { data, seg } = prog.partesNoFuso(prog.agoraMs());
  return ((Date.parse(data) - Date.parse(item.data)) / 1000) + seg - item.fim;
}

/* a que vem depois na grade, mesmo que a grade tenha sido atualizada no meio da faixa */
function seguinteNaGrade(item) {
  const linha = prog.linhaDoDia(item.data), i = linha.indexOf(item);
  if (i >= 0) return prog.sequencia(item.data, i, 1)[0];
  return linha.find((x) => x.inicio >= item.fim - 1) || prog.sequencia(item.data, linha.length - 1, 1)[0];
}

function proximaFaixa(atual) {
  let x = seguinteNaGrade(atual);
  for (let n = 0; x && n < 50; n++) {
    const musica = x.tipo === "musica" && !x.ref._episodio && !x._fixo;
    const vinhetaRepetida = x.tipo === "vinheta" && atual.tipo === "vinheta";
    if (!(musica && atrasoDe(x) >= 0) && !vinhetaRepetida) break;
    x = seguinteNaGrade(x);
  }
  return x && atrasoDe(x) < ATRASO_MAXIMO ? x : prog.noAr()?.item;
}

function adiantarProxima() {
  if (!(audio.duration - audio.currentTime < 30)) return;
  const ref = proximaFaixa(vez.item)?.ref;
  if (!ref || Number(ref.duracao) > 600 || adiantada?.arquivo === ref.arquivo) return;
  const velha = adiantada?.url;
  if (velha && velha !== audio.src) URL.revokeObjectURL(velha);
  const esta = adiantada = { arquivo: ref.arquivo, url: null, velha: velha === audio.src ? velha : null };
  fetch(esta.arquivo).then((r) => (r.ok ? r.blob() : null)).then((b) => {
    if (b && adiantada === esta) esta.url = URL.createObjectURL(b);
  }).catch(() => {}); // sem isso, ela carrega na hora
}

/* ponto: segundo em que a faixa começa; 0 = desde o começo */
function carregarNoAudio(item, ponto = 0) {
  vez = vezDe(item);
  const { arquivo } = item.ref;
  const pronta = adiantada?.arquivo === arquivo && adiantada.url;
  audio.src = pronta || arquivo;
  if (pronta && adiantada.velha) { URL.revokeObjectURL(adiantada.velha); adiantada.velha = null; }
  vez.ponto = ponto;
  const esta = vez, t0 = performance.now();
  if (ponto) audio.addEventListener("loadedmetadata", () => {
    if (vez !== esta) return;
    try { audio.currentTime = ponto + (performance.now() - t0) / 1000; } catch (e) {}
  }, { once: true });
  const p = audio.play();
  if (p) p.catch((e) => {
    if (e.name === "NotAllowedError") { pararUI(); aviso("Toque em Ouvir ao vivo para começar."); }
  });
}

function tocarSeguinte() {
  const anterior = vez.item;
  if (dadosPendentes) { aplicarDados(dadosPendentes); dadosPendentes = null; }
  const item = proximaFaixa(anterior);
  if (item) carregarNoAudio(item);
  tick();
}

function sintonizar(desdeOComeco = false) {
  const a = prog.noAr();
  if (!a) { aviso("Não há áudio disponível na programação."); return; }
  prepararAnalisador();
  if (ctxAudio && ctxAudio.state === "suspended") ctxAudio.resume();
  tocando = true;
  document.body.classList.add("tocando");
  el.playTxt.textContent = "Pausar";
  el.play.setAttribute("aria-label", "Pausar");
  carregarNoAudio(a.item, desdeOComeco === true || a.offset <= DESDE_O_COMECO ? 0 : a.offset);
  chaveTela = chave(vez);
  mostrarItem(vez);
}

function pararUI() {
  tocando = false;
  vez = null;
  document.body.classList.remove("tocando");
  el.playTxt.textContent = "Ouvir ao vivo";
  el.play.setAttribute("aria-label", "Ouvir ao vivo");
}

function pausar() {
  audio.pause();
  pararUI();
  if (minhaVez) { estadoDaPlaylist(); return; }
  document.title = `${prog.config.nome || "Rádio Prompt"} · música criada por IA, 24 horas no ar`;
}

audio.addEventListener("ended", () => {
  if (!tocando) return;
  if (minhaVez) avancarPlaylist(1, true); else if (vez) tocarSeguinte();
});
audio.addEventListener("playing", () => { if (minhaVez) minhaVez.falhas = 0; });

/* ---------- playlist do ouvinte ----------
   Enquanto ela toca, o relógio da rádio segue andando; no fim, o player volta para o ponto ao vivo. */
const musicaPorId = (id) => prog.musicas.find((m) => m.id === id);

function restoDaPlaylist() {
  if (minhaVez.avulsa) return [];
  const ids = playlist.ids(), i = ids.indexOf(minhaVez.id);
  return ids.slice(i >= 0 ? i + 1 : minhaVez.indice).map(musicaPorId).filter(Boolean);
}

function tocarPlaylist(id) {
  const ref = musicaPorId(id);
  if (!ref) return;
  if (!minhaVez) ouvidas = 0;
  minhaVez = { id, indice: Math.max(0, playlist.ids().indexOf(id)), falhas: minhaVez?.falhas || 0 };
  prepararAnalisador();
  tocarArquivoDaPlaylist(ref);
}

/* uma música só, pelo card do artista em destaque: não mexe na playlist e depois volta ao vivo */
function tocarAvulsa(id) {
  const ref = musicaPorId(id);
  if (!ref) return;
  minhaVez = { id, avulsa: true, falhas: 0 };
  prepararAnalisador();
  tocarArquivoDaPlaylist(ref);
}

function tocarArquivoDaPlaylist(ref) {
  if (ctxAudio && ctxAudio.state === "suspended") ctxAudio.resume();
  tocando = true;
  vez = null;
  document.body.classList.add("tocando");
  audio.src = ref.arquivo;
  audio.play().catch((e) => { if (e.name === "NotAllowedError") { pausar(); aviso("Toque em Continuar para ouvir."); } });
  mostrarDaPlaylist();
}

/* na playlist entra uma vinheta a cada 8 músicas (ajustável no Estúdio), nunca duas seguidas e sem arquivo longo.
   Conteúdo informativo fica só na rádio ao vivo.
   Ela só entra entre duas músicas; no fim da playlist, a rádio volta direto ao vivo. */
function vinhetaDaVez() {
  const n = Number(prog.config.vinhetaNaPlaylist ?? 8) || 0;
  if (!n || ouvidas < n) return null;
  const lista = prog.vinhetas.filter((v) => !["abertura", "avulsa", "informativo"].includes(v.tipo) && !vinhetaLonga(v));
  return lista.length ? lista[vezDaVinheta++ % lista.length] : null;
}

function avancarPlaylist(passo, terminou = false) {
  if (minhaVez.avulsa) {
    if (passo < 0) { audio.currentTime = 0; return; }
    return voltarAoVivo("Voltamos ao vivo.", true);
  }
  const ids = playlist.ids(), i = ids.indexOf(minhaVez.id);
  if (minhaVez.vinheta) {
    if (passo < 0 && i >= 0) return tocarPlaylist(minhaVez.id); // volta para a música de antes da vinheta
  } else if (passo > 0) {
    if (terminou || audio.currentTime > 30) ouvidas++; // música pulada logo no começo não conta
    const temProxima = (i >= 0 ? i + 1 : minhaVez.indice) < ids.length;
    const vinheta = temProxima ? vinhetaDaVez() : null;
    if (vinheta) {
      ouvidas = 0;
      minhaVez.vinheta = vinheta;
      return tocarArquivoDaPlaylist(vinheta);
    }
  }
  // se a música atual foi tirada da lista, a próxima é a que ficou no lugar dela
  const alvo = i >= 0 ? i + passo : minhaVez.indice + (passo < 0 ? -1 : 0);
  if (alvo < 0) { audio.currentTime = 0; return; }
  if (alvo < ids.length) tocarPlaylist(ids[alvo]);
  else voltarAoVivo("Sua playlist terminou. Voltamos ao vivo.", true);
}

function voltarAoVivo(mensagem, desdeOComeco) {
  minhaVez = null;
  if (dadosPendentes) { aplicarDados(dadosPendentes); dadosPendentes = null; }
  chaveTela = null;
  estadoDaPlaylist();
  sintonizar(desdeOComeco);
  if (mensagem) aviso(mensagem);
}

function continuarPlaylist() {
  if (ctxAudio && ctxAudio.state === "suspended") ctxAudio.resume();
  tocando = true;
  document.body.classList.add("tocando");
  audio.play().catch(() => pausar());
  estadoDaPlaylist();
}

/* botões e selos que mudam entre "ao vivo" e "sua playlist" */
function estadoDaPlaylist() {
  const ativa = Boolean(minhaVez);
  $("controlesPlaylist").hidden = !ativa;
  document.body.classList.toggle("na-playlist", ativa);
  $("plAnterior").hidden = $("plProxima").hidden = Boolean(minhaVez?.avulsa);
  destaque?.atualizar();
  playlist.marcar(minhaVez && !minhaVez.vinheta && !minhaVez.avulsa ? minhaVez.id : null, tocando);
  if (!ativa) {
    if (transmissaoAtiva) { el.indicador.dataset.status = "ativo"; el.statusTransmissao.textContent = "Ao vivo"; }
    return;
  }
  const { avulsa } = minhaVez, ids = playlist.ids(), i = ids.indexOf(minhaVez.id);
  if (i >= 0) minhaVez.indice = i;
  const texto = tocando ? "Pausar" : "Continuar";
  el.playTxt.textContent = texto;
  el.play.setAttribute("aria-label", texto);
  el.selo.textContent = avulsa ? "Artista em destaque" : minhaVez.vinheta ? "Vinheta · sua playlist já continua" : i >= 0 ? `Sua playlist · ${i + 1} de ${ids.length}` : "Sua playlist";
  el.indicador.dataset.status = "playlist";
  el.statusTransmissao.textContent = avulsa ? "Em destaque" : "Sua playlist";
  document.title = `${tocando ? "▶ " : ""}${el.titulo.textContent} · ${prog.config.nome || "Rádio Prompt"}`;
  renderizarListas();
}

function mostrarDaPlaylist() {
  const { vinheta } = minhaVez, ref = vinheta || musicaPorId(minhaVez.id);
  if (!ref) return;
  const item = { tipo: vinheta ? "vinheta" : "musica", ref };
  const { titulo, artista } = descreverItem(item);
  el.titulo.textContent = titulo;
  el.artista.textContent = artista;
  el.genero.hidden = !ref.genero;
  el.genero.textContent = ref.genero || "";
  el.modelo.textContent = vinheta ? "Vinheta" : ref.modelo || "IA";
  el.prompt.textContent = vinheta ? prog.config.slogan || "Você está ouvindo a Rádio Prompt." : ref.prompt || "Prompt não informado para esta faixa.";
  mostrarCurtir(vinheta ? null : ref);
  mostrarCapa(ref, vinheta ? "house" : ref.genero);
  atualizarMediaSession({ item, bloco: { nome: minhaVez.avulsa ? "Artista em destaque" : "Sua playlist" } });
  estadoDaPlaylist();
}

function mostrarProgressoDaPlaylist() {
  const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number((minhaVez.vinheta || musicaPorId(minhaVez.id))?.duracao) || 1;
  const t = audio.currentTime || 0;
  el.fill.style.width = `${Math.min(100, (t / dur) * 100)}%`;
  el.decorrido.textContent = formatarTempo(t);
  el.total.textContent = formatarTempo(dur);
}

function alternar() {
  if (tocando) pausar();
  else if (minhaVez) continuarPlaylist();
  else sintonizar();
}
audio.addEventListener("error", () => {
  if (!tocando) return;
  // Se o armazenamento recusar a origem do site (CORS), toca assim mesmo, sem o visualizador.
  if (audio.crossOrigin) {
    console.warn("Áudio bloqueado por CORS, tentando sem crossorigin", audio.src);
    const src = audio.src, t = audio.currentTime;
    audio.removeAttribute("crossorigin");
    audio.src = src;
    audio.addEventListener("loadedmetadata", () => { try { audio.currentTime = t || (minhaVez ? 0 : vez?.ponto || 0); } catch (e) {} }, { once: true });
    audio.play().catch(() => {});
    return;
  }
  console.warn("Falha ao carregar", audio.src);
  if (minhaVez) {
    if (++minhaVez.falhas >= 3) voltarAoVivo("Não consegui tocar sua playlist agora. Voltamos ao vivo.");
    else avancarPlaylist(1);
    return;
  }
  const falhou = vez;
  setTimeout(() => { if (vez && vez === falhou) sintonizar(); }, 4000); // tenta de novo, no ponto ao vivo
});

/* ---------- relógio principal ---------- */
function atualizarTransmissao(ativa) {
  if (transmissaoAtiva === ativa) return;
  transmissaoAtiva = ativa;
  el.indicador.dataset.status = ativa ? "ativo" : "vazio";
  if (el.statusTransmissao) el.statusTransmissao.textContent = ativa ? "Ao vivo" : "Sem programação";
  if (ativa) return;

  if (tocando) pausar();
  chaveTela = null;
  el.bloco.textContent = "Sem programação";
  el.blocoHora.textContent = "";
  el.titulo.textContent = "Nenhum áudio disponível";
  el.artista.textContent = "";
  el.genero.hidden = true;
  el.selo.textContent = "";
  el.modelo.textContent = "";
  el.prompt.textContent = "O prompt aparece quando uma música está no ar.";
  el.fill.style.width = "0%";
  el.decorrido.textContent = formatarTempo(0);
  el.total.textContent = formatarTempo(0);
  mostrarCurtir(null);
  mostrarCapa({ id: "radio-prompt" }, "ambient");
  renderizarListas();
  renderizarGrade(null);
}

function tick() {
  const agora = prog.agoraMs();
  const { seg } = prog.partesNoFuso(agora);
  el.relogio.textContent = `${segParaHora(seg)} · horário de Brasília`;
  el.agora.style.left = `${(seg / DIA) * 100}%`;
  if (minhaVez) { mostrarProgressoDaPlaylist(); return; }
  const noRelogio = prog.noAr(agora);
  atualizarTransmissao(Boolean(noRelogio));
  if (!noRelogio) return;

  if (tocando && vez) {
    if (audio.ended && !audio.error) return tocarSeguinte(); // caso o aviso de fim tenha se perdido
    // o sistema pausou (ligação, por exemplo) e a faixa já passou: volta no ponto ao vivo
    if (audio.paused && !audio.error && atrasoDe(vez.item) > 5) return sintonizar();
    adiantarProxima();
  }

  // tocando, a tela mostra o que está no áudio; parado, o que está na grade
  const a = tocandoAoVivo() || noRelogio;
  const k = chave(a);
  if (k !== chaveTela) {
    if (dadosPendentes && !tocando) { aplicarDados(dadosPendentes); dadosPendentes = null; return tick(); }
    chaveTela = k;
    mostrarItem(a);
  }
  const noAudio = a === vez && Number.isFinite(audio.duration);
  const dur = noAudio ? audio.duration : a.item.fim - a.item.inicio;
  const t = a === vez ? audio.currentTime : a.offset;
  el.fill.style.width = `${Math.min(100, (t / dur) * 100)}%`;
  el.decorrido.textContent = formatarTempo(t);
  el.total.textContent = formatarTempo(dur);
}

/* ---------- visualizador ---------- */
function desenharEspectro() {
  const c = el.espectro, g = c.getContext("2d");
  const W = c.width, H = c.height;
  const dadosFreq = new Uint8Array(64);
  const movimentoReduzido = matchMedia("(prefers-reduced-motion: reduce)");
  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, "#00e5ff");
  grad.addColorStop(1, "#ff00d6");
  const t0 = performance.now();
  let proximoQuadro;

  function quadro(t) {
    g.clearRect(0, 0, W, H);
    g.fillStyle = grad;
    const barras = 36, larg = W / barras;
    const reduzido = movimentoReduzido.matches;
    const lerAudio = !reduzido && analisador && tocando;
    if (lerAudio) analisador.getByteFrequencyData(dadosFreq);
    const fase = reduzido ? 0 : (t - t0) / 700;
    for (let i = 0; i < barras; i++) {
      const v = lerAudio ? dadosFreq[Math.floor((i / barras) * 46)] / 255 : 0.13 + 0.09 * Math.sin(fase + i * 0.45);
      const h = Math.max(3, v * H);
      g.fillRect((i + 0.18) * larg, H - h, larg * 0.64, h);
    }
    if (!reduzido) proximoQuadro = requestAnimationFrame(quadro);
  }

  movimentoReduzido.addEventListener("change", () => {
    cancelAnimationFrame(proximoQuadro);
    quadro(performance.now());
  });
  quadro(t0);
}

/* ---------- media session (tela bloqueada, fones) ---------- */
function atualizarMediaSession(a) {
  if (!("mediaSession" in navigator)) return;
  const ref = a.item.ref;
  const { titulo, artista } = descreverItem(a.item);
  let arte = [];
  try { arte = [{ src: ref.capa || el.capa.toDataURL("image/png"), sizes: "720x720", type: "image/png" }]; } catch (e) {}
  navigator.mediaSession.metadata = new MediaMetadata({
    title: titulo,
    artist: artista,
    album: `${prog.config.nome || "Rádio Prompt"} · ${a.bloco.nome}`,
    artwork: arte,
  });
  navigator.mediaSession.setActionHandler("play", minhaVez ? continuarPlaylist : sintonizar);
  navigator.mediaSession.setActionHandler("previoustrack", minhaVez ? () => avancarPlaylist(-1) : null);
  navigator.mediaSession.setActionHandler("nexttrack", minhaVez ? () => avancarPlaylist(1) : null);
  navigator.mediaSession.setActionHandler("pause", pausar);
}

/* ---------- dados ---------- */
function aplicarDados(d) {
  dados = d;
  prog.atualizar(d);
  rodape(prog.config);
  chaveTela = null;
  playlist?.atualizar();
  destaque?.atualizar();
}

async function recarregar() {
  const novo = await carregarDados();
  if (JSON.stringify(novo) === JSON.stringify(dados)) return;
  if (tocando || minhaVez) dadosPendentes = novo; else { aplicarDados(novo); tick(); }
}

function rodape(config) {
  const nome = config.nome || "Rádio Prompt";
  const marca = $("marcaNome");
  if (marca) {
    marca.textContent = nome;
    marca.closest("a")?.setAttribute("aria-label", `${nome}, início`);
  }
  $("rodapeNome").textContent = nome;
  $("rodapeSlogan").textContent = config.slogan || "";
  const links = [];
  if (config.instagram) links.push(`<a href="https://instagram.com/${escapar(config.instagram.replace("@", ""))}" target="_blank" rel="noopener">Instagram</a>`);
  if (config.whatsapp) links.push(`<a href="https://wa.me/${escapar(config.whatsapp.replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a>`);
  if (config.email) links.push(`<a href="mailto:${escapar(config.email)}">E-mail</a>`);
  $("rodapeLinks").innerHTML = links.join("");
}

/* ---------- início ---------- */
async function iniciar() {
  dados = await carregarDados();
  prog = new Programacao(dados);
  rodape(prog.config);
  prog.sincronizarRelogio().then(() => tick());
  el.play.disabled = false;
  playlist = configurarPlaylist({
    musicas: () => prog.musicas,
    miniCapa,
    tocar: (id) => (minhaVez?.id === id && !minhaVez.vinheta && !minhaVez.avulsa && !tocando ? continuarPlaylist() : tocarPlaylist(id)),
    mudou: () => { if (minhaVez) estadoDaPlaylist(); else destaque?.atualizar(); },
  });
  configurarDestaque({
    prog,
    naPlaylist: (id) => playlist.ids().includes(id),
    incluir: (id) => { playlist.incluir(id); aviso("Música na sua playlist."); },
    tocando: (id) => Boolean(tocando && minhaVez?.avulsa && minhaVez.id === id),
    alternar: (id) => {
      if (!(minhaVez?.avulsa && minhaVez.id === id)) tocarAvulsa(id);
      else if (tocando) pausar();
      else continuarPlaylist();
    },
  }).then((d) => { destaque = d; });
  $("botaoCurtir").addEventListener("click", () => {
    if (naTela) aviso(favoritas.alternar(naTela.id) ? "Música nas suas favoritas." : "Música fora das favoritas.");
  });
  favoritas.aoMudar(() => mostrarCurtir(naTela));
  $("plAnterior").addEventListener("click", () => (audio.currentTime > 4 && !minhaVez.vinheta ? (audio.currentTime = 0) : avancarPlaylist(-1)));
  $("plProxima").addEventListener("click", () => avancarPlaylist(1));
  $("plAoVivo").addEventListener("click", () => voltarAoVivo());
  el.play.addEventListener("click", alternar);
  $("volume").addEventListener("input", (e) => { audio.volume = Number(e.target.value); });
  audio.volume = Number($("volume").value);
  // iPhone e iPad não deixam o site mudar o volume (só os botões do aparelho), mas deixam silenciar
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    const som = $("botaoSom");
    document.querySelector(".volume").hidden = true;
    som.hidden = false;
    som.setAttribute("aria-pressed", "false");
    som.addEventListener("click", () => {
      audio.muted = !audio.muted;
      som.setAttribute("aria-pressed", audio.muted);
      som.querySelector("span").textContent = audio.muted ? "Sem som" : "Silenciar";
    });
  }
  $("botaoCompartilhar").addEventListener("click", async () => {
    const url = location.href.split("#")[0];
    const texto = `Estou ouvindo ${prog.config.nome || "a Rádio Prompt"}: música 100% criada por IA, ao vivo.`;
    if (navigator.share) { try { await navigator.share({ title: prog.config.nome, text: texto, url }); } catch (e) {} }
    else { try { await navigator.clipboard.writeText(url); aviso("Link copiado."); } catch (e) { aviso(url); } }
  });
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.target === document.body && !e.repeat && !e.defaultPrevented) {
      e.preventDefault(); alternar();
    }
  });
  desenharEspectro();
  tick();
  setInterval(tick, 500);
  setInterval(recarregar, 10 * 60 * 1000);
}

iniciar();
