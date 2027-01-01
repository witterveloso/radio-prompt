import {
  carregarDados, Programacao, desenharCapa, formatarTempo, segParaHora, horaParaSeg,
  escapar, normalizarGenero, DIA,
  vinhetaLonga,
} from "./motor.js?v=sorteio-1";
import { configurarGradeSemanal } from "./admin-grade.js?v=sorteio-1";
import { animarVisor, configurarIdentidade, renderizarCapas, renderizarMarca } from "./admin-identidade.js?v=sorteio-1";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clonar = (o) => JSON.parse(JSON.stringify(o));
const ARQ_DADOS = {
  config: "data/config.json",
  musicas: "data/musicas.json",
  vinhetas: "data/vinhetas.json",
  grade: "data/grade.json",
  programas: "data/programas.json",
  noticias: "data/noticias.json",
  agendamentos: "data/agendamentos.json",
  roteiros: "data/roteiros.json",
};
const MODELOS = ["Suno", "Udio", "ElevenLabs Music", "Stable Audio", "MusicGen", "Mureka", "Outro"];
const DIAS_NOMES = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const DIAS_LABELS = { dom: "Dom", seg: "Seg", ter: "Ter", qua: "Qua", qui: "Qui", sex: "Sex", sab: "Sáb" };

let original = null;
let estado = null;
const arquivosNovos = new Map();
const arquivosExcluir = new Set();
const urlsLocais = new Map();

/* ---------- utilidades ---------- */
function toast(txt, ms = 2600) {
  let pilha = document.querySelector(".pilha-toasts");
  if (!pilha) {
    pilha = document.createElement("div");
    pilha.className = "pilha-toasts";
  }
  // com uma janela aberta, o aviso precisa ficar dentro dela para aparecer por cima
  const destino = $$("dialog[open]").at(-1) || document.body;
  if (pilha.parentNode !== destino) destino.appendChild(pilha);
  const d = document.createElement("div");
  d.className = "toast";
  d.setAttribute("role", "status");
  d.textContent = txt;
  pilha.appendChild(d);
  setTimeout(() => d.remove(), ms);
}

document.addEventListener("close", (e) => {
  const pilha = e.target.querySelector?.(".pilha-toasts");
  if (pilha) document.body.appendChild(pilha);
}, true);

function slug(txt) {
  return String(txt || "faixa").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "faixa";
}

function idUnico(base, lista) {
  let id = slug(base), n = 2;
  const usados = new Set(lista.map((x) => x.id));
  while (usados.has(id)) id = `${slug(base)}-${n++}`;
  return id;
}

function extensao(file) {
  const m = /\.([a-z0-9]+)$/i.exec(file.name);
  return m ? m[1].toLowerCase() : "mp3";
}

function tituloDoArquivo(nome) {
  return nome.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^./, (c) => c.toUpperCase());
}

function lerDuracaoDaUrl(url, publica = false) {
  return new Promise((res) => {
    const audio = new Audio();
    audio.preload = "metadata";
    if (publica) audio.crossOrigin = "anonymous";

    function concluir(duracao) {
      clearTimeout(limite);
      audio.onloadedmetadata = audio.onerror = null;
      audio.removeAttribute("src");
      audio.load();
      res(Number.isFinite(duracao) && duracao > 0 ? Math.round(duracao * 100) / 100 : 0);
    }

    const limite = setTimeout(() => concluir(0), 12000);
    audio.onloadedmetadata = () => concluir(audio.duration);
    audio.onerror = () => concluir(0);
    audio.src = url;
  });
}

async function lerDuracao(file) {
  const url = URL.createObjectURL(file);
  try { return await lerDuracaoDaUrl(url); }
  finally { URL.revokeObjectURL(url); }
}

function urlDe(caminho) {
  return urlsLocais.get(caminho) || caminho;
}

function guardarArquivo(caminho, file) {
  arquivosNovos.set(caminho, file);
  arquivosExcluir.delete(caminho);
  urlsLocais.set(caminho, URL.createObjectURL(file));
}

function descartarArquivo(caminho) {
  if (!caminho || caminho.startsWith("http")) return; // R2 URLs não ficam no GitHub
  if (arquivosNovos.has(caminho)) arquivosNovos.delete(caminho);
  else arquivosExcluir.add(caminho);
}

function generosConhecidos() {
  const s = new Set();
  estado.musicas.forEach((m) => m.genero && s.add(m.genero.trim().toLowerCase()));
  estado.grade.forEach((b) => (b.generos || []).forEach((g) => s.add(g.trim().toLowerCase())));
  return [...s].sort();
}

function contagemPorGenero() {
  const c = {};
  estado.musicas.filter((m) => m.ativa !== false).forEach((m) => {
    const g = normalizarGenero(m.genero);
    c[g] = (c[g] || 0) + 1;
  });
  return c;
}

/* ---------- Cloudflare R2 / SigV4 ---------- */
const CHAVE_R2 = "radioPrompt.r2";
const CAMPOS_R2 = ["accountId", "bucket", "publicUrl", "accessKeyId", "secretAccessKey"];
const PREFIXO_MUSICAS_R2 = "audio/musicas/";
const FORMATO_AUDIO_R2 = /\.(mp3|m4a|ogg|wav|aac|flac|opus|webm)$/i;
let padraoR2 = {};

function lerR2() {
  try { return { ...padraoR2, ...JSON.parse(localStorage.getItem(CHAVE_R2)) }; }
  catch { return { ...padraoR2 }; }
}

function salvarR2(cfg) { try { localStorage.setItem(CHAVE_R2, JSON.stringify(cfg)); } catch (e) {} }

function preencherFormR2() {
  const r2 = lerR2();
  const f = $("#formR2");
  for (const k of CAMPOS_R2) f.elements[k].value = r2[k] || "";
  atualizarEstadoR2(r2);
}

$("#formR2").addEventListener("input", (e) => {
  const { elements } = e.currentTarget;
  salvarR2(Object.fromEntries(CAMPOS_R2.map((k) => [k, elements[k].value.trim()])));
  atualizarEstadoR2(lerR2());
});
$("#formR2").addEventListener("submit", (e) => e.preventDefault());

$("#esquecerR2").addEventListener("click", () => {
  localStorage.removeItem(CHAVE_R2);
  preencherFormR2();
  toast("Credenciais do R2 apagadas deste navegador.");
});

function usaR2(r2 = lerR2()) {
  return CAMPOS_R2.some((k) => r2[k]);
}

function validarCredenciaisR2(r2) {
  if (!r2.accountId || !r2.bucket || !r2.accessKeyId || !r2.secretAccessKey) {
    throw new Error("Preencha Account ID, bucket e as duas chaves do R2 em Configurações.");
  }
  if (!/^[a-z0-9]+$/i.test(r2.accountId) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(r2.bucket)) {
    throw new Error("Confira o Account ID e o nome do bucket em Configurações.");
  }
}

function basePublicaR2(r2) {
  let url;
  try { url = new URL(r2.publicUrl); } catch { /* reporta a configuração abaixo */ }
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.hostname.endsWith(".r2.cloudflarestorage.com") || url.hostname === "r2.cloudflarestorage.com") {
    throw new Error("Informe a URL HTTPS pública do bucket em Configurações, como o endereço r2.dev ou um domínio personalizado.");
  }
  return url;
}

function atualizarEstadoR2(r2) {
  let mensagem = "Os envios de músicas, vinhetas e episódios vão para o GitHub.";
  if (usaR2(r2)) {
    try {
      validarCredenciaisR2(r2);
      basePublicaR2(r2);
      mensagem = "R2 configurado neste navegador. Os envios de músicas, vinhetas e episódios vão para o bucket.";
    } catch (e) {
      mensagem = `${e.message} Os envios de músicas, vinhetas e episódios ficam suspensos até completar a configuração do R2.`;
    }
  }
  for (const seletor of ["#estadoArmazenamento", "#estadoR2"]) {
    const estadoArmazenamento = $(seletor);
    if (estadoArmazenamento) estadoArmazenamento.textContent = mensagem;
  }
}

function codificarR2(texto) {
  return encodeURIComponent(texto).replace(/[!'()*]/g, (caractere) => `%${caractere.charCodeAt(0).toString(16).toUpperCase()}`);
}

function r2Endpoint(r2) {
  return new URL(`https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucket}`);
}

function r2UrlDoObjeto(base, chave) {
  const caminho = chave.split("/").map(codificarR2).join("/");
  return new URL(`${base.href.replace(/\/+$/, "")}/${caminho}`);
}

async function sha256Hex(data) {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256(key, msg) {
  const keyBuf = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const msgBuf = typeof msg === "string" ? new TextEncoder().encode(msg) : msg;
  const ck = await crypto.subtle.importKey("raw", keyBuf, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", ck, msgBuf));
}

async function hmacSha256Hex(key, msg) {
  const sig = await hmacSha256(key, msg);
  return Array.from(sig).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function assinarR2(r2, method, url, body, tipo) {
  const now = new Date();
  const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, "");
  const timeStamp = now.toISOString().replace(/[-:.]/g, "").slice(0, 15) + "Z";
  const bodyHash = body ? await sha256Hex(body) : "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const headers = {
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": timeStamp,
  };
  if (tipo) headers["content-type"] = tipo;
  const headersCanonicos = { ...headers, host: url.host };
  const sortedKeys = Object.keys(headersCanonicos).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersCanonicos[k]}`).join("\n") + "\n";
  const signedHeaders = sortedKeys.join(";");
  const canonicalRequest = [method, url.pathname, url.search.slice(1), canonicalHeaders, signedHeaders, bodyHash].join("\n");
  const region = "auto", service = "s3";
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", timeStamp, scope, await sha256Hex(canonicalRequest)].join("\n");
  const kDate = await hmacSha256(`AWS4${r2.secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSign = await hmacSha256(kService, "aws4_request");
  const sig = await hmacSha256Hex(kSign, stringToSign);
  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${r2.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
  };
}

async function requisitarR2(r2, metodo, url, body, tipo) {
  const headers = await assinarR2(r2, metodo, url, body, tipo);
  let resposta;
  try {
    resposta = await fetch(url, { method: metodo, headers, body });
  } catch (e) {
    if (e instanceof TypeError) throw new Error(`Não consegui acessar o R2. Verifique a conexão e o CORS do bucket para ${location.origin}.`);
    throw e;
  }
  if (!resposta.ok) {
    const xml = new DOMParser().parseFromString(await resposta.text(), "application/xml");
    const mensagem = xml.getElementsByTagNameNS("*", "Message")[0]?.textContent;
    throw new Error(`R2 ${resposta.status}${mensagem ? `: ${mensagem}` : ""}`);
  }
  return resposta;
}

async function subirParaR2(r2, file, chave) {
  validarCredenciaisR2(r2);
  const publica = r2UrlDoObjeto(basePublicaR2(r2), chave);
  const url = r2UrlDoObjeto(r2Endpoint(r2), chave);
  const body = new Uint8Array(await file.arrayBuffer());
  await requisitarR2(r2, "PUT", url, body, file.type || "audio/mpeg");
  if (!await lerDuracaoDaUrl(publica.href, true)) throw new Error("O arquivo chegou ao R2, mas a rádio não conseguiu lê-lo pela URL pública. Confira o acesso público e o CORS para reprodução.");
  return publica.href;
}

async function listarR2(r2, prefixo) {
  validarCredenciaisR2(r2);
  const chaves = [];
  const tokensRecebidos = new Set();
  let token;
  do {
    const url = r2Endpoint(r2);
    const parametros = new URLSearchParams({ "list-type": "2", "max-keys": "1000", prefix: prefixo });
    if (token) parametros.set("continuation-token", token);
    parametros.sort();
    url.search = [...parametros].map(([k, v]) => `${codificarR2(k)}=${codificarR2(v)}`).join("&");
    const resposta = await requisitarR2(r2, "GET", url);
    const xml = new DOMParser().parseFromString(await resposta.text(), "application/xml");
    if (xml.documentElement.localName !== "ListBucketResult") throw new Error("O R2 retornou uma listagem inválida.");
    for (const chave of xml.getElementsByTagNameNS("*", "Key")) chaves.push(chave.textContent);
    if (xml.getElementsByTagNameNS("*", "IsTruncated")[0]?.textContent !== "true") break;
    token = xml.getElementsByTagNameNS("*", "NextContinuationToken")[0]?.textContent;
    if (!token || tokensRecebidos.has(token)) throw new Error("Não consegui continuar a listagem do R2.");
    tokensRecebidos.add(token);
  } while (token);
  return chaves;
}

$("#testarR2").addEventListener("click", async () => {
  const botao = $("#testarR2");
  botao.disabled = true;
  try {
    const r2 = lerR2();
    const publica = basePublicaR2(r2);
    const chaves = await listarR2(r2, "audio/");
    const audio = chaves.find((chave) => FORMATO_AUDIO_R2.test(chave));
    if (audio && !await lerDuracaoDaUrl(r2UrlDoObjeto(publica, audio).href, true)) {
      throw new Error("O bucket respondeu à listagem, mas não consegui ler o áudio pela URL pública. Confira o acesso público, o formato do arquivo e o CORS.");
    }
    toast(audio ? `R2 conectado e áudio público acessível. ${chaves.length} arquivo(s) em audio/.` : "R2 conectado. Envie um áudio para verificar a reprodução pela URL pública.", 5000);
  } catch (e) {
    toast("R2: " + e.message, 5000);
  } finally {
    botao.disabled = false;
  }
});

function chaveDaFaixaR2(arquivo, publica, privada) {
  if (!arquivo) return null;
  if (arquivo.startsWith(PREFIXO_MUSICAS_R2)) return arquivo;
  try {
    const url = new URL(arquivo);
    for (const base of [publica, privada]) {
      const prefixo = `${base.pathname.replace(/\/+$/, "")}/`;
      if (url.origin === base.origin && url.pathname.startsWith(prefixo)) {
        const chave = decodeURIComponent(url.pathname.slice(prefixo.length));
        if (chave.startsWith(PREFIXO_MUSICAS_R2)) return chave;
      }
    }
  } catch { /* preserva caminhos legados que não são do bucket */ }
  return null;
}

/* Importar músicas listando R2 */
$("#importarR2").addEventListener("click", async () => {
  if ($("#publicarAgora").disabled) {
    toast("Aguarde a publicação antes de importar arquivos do R2.");
    return;
  }
  const botao = $("#importarR2");
  botao.disabled = true;
  const rotulo = botao.textContent;
  botao.textContent = "Importando…";
  try {
    const r2 = lerR2();
    const publica = basePublicaR2(r2);
    const privada = r2Endpoint(r2);
    const chaves = await listarR2(r2, PREFIXO_MUSICAS_R2);
    const audios = [...new Set(chaves)].filter((chave) => chave.startsWith(PREFIXO_MUSICAS_R2) && FORMATO_AUDIO_R2.test(chave));
    if (!audios.length) { toast("Nenhum áudio encontrado em audio/musicas/ no R2."); return; }

    const cadastradas = new Map();
    for (const musica of estado.musicas) {
      const chave = chaveDaFaixaR2(musica.arquivo, publica, privada);
      if (chave && !cadastradas.has(chave)) cadastradas.set(chave, musica);
    }
    const candidatas = audios.filter((chave) => {
      const musica = cadastradas.get(chave);
      return !musica || (musica.arquivo.startsWith("http") &&
        (!(Number(musica.duracao) > 0) || musica.arquivo.startsWith(`${privada.href}/`)));
    });

    let importadas = 0, recuperadas = 0, falhas = 0;
    for (let inicio = 0; inicio < candidatas.length; inicio += 4) {
      const lote = await Promise.all(candidatas.slice(inicio, inicio + 4).map(async (chave) => {
        const url = r2UrlDoObjeto(publica, chave).href;
        return { chave, url, duracao: await lerDuracaoDaUrl(url, true) };
      }));
      for (const { chave, url, duracao } of lote) {
        if (!duracao) { falhas++; continue; }
        const existente = cadastradas.get(chave);
        if (existente) {
          if (!estado.musicas.includes(existente) || chaveDaFaixaR2(existente.arquivo, publica, privada) !== chave) continue;
          existente.arquivo = url;
          existente.duracao = duracao;
          recuperadas++;
          continue;
        }
        if (estado.musicas.some((m) => chaveDaFaixaR2(m.arquivo, publica, privada) === chave)) continue;
        const titulo = tituloDoArquivo(chave.split("/").at(-1));
        const id = idUnico(titulo, estado.musicas);
        estado.musicas.push({ id, titulo, artista: "", genero: "", modelo: "Suno", prompt: "", arquivo: url, duracao, ativa: true, adicionadaEm: new Date().toISOString().slice(0, 10) });
        importadas++;
      }
    }
    if (importadas || recuperadas) { renderizarMusicas(); mudou(); }
    if (!candidatas.length) { toast("Todas as músicas do R2 já estão cadastradas."); return; }
    const resumo = [`${importadas} importada(s)`, `${recuperadas} atualizada(s)`];
    if (falhas) resumo.push(`${falhas} sem áudio público acessível. Verifique a URL pública, o formato e o CORS.`);
    toast(`R2: ${resumo.join(" · ")}`, 6500);
  } catch (e) {
    toast("R2: " + e.message, 5500);
  } finally {
    botao.disabled = false;
    botao.textContent = rotulo;
  }
});

/* upload de áudio: R2 se configurado, senão GitHub */
async function enviarAudio(file, caminhoGithub) {
  const r2 = lerR2();
  if (usaR2(r2)) {
    return { tipo: "r2", url: await subirParaR2(r2, file, caminhoGithub) };
  }
  if (file.size > 95 * 1048576) throw new Error("Arquivo maior que 95 MB. Configure o R2 ou converta para MP3.");
  guardarArquivo(caminhoGithub, file);
  return { tipo: "github", url: caminhoGithub };
}

/* ---------- pendências ---------- */
function pendencias() {
  const lista = [];
  for (const [k, caminho] of Object.entries(ARQ_DADOS)) {
    if (JSON.stringify(estado[k]) !== JSON.stringify(original[k])) lista.push({ tipo: "dados", caminho });
  }
  arquivosNovos.forEach((f, caminho) => lista.push({ tipo: "enviar", caminho, tamanho: f.size }));
  arquivosExcluir.forEach((caminho) => lista.push({ tipo: "excluir", caminho }));
  return lista;
}

function atualizarPendentes() {
  const p = pendencias();
  const badge = $("#pendentes");
  badge.hidden = !p.length;
  badge.textContent = `${p.length} ${p.length === 1 ? "alteração" : "alterações"} não publicadas`;
  $("#listaPendentes").innerHTML = p.length
    ? p.map((x) => `<li>${x.tipo === "enviar" ? "＋ enviar" : x.tipo === "excluir" ? "－ excluir" : "✎ atualizar"} ${escapar(x.caminho)}${x.tamanho ? ` (${(x.tamanho / 1048576).toFixed(1)} MB)` : ""}</li>`).join("")
    : `<li>Nada pendente. Tudo publicado.</li>`;
}

function atualizarMetricas() {
  $("#totalMusicas").textContent = estado.musicas.length;
  $("#totalCapas").textContent = estado.musicas.filter((musica) => musica.capa).length;
  $("#totalVinhetas").textContent = estado.vinhetas.length;
  $("#totalGrade").textContent = estado.grade.length;
}

function mudou() {
  atualizarPendentes();
  atualizarMetricas();
}

/* ---------- abas ---------- */
const abas = $$(".aba");
const grupoAbas = $(".abas");
const layoutCompacto = matchMedia("(max-width: 1050px)");
function atualizarOrientacao() {
  grupoAbas.setAttribute("aria-orientation", layoutCompacto.matches ? "horizontal" : "vertical");
}
atualizarOrientacao();
layoutCompacto.addEventListener("change", atualizarOrientacao);

function irPara(aba, focarPainel = false) {
  const botao = abas.find((b) => b.dataset.aba === aba);
  const painel = $(`#aba-${aba}`);
  if (!estado || !botao || !painel) return;
  for (const b of abas) {
    const ativo = b === botao;
    b.classList.toggle("ativa", ativo);
    b.setAttribute("aria-selected", String(ativo));
    b.tabIndex = ativo ? 0 : -1;
  }
  for (const p of $$(".painel")) {
    p.classList.toggle("ativo", p === painel);
    p.hidden = p !== painel;
  }
  $("#secaoAtual").textContent = botao.textContent;
  if (aba === "identidade") renderizarCapas(estado.musicas, urlDe);
  if (aba === "simulador") simular();
  if (aba === "grade") { renderizarGrade(); gradeSemanal.renderizar(); gradeSemanal.mostrarAgora(); }
  if (aba === "agenda") renderizarAgenda();
  if (aba === "programas") renderizarProgramas();
  if (aba === "publicar") atualizarPendentes();
  if (focarPainel) painel.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
for (const botao of abas) {
  botao.addEventListener("click", () => irPara(botao.dataset.aba));
}
grupoAbas.addEventListener("keydown", (e) => {
  const indice = abas.indexOf(e.target);
  if (indice < 0 || !estado) return;
  const anterior = e.key === "ArrowLeft" || (!layoutCompacto.matches && e.key === "ArrowUp");
  const seguinte = e.key === "ArrowRight" || (!layoutCompacto.matches && e.key === "ArrowDown");
  let alvo;
  if (anterior) alvo = (indice + abas.length - 1) % abas.length;
  else if (seguinte) alvo = (indice + 1) % abas.length;
  else if (e.key === "Home") alvo = 0;
  else if (e.key === "End") alvo = abas.length - 1;
  else return;
  e.preventDefault();
  irPara(abas[alvo].dataset.aba);
  abas[alvo].focus();
});
$$("[data-ir]").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.ir, true)));

/* ---------- modal genérico ---------- */
function abrirModal(titulo, html, aoSalvar) {
  const modal = $("#modal");
  $("#modalTitulo").textContent = titulo;
  $("#modalCampos").innerHTML = html;
  const form = $("#formModal");
  const handler = async (e) => {
    if (e.submitter && e.submitter.value === "cancelar") return;
    e.preventDefault();
    const btn = $("#modalSalvar");
    btn.disabled = true;
    try {
      const ok = await aoSalvar(new FormData(form), form);
      if (ok !== false) { modal.close(); form.removeEventListener("submit", handler); }
    } finally { btn.disabled = false; }
  };
  form.addEventListener("submit", handler);
  modal.addEventListener("close", () => form.removeEventListener("submit", handler), { once: true });
  modal.showModal();
}

function datalist(id, itens) {
  return `<datalist id="${id}">${itens.map((x) => `<option value="${escapar(x)}">`).join("")}</datalist>`;
}

/* ---------- músicas ---------- */
function capaEl(m) {
  if (m.capa) {
    const img = document.createElement("img");
    img.className = "capa"; img.src = urlDe(m.capa); img.alt = "";
    return img;
  }
  const c = document.createElement("canvas");
  c.width = c.height = 88;
  desenharCapa(c, m.id, m.genero);
  return c;
}

const selMusicas = new Set();

function atualizarSelecaoMusicas(visiveis = []) {
  for (const m of [...selMusicas]) if (!estado.musicas.includes(m)) selMusicas.delete(m);
  const n = selMusicas.size;
  $("#barraSelecaoMusicas").hidden = n === 0;
  $("#dlGenerosSel").innerHTML = generosConhecidos().map((g) => `<option value="${escapar(g)}">`).join("");
  $("#contSelecionadas").textContent = `${n} ${n === 1 ? "selecionada" : "selecionadas"}`;
  const todas = $("#selTodasMusicas");
  const marcadas = visiveis.filter((m) => selMusicas.has(m)).length;
  todas.checked = visiveis.length > 0 && marcadas === visiveis.length;
  todas.indeterminate = marcadas > 0 && marcadas < visiveis.length;
}

function renderizarMusicas() {
  const busca = normalizarGenero($("#buscaMusica").value);
  const fg = $("#filtroGenero").value;
  const sel = $("#filtroGenero");
  const generos = generosConhecidos();
  const atual = sel.value;
  sel.innerHTML = `<option value="">Todos os gêneros</option>` + generos.map((g) => `<option>${escapar(g)}</option>`).join("") + `<option value="__sem">Sem gênero</option>`;
  sel.value = atual;

  const ativas = estado.musicas.filter((m) => m.ativa !== false);
  const horas = ativas.reduce((s, m) => s + Number(m.duracao || 0), 0) / 3600;
  $("#resumoMusicas").textContent = `${estado.musicas.length} faixas cadastradas, ${ativas.length} no ar, ${horas.toFixed(1)} horas de música.`;

  const lista = estado.musicas
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => !fg || (fg === "__sem" ? !m.genero : normalizarGenero(m.genero) === normalizarGenero(fg)))
    .filter(({ m }) => !busca || normalizarGenero(`${m.titulo} ${m.artista} ${m.prompt}`).includes(busca))
    .reverse();

  const tb = $("#tabelaMusicas");
  const visiveis = lista.map(({ m }) => m);
  if (!lista.length) { tb.innerHTML = `<tr><td colspan="8" class="vazio">Nenhuma música por aqui. Clique em Nova música ou arraste seus MP3.</td></tr>`; atualizarSelecaoMusicas(visiveis); return; }
  tb.innerHTML = "";
  for (const { m, i } of lista) {
    const tr = document.createElement("tr");
    const nova = arquivosNovos.has(m.arquivo);
    const noR2 = m.arquivo && m.arquivo.startsWith("http");
    tr.innerHTML = `
      <td class="sel"><input type="checkbox" data-sel="${i}" aria-label="Selecionar ${escapar(m.titulo)}" ${selMusicas.has(m) ? "checked" : ""}></td>
      <td class="c"></td>
      <td class="t"><b>${escapar(m.titulo)}${nova ? `<span class="novo">novo</span>` : ""}${noR2 ? `<span class="novo" style="color:var(--lilas);border-color:#b9a6ff55">R2</span>` : ""}</b><span>${escapar(m.artista || "Artista não informado")}</span><div class="p" title="${escapar(m.prompt || "")}">${escapar(m.prompt || "sem prompt")}</div></td>
      <td>${m.genero ? `<span class="tag">${escapar(m.genero)}</span>` : `<span class="tag zero">sem gênero</span>`}</td>
      <td class="mono">${formatarTempo(m.duracao)}</td>
      <td>${escapar(m.modelo || "")}</td>
      <td><label class="chave"><input type="checkbox" ${m.ativa !== false ? "checked" : ""} data-ativa="${i}"><span></span></label></td>
      <td class="td-acoes">
        <button class="btn mini" data-ouvir="${i}">Ouvir</button>
        <button class="btn mini" data-editar="${i}">Editar</button>
        <button class="btn mini perigo" data-excluir="${i}">Excluir</button>
      </td>`;
    tr.querySelector(".c").appendChild(capaEl(m));
    tb.appendChild(tr);
  }
  atualizarSelecaoMusicas(visiveis);
}

function excluirMusicaDoEstado(m) {
  if (!m.arquivo?.startsWith("http")) descartarArquivo(m.arquivo);
  if (m.capa) atualizarCapa(m, null);
  estado.musicas.splice(estado.musicas.indexOf(m), 1);
  selMusicas.delete(m);
}

$("#selTodasMusicas").addEventListener("change", (e) => {
  const busca = normalizarGenero($("#buscaMusica").value);
  const fg = $("#filtroGenero").value;
  const visiveis = estado.musicas
    .filter((m) => !fg || (fg === "__sem" ? !m.genero : normalizarGenero(m.genero) === normalizarGenero(fg)))
    .filter((m) => !busca || normalizarGenero(`${m.titulo} ${m.artista} ${m.prompt}`).includes(busca));
  for (const m of visiveis) e.target.checked ? selMusicas.add(m) : selMusicas.delete(m);
  renderizarMusicas();
});
$("#limparSelecaoMusicas").addEventListener("click", () => { selMusicas.clear(); renderizarMusicas(); });
$("#excluirSelecionadas").addEventListener("click", () => {
  const alvo = [...selMusicas];
  if (!alvo.length) return;
  if (!confirm(`Excluir ${alvo.length} ${alvo.length === 1 ? "faixa" : "faixas"}? Elas saem da programação ao publicar.`)) return;
  alvo.forEach(excluirMusicaDoEstado);
  renderizarMusicas(); mudou();
  toast(`${alvo.length} ${alvo.length === 1 ? "faixa excluída" : "faixas excluídas"}. Clique em Publicar para aplicar.`);
});

$("#tabelaMusicas").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.ouvir !== undefined) ouvir(estado.musicas[b.dataset.ouvir].arquivo, b);
  if (b.dataset.editar !== undefined) editarMusica(Number(b.dataset.editar));
  if (b.dataset.excluir !== undefined) {
    const m = estado.musicas[b.dataset.excluir];
    if (!confirm(`Excluir "${m.titulo}"?`)) return;
    excluirMusicaDoEstado(m);
    renderizarMusicas(); mudou();
  }
});
$("#tabelaMusicas").addEventListener("change", (e) => {
  if (e.target.dataset.sel !== undefined) {
    const m = estado.musicas[e.target.dataset.sel];
    e.target.checked ? selMusicas.add(m) : selMusicas.delete(m);
    const busca = normalizarGenero($("#buscaMusica").value);
    const fg = $("#filtroGenero").value;
    atualizarSelecaoMusicas(estado.musicas
      .filter((x) => !fg || (fg === "__sem" ? !x.genero : normalizarGenero(x.genero) === normalizarGenero(fg)))
      .filter((x) => !busca || normalizarGenero(`${x.titulo} ${x.artista} ${x.prompt}`).includes(busca)));
    return;
  }
  const i = e.target.dataset.ativa;
  if (i === undefined) return;
  estado.musicas[i].ativa = e.target.checked;
  renderizarMusicas(); mudou();
});
$("#buscaMusica").addEventListener("input", renderizarMusicas);
$("#filtroGenero").addEventListener("change", renderizarMusicas);

const previa = $("#previa");
let botaoOuvindo = null;
function ouvir(caminho, botao) {
  if (botaoOuvindo === botao && !previa.paused) { previa.pause(); botao.textContent = "Ouvir"; botaoOuvindo = null; return; }
  if (botaoOuvindo) botaoOuvindo.textContent = "Ouvir";
  previa.src = urlDe(caminho);
  previa.play().catch(() => toast("Não consegui tocar esse arquivo."));
  botao.textContent = "Parar";
  botaoOuvindo = botao;
}
previa.addEventListener("ended", () => { if (botaoOuvindo) botaoOuvindo.textContent = "Ouvir"; botaoOuvindo = null; });

function camposMusica(m = {}) {
  const novo = !m.id;
  const enviarR2 = usaR2();
  return `
    <label>Arquivo de áudio ${novo ? "(obrigatório)" : "(envie outro só se quiser trocar)"}${enviarR2 ? " · armazenamento R2" : ""}<input type="file" name="arquivo" accept="audio/*" ${novo ? "required" : ""}></label>
    <div class="duas">
      <label>Título<input name="titulo" value="${escapar(m.titulo || "")}" required></label>
      <label>Artista (persona de IA)<input name="artista" value="${escapar(m.artista || "")}" placeholder="Ex.: Nuvem Neural"></label>
    </div>
    <div class="duas">
      <label>Gênero<input name="genero" list="dlGeneros" value="${escapar(m.genero || "")}" required placeholder="lofi, pop, sertanejo..."></label>
      <label>Modelo de IA usado<input name="modelo" list="dlModelos" value="${escapar(m.modelo || "Suno")}"></label>
    </div>
    <label>Prompt que gerou a música (aparece para o ouvinte)<textarea name="prompt" placeholder="Ex.: samba rock instrumental, guitarra suingada">${escapar(m.prompt || "")}</textarea></label>
    <label>Capa (opcional, JPG ou PNG quadrado)<input type="file" name="capa" accept="image/*"></label>
    <label class="check"><input type="checkbox" name="ativa" ${m.ativa !== false ? "checked" : ""}> No ar (entra na programação)</label>
    ${datalist("dlGeneros", generosConhecidos())}${datalist("dlModelos", MODELOS)}`;
}

async function salvarMusica(fd, existente) {
  const arquivo = fd.get("arquivo");
  const capa = fd.get("capa");
  const m = existente || {};
  if (!existente) {
    m.id = idUnico(fd.get("titulo"), estado.musicas);
    m.adicionadaEm = new Date().toISOString().slice(0, 10);
  }
  if (arquivo && arquivo.size) {
    const duracao = await lerDuracao(arquivo);
    if (!duracao) { toast("Não consegui ler esse áudio. Use MP3, M4A, OGG ou WAV."); return false; }
    const caminhoGithub = `audio/musicas/${m.id}.${extensao(arquivo)}`;
    const btn = $("#modalSalvar");
    btn.textContent = "Enviando...";
    try {
      const r = await enviarAudio(arquivo, caminhoGithub);
      if (m.arquivo && !m.arquivo.startsWith("http")) descartarArquivo(m.arquivo);
      m.arquivo = r.url;
      m.duracao = duracao;
    } catch (e) {
      toast(e.message, 5000); return false;
    } finally { btn.textContent = "Salvar"; }
  }
  if (capa?.size) atualizarCapa(m, capa);
  m.titulo = String(fd.get("titulo")).trim();
  m.artista = String(fd.get("artista")).trim();
  m.genero = String(fd.get("genero")).trim().toLowerCase();
  m.modelo = String(fd.get("modelo")).trim();
  m.prompt = String(fd.get("prompt")).trim();
  m.ativa = fd.get("ativa") === "on";
  if (!existente) estado.musicas.push(m);
  renderizarMusicas(); mudou();
  toast(existente ? "Música atualizada." : "Música adicionada. Publique para colocar no ar.");
}

function atualizarCapa(musica, arquivo) {
  const anterior = musica.capa;
  const caminho = arquivo ? `audio/capas/${musica.id}.${extensao(arquivo)}` : null;
  if (anterior?.startsWith("audio/capas/") && anterior !== caminho && !estado.musicas.some((m) => m !== musica && m.capa === anterior)) {
    descartarArquivo(anterior);
    if (original.musicas.some((m) => m.capa === anterior)) {
      arquivosExcluir.add(anterior);
    }
    const url = urlsLocais.get(anterior);
    if (url) URL.revokeObjectURL(url);
    urlsLocais.delete(anterior);
  }
  if (arquivo) {
    const url = urlsLocais.get(caminho);
    if (url) URL.revokeObjectURL(url);
    guardarArquivo(caminho, arquivo);
    musica.capa = caminho;
  } else {
    delete musica.capa;
  }
}

$("#listaCapas").addEventListener("click", (e) => {
  const botao = e.target.closest("[data-capa-indice]");
  if (!botao) return;
  const musica = estado.musicas[Number(botao.dataset.capaIndice)];
  if (!musica) return;

  abrirModal("Editar capa", `
    <p class="sub">${escapar(musica.titulo)}</p>
    <label>Imagem da capa (JPG, PNG ou WebP, de preferência quadrada)
      <input type="file" name="capa" accept="image/jpeg,image/png,image/webp">
    </label>
    ${musica.capa ? '<label class="check"><input type="checkbox" name="remover"> Voltar à capa gerada pela rádio</label>' : ""}
  `, async (fd) => {
    const arquivo = fd.get("capa");
    if (!arquivo?.size && !fd.has("remover")) return;
    if (arquivo?.size) {
      const formatos = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      const formato = formatos[arquivo.type];
      if (!formato) { toast("Use uma imagem JPG, PNG ou WebP."); return false; }
      try {
        const imagem = await createImageBitmap(arquivo);
        imagem.close();
      } catch {
        toast("Não consegui abrir a imagem. Escolha outro arquivo.");
        return false;
      }
      atualizarCapa(musica, new File([arquivo], `capa.${formato}`, { type: arquivo.type }));
    } else {
      atualizarCapa(musica, null);
    }
    renderizarMusicas();
    renderizarCapas(estado.musicas, urlDe);
    mudou();
    $("#modal").addEventListener("close", () => {
      $(`[data-capa-indice="${botao.dataset.capaIndice}"]`)?.focus();
    }, { once: true });
    toast("Capa atualizada. Publique para exibi-la no player.");
  });
});

function editarMusica(i) {
  const m = estado.musicas[i];
  abrirModal("Editar música", camposMusica(m), (fd) => salvarMusica(fd, m));
}
$("#novaMusica").addEventListener("click", () => abrirModal("Nova música", camposMusica(), (fd) => salvarMusica(fd, null)));

/* confere as chaves do R2 antes de começar a enviar */
function armazenamentoPronto() {
  const r2 = lerR2();
  if (!usaR2(r2)) return true;
  try { validarCredenciaisR2(r2); basePublicaR2(r2); return true; }
  catch (e) {
    $$("dialog[open]").forEach((d) => d.close());
    toast(`${e.message} Nenhum áudio foi enviado.`, 7000);
    irPara("config", true);
    $("#formR2")?.scrollIntoView({ behavior: "smooth", block: "center" });
    const vazio = [...($("#formR2")?.elements || [])].find((el) => el.name && CAMPOS_R2.includes(el.name) && !el.value.trim());
    vazio?.focus();
    return false;
  }
}

let enviosAtivos = 0;
function mostrarEnvio(feitos, total) {
  let caixa = $("#progressoEnvio");
  if (!total) { caixa?.remove(); return; }
  if (!caixa) {
    caixa = document.createElement("div");
    caixa.id = "progressoEnvio";
    caixa.className = "progresso-envio";
    caixa.setAttribute("role", "status");
  }
  const destino = $$("dialog[open]").at(-1) || document.body;
  if (caixa.parentNode !== destino) destino.appendChild(caixa);
  caixa.innerHTML = `Enviando ${feitos} de ${total}<span><i style="width:${(feitos / total) * 100}%"></i></span>`;
}
document.addEventListener("close", (e) => {
  const caixa = e.target.querySelector?.("#progressoEnvio");
  if (caixa) document.body.appendChild(caixa);
}, true);

/* envia vários áudios, três por vez, e devolve os cadastros na ordem dos nomes dos arquivos */
async function carregarAudios(files, tipo, { reaproveitar = false, tipoVinheta = "identificacao", genero = "" } = {}) {
  const lista = [...files].filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|ogg|wav|aac|flac|opus)$/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
  if (!lista.length) { toast("Nenhum arquivo de áudio encontrado."); return []; }
  if ($("#publicarAgora").disabled) { toast("Aguarde a publicação terminar antes de enviar áudios."); return []; }
  if (enviosAtivos) { toast("Já existe um envio em andamento. Aguarde terminar."); return []; }
  if (!armazenamentoPronto()) return [];

  const vinheta = tipo === "vinheta";
  const colecao = vinheta ? estado.vinhetas : estado.musicas;
  const reservados = [];
  const prontos = new Array(lista.length);
  let feitos = 0, proximo = 0;

  async function enviarUm(k) {
    const f = lista[k];
    const nome = tituloDoArquivo(f.name);
    const duracao = await lerDuracao(f);
    if (!duracao) throw new Error("não consegui ler esse áudio");
    if (reaproveitar) {
      const igual = colecao.find((x) => normalizarGenero(x.titulo || x.nome) === normalizarGenero(nome) && Math.abs(x.duracao - duracao) < 0.5 && x.ativa !== false);
      if (igual) return igual;
    }
    const id = idUnico(nome, [...colecao, ...reservados]);
    reservados.push({ id });
    const { url } = await enviarAudio(f, `audio/${vinheta ? "vinhetas" : "musicas"}/${id}.${extensao(f)}`);
    const novo = vinheta
      ? { id, nome, tipo: tipoVinheta, arquivo: url, duracao, ativa: true }
      : { id, titulo: nome, artista: "", genero, modelo: "Suno", prompt: "", arquivo: url, duracao, ativa: true, adicionadaEm: new Date().toISOString().slice(0, 10) };
    colecao.push(novo);
    return novo;
  }
  async function trabalhador() {
    while (proximo < lista.length) {
      const k = proximo++;
      try { prontos[k] = await enviarUm(k); }
      catch (e) { toast(`Erro em ${lista[k].name}: ${e.message}`, 6000); }
      mostrarEnvio(++feitos, lista.length);
    }
  }
  enviosAtivos++;
  mostrarEnvio(0, lista.length);
  try { await Promise.all([trabalhador(), trabalhador(), trabalhador()]); }
  finally { enviosAtivos--; mostrarEnvio(0, 0); }
  if (vinheta) renderizarVinhetas(); else renderizarMusicas();
  mudou();
  return prontos.filter(Boolean);
}

async function adicionarVarias(files) {
  const fg = $("#filtroGenero").value;
  const { length: n } = await carregarAudios(files, "musica", { genero: fg === "__sem" ? "" : fg });
  if (n) toast(`${n} ${n === 1 ? "música adicionada" : "músicas adicionadas"}. Marque as faixas para definir o gênero de todas de uma vez.`, 4000);
}
$("#enviarMultiplas").addEventListener("click", () => $("#multiplas").click());
$("#multiplas").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; adicionarVarias(f); });
const area = $("#areaSoltar");
["dragenter", "dragover"].forEach((ev) => area.addEventListener(ev, (e) => { e.preventDefault(); area.classList.add("sobre"); }));
["dragleave", "drop"].forEach((ev) => area.addEventListener(ev, (e) => { e.preventDefault(); area.classList.remove("sobre"); }));
area.addEventListener("drop", (e) => adicionarVarias(e.dataTransfer.files));

$("#generoSelecionadas").addEventListener("submit", (e) => {
  e.preventDefault();
  const campo = e.currentTarget.elements.genero;
  const genero = campo.value.trim().toLowerCase();
  if (!genero) { toast("Escreva o gênero."); campo.focus(); return; }
  const n = selMusicas.size;
  selMusicas.forEach((m) => { m.genero = genero; });
  selMusicas.clear();
  campo.value = "";
  renderizarMusicas(); mudou();
  toast(`Gênero "${genero}" aplicado a ${n} ${n === 1 ? "faixa" : "faixas"}.`);
});

/* ---------- vinhetas ---------- */
const TIPOS_VINHETA = { identificacao: "identificação", abertura: "abertura de bloco", avulsa: "avulsa", informativo: "informativo" };
async function adicionarVinhetas(files) {
  const { length: n } = await carregarAudios(files, "vinheta", { tipoVinheta: $("#tipoVinhetasLote").value });
  if (n) toast(`${n} ${n === 1 ? "vinheta adicionada" : "vinhetas adicionadas"}. Publique para colocar no ar.`, 4000);
}
$("#enviarVinhetas").addEventListener("click", () => $("#multiplasVinhetas").click());
$("#multiplasVinhetas").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; adicionarVinhetas(f); });
const areaVinhetas = $("#areaVinhetas");
["dragenter", "dragover"].forEach((ev) => areaVinhetas.addEventListener(ev, (e) => { e.preventDefault(); areaVinhetas.classList.add("sobre"); }));
["dragleave", "drop"].forEach((ev) => areaVinhetas.addEventListener(ev, (e) => { e.preventDefault(); areaVinhetas.classList.remove("sobre"); }));
areaVinhetas.addEventListener("drop", (e) => adicionarVinhetas(e.dataTransfer.files));

function renderizarVinhetas() {
  const tb = $("#tabelaVinhetas");
  if (!estado.vinhetas.length) { tb.innerHTML = `<tr><td colspan="5" class="vazio">Sem vinhetas. A rádio toca só músicas.</td></tr>`; return; }
  tb.innerHTML = estado.vinhetas.map((v, i) => `
    <tr>
      <td><b>${escapar(v.nome)}</b>${arquivosNovos.has(v.arquivo) ? `<span class="novo">novo</span>` : ""}</td>
      <td><span class="tag">${TIPOS_VINHETA[v.tipo] || TIPOS_VINHETA.identificacao}</span>${vinhetaLonga(v) ? `<br><small>Mais de 2 min: fora da rotação automática</small>` : ""}</td>
      <td class="mono">${formatarTempo(v.duracao)}</td>
      <td><label class="chave"><input type="checkbox" ${v.ativa !== false ? "checked" : ""} data-vativa="${i}"><span></span></label></td>
      <td class="td-acoes">
        <button class="btn mini" data-vouvir="${i}">Ouvir</button>
        <button class="btn mini" data-veditar="${i}">Editar</button>
        <button class="btn mini perigo" data-vexcluir="${i}">Excluir</button>
      </td>
    </tr>`).join("");
}

function camposVinheta(v = {}) {
  return `
    <label>Arquivo de áudio ${v.id ? "(envie outro só se quiser trocar)" : "(obrigatório)"}<input type="file" name="arquivo" accept="audio/*" ${v.id ? "" : "required"}></label>
    <label>Nome<input name="nome" value="${escapar(v.nome || "")}" required placeholder="Ex.: Você está ouvindo a Rádio Prompt"></label>
    <label>Tipo<select name="tipo">
      <option value="identificacao">Identificação (toca a cada N músicas)</option>
      <option value="abertura" ${v.tipo === "abertura" ? "selected" : ""}>Abertura de bloco (toca quando muda o programa)</option>
      <option value="avulsa" ${v.tipo === "avulsa" ? "selected" : ""}>Avulsa (só toca onde você colocar, na grade ou em horário fixo)</option>
      <option value="informativo" ${v.tipo === "informativo" ? "selected" : ""}>Informativo (toca na rádio ao vivo, nunca na playlist do ouvinte)</option>
    </select></label>
    <label class="check"><input type="checkbox" name="ativa" ${v.ativa !== false ? "checked" : ""}> No ar</label>`;
}

async function salvarVinheta(fd, existente) {
  const v = existente || { id: idUnico(fd.get("nome"), estado.vinhetas) };
  const arquivo = fd.get("arquivo");
  if (arquivo && arquivo.size) {
    const duracao = await lerDuracao(arquivo);
    if (!duracao) { toast("Não consegui ler esse áudio."); return false; }
    const btn = $("#modalSalvar");
    btn.textContent = "Enviando...";
    try {
      const { url } = await enviarAudio(arquivo, `audio/vinhetas/${v.id}.${extensao(arquivo)}`);
      if (v.arquivo !== url) descartarArquivo(v.arquivo);
      v.arquivo = url;
      v.duracao = duracao;
    } catch (e) {
      toast(e.message, 5000); return false;
    } finally { btn.textContent = "Salvar"; }
  }
  v.nome = String(fd.get("nome")).trim();
  v.tipo = fd.get("tipo");
  v.ativa = fd.get("ativa") === "on";
  if (!existente) estado.vinhetas.push(v);
  renderizarVinhetas(); mudou();
}

$("#novaVinheta").addEventListener("click", () => abrirModal("Nova vinheta", camposVinheta(), (fd) => salvarVinheta(fd, null)));
$("#tabelaVinhetas").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.vouvir !== undefined) ouvir(estado.vinhetas[b.dataset.vouvir].arquivo, b);
  if (b.dataset.veditar !== undefined) { const v = estado.vinhetas[b.dataset.veditar]; abrirModal("Editar vinheta", camposVinheta(v), (fd) => salvarVinheta(fd, v)); }
  if (b.dataset.vexcluir !== undefined) {
    const v = estado.vinhetas[b.dataset.vexcluir];
    if (!confirm(`Excluir a vinheta "${v.nome}"?`)) return;
    descartarArquivo(v.arquivo);
    estado.vinhetas.splice(Number(b.dataset.vexcluir), 1);
    renderizarVinhetas(); mudou();
  }
});
$("#tabelaVinhetas").addEventListener("change", (e) => {
  const i = e.target.dataset.vativa;
  if (i === undefined) return;
  estado.vinhetas[i].ativa = e.target.checked; mudou();
});

/* ---------- programas ---------- */
function renderizarProgramas() {
  const cont = $("#listaProgramas");
  if (!estado.programas.length) {
    cont.innerHTML = `<div style="padding:32px;text-align:center;color:var(--suave)">Nenhum programa cadastrado. Clique em Novo programa.</div>`;
    return;
  }
  cont.innerHTML = estado.programas.map((p, pi) => {
    const eps = (p.episodios || []);
    const epsHtml = eps.length
      ? `<div class="programa-episodios">
          <div class="tabela-wrap" style="border:0;border-radius:0">
            <table class="tabela">
              <thead><tr><th>Episódio</th><th>Duração</th><th>No ar</th><th></th></tr></thead>
              <tbody>${eps.map((ep, ei) => `
                <tr>
                  <td><b>${escapar(ep.titulo)}</b>${ep.arquivo?.startsWith("http") ? `<span class="novo" style="color:var(--lilas);border-color:#b9a6ff55">R2</span>` : (arquivosNovos.has(ep.arquivo) ? `<span class="novo">novo</span>` : "")}</td>
                  <td class="mono">${formatarTempo(ep.duracao)}</td>
                  <td><label class="chave"><input type="checkbox" ${ep.ativa !== false ? "checked" : ""} data-ep-ativa="${pi}-${ei}"><span></span></label></td>
                  <td class="td-acoes">
                    <button class="btn mini" data-ep-ouvir="${pi}-${ei}">Ouvir</button>
                    <button class="btn mini" data-ep-editar="${pi}-${ei}">Editar</button>
                    <button class="btn mini perigo" data-ep-excluir="${pi}-${ei}">Excluir</button>
                  </td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
          <div class="ep-acoes-linha"><button class="btn fantasma mini" data-novo-ep="${pi}">+ Novo episódio</button></div>
        </div>`
      : `<div class="programa-episodios"><div class="ep-acoes-linha" style="color:var(--suave);font-size:.85rem">Sem episódios ainda. <button class="btn fantasma mini" data-novo-ep="${pi}" style="margin-left:8px">+ Adicionar episódio</button></div></div>`;
    return `<div class="programa-card" data-pi="${pi}">
      <div class="programa-cabecalho">
        <div class="programa-info">
          <strong>${escapar(p.nome)}</strong>
          <span>${escapar(p.apresentador || "")}</span>
          ${p.descricao ? `<div class="dica" style="margin-top:4px">${escapar(p.descricao)}</div>` : ""}
        </div>
        <div class="programa-acoes">
          <span class="tag">${eps.length} ep.</span>
          <label class="chave"><input type="checkbox" ${p.ativa !== false ? "checked" : ""} data-p-ativa="${pi}"><span></span></label>
          <button class="btn mini" data-p-editar="${pi}">Editar</button>
          <button class="btn mini perigo" data-p-excluir="${pi}">Excluir</button>
        </div>
      </div>
      ${epsHtml}
    </div>`;
  }).join("");
}

function camposPrograma(p = {}) {
  return `
    <label>Nome do programa<input name="nome" value="${escapar(p.nome || "")}" required></label>
    <label>Apresentador / Host<input name="apresentador" value="${escapar(p.apresentador || "")}"></label>
    <label>Descrição<textarea name="descricao">${escapar(p.descricao || "")}</textarea></label>
    <label class="check"><input type="checkbox" name="ativa" ${p.ativa !== false ? "checked" : ""}> No ar</label>`;
}

function camposEpisodio(ep = {}) {
  const enviarR2 = usaR2();
  return `
    <label>Arquivo de áudio ${ep.id ? "(opcional: envie outro para trocar)" : "(obrigatório)"}${enviarR2 ? " · armazenamento R2" : ""}<input type="file" name="arquivo" accept="audio/*" ${ep.id ? "" : "required"}></label>
    <label>Título<input name="titulo" value="${escapar(ep.titulo || "")}" required></label>
    <label class="check"><input type="checkbox" name="ativa" ${ep.ativa !== false ? "checked" : ""}> No ar</label>`;
}

async function salvarPrograma(fd, existente) {
  const p = existente || { id: idUnico(fd.get("nome"), estado.programas), episodios: [] };
  p.nome = String(fd.get("nome")).trim();
  p.apresentador = String(fd.get("apresentador")).trim();
  p.descricao = String(fd.get("descricao")).trim();
  p.ativa = fd.get("ativa") === "on";
  if (!existente) estado.programas.push(p);
  renderizarProgramas(); mudou();
}

async function salvarEpisodio(fd, programa, existente) {
  const ep = existente || { id: idUnico(fd.get("titulo"), programa.episodios || []) };
  const arquivo = fd.get("arquivo");
  if (arquivo && arquivo.size) {
    const duracao = await lerDuracao(arquivo);
    if (!duracao) { toast("Não consegui ler esse áudio."); return false; }
    const caminho = `audio/programas/${programa.id}/${ep.id}.${extensao(arquivo)}`;
    const btn = $("#modalSalvar");
    btn.textContent = "Enviando...";
    try {
      const r = await enviarAudio(arquivo, caminho);
      if (ep.arquivo && !ep.arquivo.startsWith("http")) descartarArquivo(ep.arquivo);
      ep.arquivo = r.url;
      ep.duracao = duracao;
    } catch (e) {
      toast(e.message, 5000); return false;
    } finally { btn.textContent = "Salvar"; }
  }
  ep.titulo = String(fd.get("titulo")).trim();
  ep.ativa = fd.get("ativa") === "on";
  if (!ep.adicionadoEm) ep.adicionadoEm = new Date().toISOString().slice(0, 10);
  if (!existente) {
    if (!programa.episodios) programa.episodios = [];
    programa.episodios.push(ep);
  }
  renderizarProgramas(); mudou();
}

$("#novoPrograma").addEventListener("click", () => abrirModal("Novo programa", camposPrograma(), (fd) => salvarPrograma(fd, null)));

$("#listaProgramas").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const pi = b.dataset.pEditar !== undefined ? Number(b.dataset.pEditar)
    : b.dataset.pExcluir !== undefined ? Number(b.dataset.pExcluir)
    : b.dataset.novoEp !== undefined ? Number(b.dataset.novoEp) : null;

  if (b.dataset.pEditar !== undefined) {
    const p = estado.programas[pi];
    abrirModal("Editar programa", camposPrograma(p), (fd) => salvarPrograma(fd, p));
    return;
  }
  if (b.dataset.pExcluir !== undefined) {
    const p = estado.programas[pi];
    if (!confirm(`Excluir o programa "${p.nome}" e todos os episódios?`)) return;
    estado.programas.splice(pi, 1);
    renderizarProgramas(); mudou();
    return;
  }
  if (b.dataset.novoEp !== undefined) {
    const p = estado.programas[pi];
    abrirModal(`Novo episódio: ${p.nome}`, camposEpisodio(), (fd) => salvarEpisodio(fd, p, null));
    return;
  }

  // episode actions: data-ep-ouvir, data-ep-editar, data-ep-excluir
  const epKey = b.dataset.epOuvir || b.dataset.epEditar || b.dataset.epExcluir;
  if (!epKey) return;
  const [ePi, eEi] = epKey.split("-").map(Number);
  const prog = estado.programas[ePi];
  const ep = prog.episodios[eEi];

  if (b.dataset.epOuvir !== undefined) { ouvir(ep.arquivo, b); return; }
  if (b.dataset.epEditar !== undefined) {
    abrirModal(`Editar episódio: ${prog.nome}`, camposEpisodio(ep), (fd) => salvarEpisodio(fd, prog, ep));
    return;
  }
  if (b.dataset.epExcluir !== undefined) {
    if (!confirm(`Excluir o episódio "${ep.titulo}"?`)) return;
    if (!ep.arquivo?.startsWith("http")) descartarArquivo(ep.arquivo);
    prog.episodios.splice(eEi, 1);
    renderizarProgramas(); mudou();
  }
});

$("#listaProgramas").addEventListener("change", (e) => {
  const pi = e.target.dataset.pAtiva;
  if (pi !== undefined) { estado.programas[Number(pi)].ativa = e.target.checked; mudou(); return; }
  const epKey = e.target.dataset.epAtiva;
  if (epKey) {
    const [ePi, eEi] = epKey.split("-").map(Number);
    estado.programas[ePi].episodios[eEi].ativa = e.target.checked; mudou();
  }
});

/* ---------- grade ---------- */
function validarHora(h) { return /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(h); }

function diasSemanaHtml(selecionados = []) {
  return `<div class="dias-semana">${DIAS_NOMES.map((d) => `<label><input type="checkbox" data-dia="${d}" ${selecionados.includes(d) ? "checked" : ""}> ${DIAS_LABELS[d]}</label>`).join("")}</div>`;
}

const gradeSemanal = configurarGradeSemanal({
  lerEstado: () => estado, lerPublicado: () => original, mudou: () => mudou(), avisar: toast, ouvir, abrirModal, carregarAudios,
});

function analisarGrade() {
  const alertas = estado.grade.filter((b) => !validarHora(b.inicio) || !validarHora(b.fim)).map((b) => `O bloco "${b.nome}" tem horário inválido.`);
  // confere os 7 dias: bloco de dia específico tem prioridade sobre o de todos os dias
  const p = new Programacao(estado);
  const avisos = new Map();
  for (let k = 0; k < 7; k++) {
    const data = `2027-02-0${k + 1}`; // semana qualquer que começa numa segunda
    for (const { bloco, ini, fim } of p.trechosDoDia(data)) {
      if (!bloco._livre) continue;
      const faixa = `${segParaHora(ini)} às ${fim === DIA ? "24:00" : segParaHora(fim)}`;
      avisos.set(faixa, [...(avisos.get(faixa) || []), DIAS_LABELS[DIAS_NOMES[(k + 1) % 7]]]);
    }
  }
  for (const [faixa, dias] of avisos) alertas.push(`Sem bloco das ${faixa} (${dias.length === 7 ? "todos os dias" : dias.join(", ")}): toca todas as músicas.`);
  const cont = contagemPorGenero();
  for (const b of estado.grade) {
    if (b.tipo === "programa") continue;
    const total = (b.generos || []).reduce((s, g) => s + (cont[normalizarGenero(g)] || 0), 0);
    if (!total) alertas.push(`Bloco "${b.nome}" não tem músicas dos gêneros escolhidos.`);
    else if (total < 4) alertas.push(`Bloco "${b.nome}" tem só ${total} música(s). Vai repetir bastante.`);
  }
  return alertas;
}

function renderizarPreviaGrade() {
  gradeSemanal.renderizarDepois();
  const alertas = analisarGrade();
  $("#alertasGrade").innerHTML = alertas.length
    ? alertas.map((a) => `<div class="alerta">${escapar(a)}</div>`).join("")
    : `<div class="alerta ok">Grade configurada.</div>`;
  const cont = contagemPorGenero();
  $("#generosDisponiveis").innerHTML = Object.keys(cont).length
    ? Object.entries(cont).sort().map(([g, n]) => `<span class="tag">${escapar(g || "sem gênero")} · ${n}</span>`).join(" ")
    : "nenhum ainda";
}

function chipsGeneros(b) {
  const cont = contagemPorGenero();
  return (b.generos || []).map((g) => {
    const n = cont[normalizarGenero(g)] || 0;
    return `<span class="tag ${n ? "" : "zero"}">${escapar(g)} · ${n}</span>`;
  }).join("");
}

function programasOptions(selecionado) {
  return estado.programas.map((p) => `<option value="${escapar(p.id)}" ${p.id === selecionado ? "selected" : ""}>${escapar(p.nome)}</option>`).join("");
}

function renderizarGrade() {
  const cont = $("#listaGrade");
  cont.innerHTML = estado.grade.map((b, i) => {
    const ePrograma = b.tipo === "programa";
    return `
    <div class="bloco-edit" data-i="${i}">
      <label>Nome do bloco<input data-campo="nome" value="${escapar(b.nome)}"></label>
      <label>Início<input data-campo="inicio" value="${escapar(b.inicio)}" placeholder="06:00" maxlength="5"></label>
      <label>Fim<input data-campo="fim" value="${escapar(b.fim)}" placeholder="10:00" maxlength="5"></label>
      <label>Tipo<select data-campo="tipo" class="bloco-tipo">
        <option value="" ${!ePrograma ? "selected" : ""}>Musical</option>
        <option value="programa" ${ePrograma ? "selected" : ""}>Programa</option>
      </select></label>
      <button class="btn mini perigo" data-remover="${i}" style="align-self:start">Remover</button>
      ${ePrograma
        ? `<label style="grid-column:1/-2">Programa<select data-campo="programaId">${programasOptions(b.programaId)}</select></label>`
        : `<label style="grid-column:1/-2">Gêneros (separe por vírgula)<input data-campo="generos" list="dlGenerosGrade" value="${escapar((b.generos || []).join(", "))}"><div class="gs">${chipsGeneros(b)}</div></label>`
      }
      <label style="grid-column:1/-1">Dias da semana (vazio = todos os dias)
        ${diasSemanaHtml(b.diasDaSemana || [])}
      </label>
      <textarea data-campo="descricao" style="grid-column:1/-1" placeholder="Descrição">${escapar(b.descricao || "")}</textarea>
    </div>`;
  }).join("") + datalist("dlGenerosGrade", generosConhecidos());
  renderizarPreviaGrade();
}

$("#listaGrade").addEventListener("input", (e) => {
  const campo = e.target.dataset.campo;
  if (!campo) return;
  const caixa = e.target.closest(".bloco-edit");
  const b = estado.grade[caixa.dataset.i];
  if (campo === "generos") {
    b.generos = e.target.value.split(",").map((g) => g.trim().toLowerCase()).filter(Boolean);
    caixa.querySelector(".gs").innerHTML = chipsGeneros(b);
  } else if (campo === "tipo") {
    b.tipo = e.target.value || undefined;
    if (b.tipo === "programa") { b.generos = []; } else { delete b.programaId; }
    renderizarGrade(); return;
  } else {
    b[campo] = e.target.value;
  }
  if (campo === "nome" && !original.grade.some((x) => x.id === b.id)) b.id = idUnico(b.nome, estado.grade.filter((x) => x !== b));
  renderizarPreviaGrade(); mudou();
});

$("#listaGrade").addEventListener("change", (e) => {
  if (e.target.dataset.dia !== undefined) {
    const caixa = e.target.closest(".bloco-edit");
    const b = estado.grade[caixa.dataset.i];
    const checked = $$("[data-dia]", caixa).filter((cb) => cb.checked).map((cb) => cb.dataset.dia);
    b.diasDaSemana = checked;
    renderizarPreviaGrade(); mudou();
  }
});

$("#listaGrade").addEventListener("click", (e) => {
  const i = e.target.dataset.remover;
  if (i === undefined) return;
  if (!confirm(`Remover o bloco "${estado.grade[i].nome}"?`)) return;
  estado.grade.splice(Number(i), 1);
  renderizarGrade(); mudou();
});

$("#novoBloco").addEventListener("click", () => {
  const ultimo = estado.grade[estado.grade.length - 1];
  estado.grade.push({ id: idUnico("novo-bloco", estado.grade), nome: "Novo bloco", inicio: ultimo ? ultimo.fim : "00:00", fim: "24:00", generos: [], diasDaSemana: [], descricao: "" });
  renderizarGrade(); mudou();
  $("#blocosAutomaticos").open = true;
  const novo = $("#listaGrade .bloco-edit:last-of-type");
  novo?.scrollIntoView({ block: "center" });
  novo?.querySelector("input")?.select();
});


/* ---------- horários fixos ---------- */
const TIPOS_AGENDA = { musica: "Música", vinheta: "Vinheta", episodio: "Episódio de programa" };

function opcoesItemAgenda(a) {
  const sel = (v) => (v ? "selected" : "");
  if (a.tipo === "vinheta") {
    if (!estado.vinhetas.length) return `<option value="">Nenhuma vinheta cadastrada</option>`;
    return `<option value="">Escolha a vinheta</option>` + estado.vinhetas.map((v) =>
      `<option value="${escapar(v.id)}" ${sel(v.id === a.refId)}>${escapar(v.nome)} (${formatarTempo(v.duracao)})</option>`).join("");
  }
  if (a.tipo === "episodio") {
    const progs = estado.programas.filter((p) => (p.episodios || []).length);
    if (!progs.length) return `<option value="">Nenhum episódio cadastrado</option>`;
    return `<option value="">Escolha o episódio</option>` + progs.map((p) => `<optgroup label="${escapar(p.nome)}">${p.episodios.map((e) =>
      `<option value="${escapar(p.id)}::${escapar(e.id)}" ${sel(p.id === a.programaId && e.id === a.refId)}>${escapar(e.titulo)} (${formatarTempo(e.duracao)})</option>`).join("")}</optgroup>`).join("");
  }
  if (!estado.musicas.length) return `<option value="">Nenhuma música cadastrada</option>`;
  const lista = estado.musicas.slice().sort((x, y) => String(x.titulo).localeCompare(String(y.titulo), "pt-BR"));
  return `<option value="">Escolha a música</option>` + lista.map((m) =>
    `<option value="${escapar(m.id)}" ${sel(m.id === a.refId)}>${escapar(m.titulo)}${m.genero ? ` · ${escapar(m.genero)}` : ""} (${formatarTempo(m.duracao)})</option>`).join("");
}

function itemAgendaExiste(a) {
  if (a.tipo === "vinheta") return estado.vinhetas.some((v) => v.id === a.refId);
  if (a.tipo === "episodio") return estado.programas.some((p) => p.id === a.programaId && (p.episodios || []).some((e) => e.id === a.refId));
  return estado.musicas.some((m) => m.id === a.refId);
}

function renderizarAgenda() {
  const lista = estado.agendamentos || (estado.agendamentos = []);
  const cont = $("#listaAgenda");
  if (!cont) return;
  const ordem = lista.map((a, i) => i).sort((x, y) => horaParaSeg(lista[x].hora) - horaParaSeg(lista[y].hora));
  cont.innerHTML = ordem.length ? ordem.map((i) => {
    const a = lista[i];
    const faltando = a.refId && !itemAgendaExiste(a);
    return `
    <div class="agenda-item ${a.ativo === false ? "inativo" : ""}" data-i="${i}">
      <label>Hora<input type="time" data-campo="hora" value="${escapar(a.hora || "")}" required></label>
      <label>Tipo<select data-campo="tipo">${Object.entries(TIPOS_AGENDA).map(([v, n]) => `<option value="${v}" ${a.tipo === v ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="largo">O que toca<select data-campo="item">${opcoesItemAgenda(a)}</select>${faltando ? `<span class="aviso-agenda">O item escolhido foi removido. Escolha outro.</span>` : ""}</label>
      <label>Como entra<select data-campo="modo">
        <option value="exato" ${a.modo !== "depois" ? "selected" : ""}>Na hora exata</option>
        <option value="depois" ${a.modo === "depois" ? "selected" : ""}>Após a música que estiver tocando</option>
      </select></label>
      <div class="acoes-agenda">
        <label class="check"><input type="checkbox" data-campo="ativo" ${a.ativo !== false ? "checked" : ""}> No ar</label>
        <button class="btn mini perigo" data-remover-agenda="${i}">Remover</button>
      </div>
      <div class="linha-extra">
        <label>Dias da semana (nenhum marcado = todos os dias)${diasSemanaHtml(a.dias || [])}</label>
        <label>A partir de (opcional)<input type="date" data-campo="dataInicio" value="${escapar(a.dataInicio || "")}"></label>
        <label>Até (opcional)<input type="date" data-campo="dataFim" value="${escapar(a.dataFim || "")}"></label>
      </div>
    </div>`;
  }).join("") : `<p class="vazio">Nenhum horário fixo ainda. Clique em "Novo horário" para marcar a hora exata de uma música, vinheta ou episódio.</p>`;
  renderizarPreviaAgenda();
}

function renderizarPreviaAgenda() {
  const alvo = $("#previaAgenda");
  if (!alvo) return;
  const dataEl = $("#agendaData");
  const p = new Programacao(estado);
  if (!dataEl.value) dataEl.value = p.partesNoFuso(Date.now()).data;
  const linha = p.linhaDoDia(dataEl.value);
  const fixos = linha.filter((x) => x._fixo);
  if (!fixos.length) {
    alvo.innerHTML = `<tr><td colspan="4" class="vazio">Nenhum horário fixo nesse dia.</td></tr>`;
    return;
  }
  const hms = (seg) => `${segParaHora(seg)}:${String(Math.floor(seg % 60)).padStart(2, "0")}`;
  alvo.innerHTML = fixos.map((x) => {
    const dif = Math.round(x.inicio - x.horaMarcada);
    const nota = Math.abs(dif) <= 1 ? "na hora certa" : dif < 0 ? `${-dif} s antes` : `${Math.floor(dif / 60) ? Math.floor(dif / 60) + " min " : ""}${dif % 60} s depois`;
    return `<tr>
      <td class="mono">${segParaHora(x.horaMarcada)}</td>
      <td class="mono">${hms(x.inicio)}</td>
      <td>${escapar(x.ref.titulo || x.ref.nome)} <span class="dica">· ${x.tipo === "vinheta" ? "vinheta" : x.ref._episodio ? "episódio" : "música"}</span></td>
      <td>${nota}</td></tr>`;
  }).join("");
}

$("#listaAgenda").addEventListener("change", (e) => {
  const caixa = e.target.closest(".agenda-item");
  if (!caixa) return;
  const a = estado.agendamentos[caixa.dataset.i];
  if (e.target.dataset.dia !== undefined) {
    a.dias = $$("[data-dia]", caixa).filter((cb) => cb.checked).map((cb) => cb.dataset.dia);
  } else {
    const campo = e.target.dataset.campo;
    if (!campo) return;
    if (campo === "tipo") { a.tipo = e.target.value; delete a.refId; delete a.programaId; renderizarAgenda(); mudou(); return; }
    if (campo === "item") {
      if (a.tipo === "episodio") { const [pid, eid] = e.target.value.split("::"); a.programaId = pid || undefined; a.refId = eid || undefined; }
      else a.refId = e.target.value || undefined;
    } else if (campo === "ativo") {
      a.ativo = e.target.checked;
      caixa.classList.toggle("inativo", !a.ativo);
    } else if (campo === "dataInicio" || campo === "dataFim") {
      if (e.target.value) a[campo] = e.target.value; else delete a[campo];
    } else {
      a[campo] = e.target.value;
    }
    if (campo === "hora") { renderizarAgenda(); mudou(); return; }
  }
  renderizarPreviaAgenda(); mudou();
});

$("#listaAgenda").addEventListener("click", (e) => {
  const i = e.target.dataset.removerAgenda;
  if (i === undefined) return;
  const a = estado.agendamentos[i];
  if (!confirm(`Remover o horário fixo das ${a.hora || "--:--"}?`)) return;
  estado.agendamentos.splice(Number(i), 1);
  renderizarAgenda(); mudou();
});

$("#novoAgendamento").addEventListener("click", () => {
  const lista = estado.agendamentos || (estado.agendamentos = []);
  lista.push({ id: idUnico(`fixo-${Date.now().toString(36)}`, lista), hora: "12:00", tipo: "musica", modo: "exato", dias: [], ativo: true });
  renderizarAgenda(); mudou();
  $$("#listaAgenda .agenda-item").find((el) => Number(el.dataset.i) === lista.length - 1)?.querySelector("[data-campo=item]")?.focus();
});
$("#agendaData").addEventListener("change", renderizarPreviaAgenda);

/* ---------- simulador ---------- */
function hojeNoFuso() {
  const p = new Programacao(estado);
  return p.partesNoFuso(Date.now());
}

function simular() {
  const dataEl = $("#simData"), horaEl = $("#simHora");
  if (!dataEl.value) { const h = hojeNoFuso(); dataEl.value = h.data; horaEl.value = segParaHora(h.seg); }
  const p = new Programacao(estado);
  const linha = p.linhaDoDia(dataEl.value);
  const seg = horaParaSeg(horaEl.value || "00:00");
  const tocadas = {};
  linha.forEach((x) => { if (x.tipo === "musica") tocadas[x.ref.id] = (tocadas[x.ref.id] || 0) + 1; });
  const maxRep = Math.max(0, ...Object.values(tocadas));
  const distintas = Object.keys(tocadas).length;
  $("#simStats").innerHTML = `
    <div><b>${linha.filter((x) => x.tipo === "musica").length}</b><span>músicas/episódios no dia</span></div>
    <div><b>${distintas}</b><span>faixas diferentes</span></div>
    <div><b>${maxRep}x</b><span>maior repetição</span></div>
    <div><b>${linha.filter((x) => x.tipo === "vinheta").length}</b><span>vinhetas</span></div>`;
  let ini = linha.findIndex((x) => x.fim > seg);
  if (ini < 0) ini = 0;
  const agora = p.noAr();
  const nomeBloco = (id) => (p.grade.find((b) => b.id === id) || { nome: "Programação livre" }).nome;
  $("#simTabela").innerHTML = linha.slice(ini, ini + 60).map((x, k) => {
    const atual = agora && agora.data === dataEl.value && agora.indice === ini + k;
    return `<tr class="${x.tipo === "vinheta" ? "linha-vinheta" : ""} ${atual ? "linha-atual" : ""}">
      <td class="mono">${segParaHora(x.inicio)}${atual ? " · agora" : ""}</td>
      <td>${x.tipo === "musica" ? (x.ref._episodio ? "episódio" : "música") : "vinheta"}${x._fixo ? ` <span class="tag fixo">fixo ${segParaHora(x.horaMarcada)}</span>` : ""}</td>
      <td>${escapar(x.ref.titulo || x.ref.nome)}${x.ref.artista ? ` <span class="dica">· ${escapar(x.ref.artista)}</span>` : ""}</td>
      <td>${escapar(nomeBloco(x.blocoId))}</td>
      <td class="mono">${formatarTempo(x.ref.duracao)}</td></tr>`;
  }).join("") || `<tr><td colspan="5" class="vazio">Cadastre músicas para ver a programação.</td></tr>`;
}
$("#simData").addEventListener("change", simular);
$("#simHora").addEventListener("change", simular);
$("#simAgora").addEventListener("click", () => { $("#simData").value = ""; simular(); });

/* ---------- configurações ---------- */
function renderizarConfig() {
  for (const el of $$("#formConfig [name], #formIdentidade [name]")) {
    if (!el.name) continue;
    if (el.type === "checkbox") el.checked = estado.config[el.name] !== false;
    else el.value = estado.config[el.name] ?? el.defaultValue;
  }
}
function alterarConfig(e) {
  const el = e.target;
  if (!estado || !el.name) return;
  estado.config[el.name] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value;
  if (e.currentTarget.id === "formIdentidade") renderizarMarca(estado.config);
  mudou();
}
for (const form of $$("#formConfig, #formIdentidade")) {
  form.addEventListener("input", alterarConfig);
  form.addEventListener("submit", (e) => e.preventDefault());
}
configurarIdentidade(toast);
animarVisor($("#visorRadio"));

/* ---------- GitHub ---------- */
const CHAVE_GH = "radioPrompt.github";
function lerGithub() { try { return JSON.parse(localStorage.getItem(CHAVE_GH)) || {}; } catch (e) { return {}; } }
function salvarGithub(cfg) { try { localStorage.setItem(CHAVE_GH, JSON.stringify(cfg)); } catch (e) {} }
function preencherGithub() {
  const cfg = lerGithub();
  const f = $("#formGithub");
  if (!cfg.dono || !cfg.repo) {
    const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
    if (m) { cfg.dono = cfg.dono || m[1]; cfg.repo = cfg.repo || location.pathname.split("/").filter(Boolean)[0] || `${m[1]}.github.io`; }
  }
  for (const k of ["dono", "repo", "branch", "token"]) if (cfg[k]) f.elements[k].value = cfg[k];
}
$("#formGithub").addEventListener("input", () => {
  const f = $("#formGithub");
  salvarGithub({ dono: f.dono.value.trim(), repo: f.repo.value.trim(), branch: f.branch.value.trim() || "main", token: f.token.value.trim() });
});
$("#esquecerToken").addEventListener("click", () => {
  const cfg = lerGithub(); delete cfg.token; salvarGithub(cfg);
  $("#formGithub").token.value = ""; toast("Token apagado deste navegador.");
});

function log(txt) {
  const el = $("#logPublicar");
  el.textContent += `${new Date().toLocaleTimeString("pt-BR")}  ${txt}\n`;
  el.scrollTop = el.scrollHeight;
}

async function gh(caminho, opcoes = {}) {
  const cfg = lerGithub();
  if (!cfg.dono || !cfg.repo || !cfg.token) throw new Error("Preencha usuário, repositório e token.");
  const r = await fetch(`https://api.github.com/repos/${cfg.dono}/${cfg.repo}${caminho}`, {
    ...opcoes,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: opcoes.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opcoes.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!r.ok) {
    let msg = `${r.status}`;
    try { msg += ` ${(await r.json()).message}`; } catch (e) {}
    if (r.status === 401) msg += " (token inválido ou expirado)";
    if (r.status === 403) msg += " (token sem permissão de escrita)";
    if (r.status === 404) msg += " (repositório não encontrado)";
    if (r.status === 409) msg += " (repositório vazio: crie com um README)";
    throw new Error(msg);
  }
  return opcoes.raw ? r.text() : r.status === 204 ? null : r.json();
}

$("#testarGithub").addEventListener("click", async () => {
  try {
    const repo = await gh("");
    const pode = repo.permissions && repo.permissions.push;
    log(`Conectado a ${repo.full_name}. ${pode ? "Permissão de escrita confirmada." : "Sem permissão de escrita."}`);
    toast(pode ? "Conexão funcionando." : "Conectou, mas sem permissão de escrita.");
  } catch (e) { log(`Erro: ${e.message}`); toast("Falhou. Veja o registro abaixo."); }
});

function base64DeBytes(bytes) {
  let bin = "";
  const passo = 0x8000;
  for (let i = 0; i < bytes.length; i += passo) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + passo));
  return btoa(bin);
}

async function publicar() {
  if ($("#importarR2").disabled) { toast("Aguarde a importação do R2 antes de publicar."); return; }
  if (enviosAtivos) { toast("Aguarde o envio dos áudios terminar antes de publicar."); return; }
  const p = pendencias();
  if (!p.length) { toast("Nada para publicar."); return; }
  const cfg = lerGithub();
  const btn = $("#publicarAgora");
  btn.disabled = true;
  $("#logPublicar").textContent = "";
  try {
    const branch = cfg.branch || "main";
    log(`Lendo a branch ${branch}...`);
    const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
    const commitBase = await gh(`/git/commits/${ref.object.sha}`);
    const arvore = [];

    for (const [caminho, file] of arquivosNovos) {
      log(`Enviando ${caminho} (${(file.size / 1048576).toFixed(1)} MB)...`);
      const conteudo = base64DeBytes(new Uint8Array(await file.arrayBuffer()));
      const blob = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: conteudo, encoding: "base64" }) });
      arvore.push({ path: caminho, mode: "100644", type: "blob", sha: blob.sha });
    }
    for (const [k, caminho] of Object.entries(ARQ_DADOS)) {
      if (JSON.stringify(estado[k]) === JSON.stringify(original[k])) continue;
      log(`Atualizando ${caminho}...`);
      const texto = JSON.stringify(estado[k], null, 2) + "\n";
      const blob = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: base64DeBytes(new TextEncoder().encode(texto)), encoding: "base64" }) });
      arvore.push({ path: caminho, mode: "100644", type: "blob", sha: blob.sha });
    }
    for (const caminho of arquivosExcluir) {
      log(`Removendo ${caminho}...`);
      arvore.push({ path: caminho, mode: "100644", type: "blob", sha: null });
    }

    const novaArvore = await gh("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: commitBase.tree.sha, tree: arvore }) });
    const resumo = [];
    if (JSON.stringify(estado.musicas) !== JSON.stringify(original.musicas)) resumo.push("músicas");
    if (JSON.stringify(estado.programas) !== JSON.stringify(original.programas)) resumo.push("programas");
    if (JSON.stringify(estado.vinhetas) !== JSON.stringify(original.vinhetas)) resumo.push("vinhetas");
    if (JSON.stringify(estado.roteiros) !== JSON.stringify(original.roteiros)) resumo.push("roteiros da semana");
    if (JSON.stringify(estado.grade) !== JSON.stringify(original.grade)) resumo.push("grade");
    if (JSON.stringify(estado.agendamentos) !== JSON.stringify(original.agendamentos)) resumo.push("horários fixos");
    if (JSON.stringify(estado.noticias) !== JSON.stringify(original.noticias)) resumo.push("notícias");
    if (arquivosExcluir.size) resumo.push(`${arquivosExcluir.size} arquivo(s) removido(s)`);
    const commit = await gh("/git/commits", {
      method: "POST",
      body: JSON.stringify({ message: `Estúdio Rádio Prompt: ${resumo.join(", ") || "atualização"}`, tree: novaArvore.sha, parents: [ref.object.sha] }),
    });
    await gh(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });

    original = clonar(estado);
    arquivosNovos.clear();
    arquivosExcluir.clear();
    log("Publicado. GitHub Pages atualiza em 1 a 2 minutos; ouvintes recebem a nova grade em até 10 minutos.");
    toast("Publicado com sucesso.");
    renderizarMusicas(); renderizarVinhetas(); renderizarProgramas(); renderizarNoticias(); atualizarPendentes();
  } catch (e) {
    log(`Erro: ${e.message}`);
    toast("Publicação falhou. Nada foi alterado.", 4000);
  } finally { btn.disabled = false; }
}
$("#publicarAgora").addEventListener("click", publicar);

$("#baixarDados").addEventListener("click", () => {
  for (const [k, caminho] of Object.entries(ARQ_DADOS)) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(estado[k], null, 2)], { type: "application/json" }));
    a.download = caminho.split("/").pop();
    a.click();
  }
});

window.addEventListener("beforeunload", (e) => {
  if (estado && (enviosAtivos || pendencias().length)) { e.preventDefault(); e.returnValue = ""; }
});

/* ---------- notícias (Giro Prompt) ---------- */
const CATEGORIAS_NOTICIA = ["Notícia", "Curiosidade", "Atualidade", "Sobre a rádio", "Música e IA", "Bastidores"];

function renderizarNoticias() {
  const lista = estado.noticias || (estado.noticias = []);
  const ativas = lista.filter((n) => n.ativa !== false).length;
  $("#resumoNoticias").textContent = lista.length
    ? `${lista.length} ${lista.length === 1 ? "item cadastrado" : "itens cadastrados"}, ${ativas} no ar. Eles giram no painel "Giro Prompt" do site.`
    : 'Nenhuma notícia ainda. Clique em "Nova notícia" para começar.';
  const tb = $("#tabelaNoticias");
  if (!lista.length) { tb.innerHTML = `<tr><td colspan="4" class="vazio">Nada por aqui. Cadastre notícias, curiosidades e atualidades sobre a rádio.</td></tr>`; return; }
  tb.innerHTML = "";
  lista.forEach((n, i) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="t"><b>${escapar(n.titulo || "(sem título)")}</b><div class="p" title="${escapar(n.texto || "")}">${escapar(n.texto || "")}</div></td>
      <td><span class="tag">${escapar(n.categoria || "Notícia")}</span></td>
      <td><label class="chave"><input type="checkbox" ${n.ativa !== false ? "checked" : ""} data-n-ativa="${i}"><span></span></label></td>
      <td class="td-acoes">
        <button class="btn mini" data-n-subir="${i}" aria-label="Mover para cima" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="btn mini" data-n-descer="${i}" aria-label="Mover para baixo" ${i === lista.length - 1 ? "disabled" : ""}>↓</button>
        <button class="btn mini" data-n-editar="${i}">Editar</button>
        <button class="btn mini perigo" data-n-excluir="${i}">Excluir</button>
      </td>`;
    tb.appendChild(tr);
  });
}

function camposNoticia(n = {}) {
  return `
    <label>Título<input name="titulo" value="${escapar(n.titulo || "")}" required maxlength="120" placeholder="Ex.: Uma música criada em 30 segundos"></label>
    <label>Texto<textarea name="texto" required maxlength="500" placeholder="Conte a notícia ou a curiosidade em poucas linhas.">${escapar(n.texto || "")}</textarea></label>
    <div class="duas">
      <label>Categoria<input name="categoria" list="dlCategoriasNoticia" value="${escapar(n.categoria || "Notícia")}"></label>
      <label>Link (opcional)<input name="link" type="url" value="${escapar(n.link || "")}" placeholder="https://..."></label>
    </div>
    <label class="check"><input type="checkbox" name="ativa" ${n.ativa !== false ? "checked" : ""}> No ar (aparece no site)</label>
    ${datalist("dlCategoriasNoticia", CATEGORIAS_NOTICIA)}`;
}

function salvarNoticia(fd, existente) {
  const link = String(fd.get("link") || "").trim();
  if (link && !/^https?:\/\//i.test(link)) { toast("O link precisa começar com http:// ou https://"); return false; }
  const dados = {
    titulo: String(fd.get("titulo") || "").trim(),
    texto: String(fd.get("texto") || "").trim(),
    categoria: String(fd.get("categoria") || "").trim() || "Notícia",
    link,
    ativa: fd.get("ativa") === "on",
  };
  if (existente) Object.assign(existente, dados);
  else estado.noticias.unshift({ id: idUnico(dados.titulo, estado.noticias), ...dados });
  renderizarNoticias(); mudou();
  toast("Notícia salva. Clique em Publicar para colocar no ar.");
}

$("#novaNoticia").addEventListener("click", () => abrirModal("Nova notícia", camposNoticia(), (fd) => salvarNoticia(fd, null)));
$("#tabelaNoticias").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const l = estado.noticias;
  const d = b.dataset;
  if (d.nEditar !== undefined) { const n = l[d.nEditar]; abrirModal("Editar notícia", camposNoticia(n), (fd) => salvarNoticia(fd, n)); }
  if (d.nExcluir !== undefined) {
    const n = l[d.nExcluir];
    if (!confirm(`Excluir "${n.titulo}"?`)) return;
    l.splice(Number(d.nExcluir), 1); renderizarNoticias(); mudou();
  }
  const mover = (de, para) => { if (para < 0 || para >= l.length) return; l.splice(para, 0, l.splice(de, 1)[0]); renderizarNoticias(); mudou(); };
  if (d.nSubir !== undefined) mover(Number(d.nSubir), Number(d.nSubir) - 1);
  if (d.nDescer !== undefined) mover(Number(d.nDescer), Number(d.nDescer) + 1);
});
$("#tabelaNoticias").addEventListener("change", (e) => {
  if (e.target.dataset.nAtiva === undefined) return;
  estado.noticias[e.target.dataset.nAtiva].ativa = e.target.checked;
  renderizarNoticias(); mudou();
});

/* ---------- início ---------- */
async function carregarDoGithub() {
  const cfg = lerGithub();
  if (!cfg.token || !cfg.dono || !cfg.repo) return null;
  try {
    const branch = encodeURIComponent(cfg.branch || "main");
    const pares = await Promise.all(Object.entries(ARQ_DADOS).map(async ([k, c]) => {
      try {
        return [k, JSON.parse(await gh(`/contents/${c}?ref=${branch}`, { raw: true }))];
      } catch (e) {
        return [k, k === "programas" ? [] : (k === "grade" ? [] : (k === "config" ? {} : []))];
      }
    }));
    return Object.fromEntries(pares);
  } catch (e) {
    console.warn("Carregando dados do site em vez do GitHub", e);
    return null;
  }
}

async function iniciar() {
  preencherGithub();
  preencherFormR2();
  const dados = (await carregarDoGithub()) || (await carregarDados());
  padraoR2 = Object.fromEntries(["accountId", "bucket", "publicUrl"].map((k) => [k, dados.config?.r2?.[k] || ""]));
  preencherFormR2();
  original = clonar({
    config: dados.config || {},
    musicas: dados.musicas || [],
    vinhetas: dados.vinhetas || [],
    grade: dados.grade || [],
    programas: dados.programas || [],
    noticias: dados.noticias || [],
    agendamentos: Array.isArray(dados.agendamentos) ? dados.agendamentos : [],
    roteiros: Array.isArray(dados.roteiros) ? dados.roteiros : [],
  });
  estado = clonar(original);
  renderizarMusicas();
  renderizarVinhetas();
  renderizarProgramas();
  renderizarNoticias();
  renderizarGrade();
  renderizarAgenda();
  renderizarConfig();
  renderizarMarca(estado.config);
  renderizarCapas(estado.musicas, urlDe);
  mudou();
  gradeSemanal.acertarRelogio();
}
iniciar();
