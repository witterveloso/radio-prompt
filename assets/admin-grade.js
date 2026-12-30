/* =========================================================
   Estúdio · grade semanal (7 dias x 24 horas)
   Cada hora pode ter um roteiro: a sequência exata de músicas,
   vinhetas e episódios. Hora sem roteiro toca no automático.
   Os horários vêm do mesmo motor usado pelo player.
   ========================================================= */
import {
  Programacao, combinarDuracoes, diaDaSemana, proximaData, escapar, formatarTempo,
  normalizarGenero, paletaDe, segParaHms, segParaHora, DIA,
  vinhetaLonga,
} from "./motor.js?v=sem-repique-1";

const SEMANA = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
const NOMES = { seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado", dom: "Domingo" };
const TIPOS = { musica: "Música", vinheta: "Vinheta", episodio: "Episódio" };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const hh = (h) => `${String(h).padStart(2, "0")}:00`;
const temArquivos = (e) => [...(e.dataTransfer?.types || [])].includes("Files");

function sortear(lista) {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* tempo regressivo: 02:15, 1:02:15 ou 2d 03:04:05 */
function regressivo(seg) {
  seg = Math.max(0, Math.ceil(seg));
  const d = Math.floor(seg / DIA), h = Math.floor((seg % DIA) / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const p = (n) => String(n).padStart(2, "0");
  return `${d ? `${d}d ` : ""}${d || h ? `${p(h)}:` : ""}${p(m)}:${p(s)}`;
}

export function configurarGradeSemanal({ lerEstado, lerPublicado, mudou, avisar, ouvir, abrirModal, carregarAudios }) {
  let rascunho = null;    // motor com as alterações ainda não publicadas
  let noAr = null;        // motor com o que está publicado (o que o ouvinte escuta)
  let publicadoRef = null;
  let aberta = null;      // { dia, hora } em edição
  let tipoBiblioteca = "musica";
  let arrastando = null;  // posição da linha arrastada
  let linhasTempo = [];   // células regressivas da hora aberta
  let desvio = 0;

  const editor = $("#editorHora");
  const roteiros = () => (lerEstado().roteiros ||= []);
  const acharRoteiro = (dia, hora) => roteiros().find((r) => r.dia === dia && Number(r.hora) === hora);

  function garantirRoteiro(dia, hora) {
    let r = acharRoteiro(dia, hora);
    if (!r) { r = { id: `${dia}-${String(hora).padStart(2, "0")}`, dia, hora, itens: [] }; roteiros().push(r); }
    return r;
  }
  function limparVazios() {
    const lista = roteiros();
    for (let i = lista.length - 1; i >= 0; i--) if (!lista[i].itens.length) lista.splice(i, 1);
  }

  const agoraMs = () => Date.now() + desvio;
  const agora = () => rascunho.partesNoFuso(agoraMs());

  /* próxima data em que cai o dia da semana (hoje conta) */
  function dataDoDia(dia) {
    let data = agora().data;
    while (diaDaSemana(data) !== dia) data = proximaData(data);
    return data;
  }
  const diasAte = (data) => Math.round((Date.parse(`${data}T00:00:00Z`) - Date.parse(`${agora().data}T00:00:00Z`)) / 864e5);

  function resolver(it) {
    const e = lerEstado();
    if (it.tipo === "vinheta") return e.vinhetas.find((v) => v.id === it.refId);
    if (it.tipo === "episodio") return e.programas.find((p) => p.id === it.programaId)?.episodios?.find((x) => x.id === it.refId);
    return e.musicas.find((m) => m.id === it.refId);
  }
  const nomeDe = (ref) => ref?.titulo || ref?.nome || "Item removido da biblioteca";
  const duracaoDe = (itens) => itens.reduce((s, it) => s + (Number(resolver(it)?.duracao) || 0), 0);

  /* ---------- grade 7 x 24 ---------- */
  function renderizar() {
    if (!lerEstado()) return;
    rascunho = new Programacao(lerEstado());
    if (publicadoRef !== lerPublicado()) {
      publicadoRef = lerPublicado();
      noAr = new Programacao(publicadoRef);
    }
    const atual = agora();
    const colunas = SEMANA.map((dia) => {
      const data = dataDoDia(dia);
      const porRoteiro = new Map();
      for (const x of rascunho.linhaDoDia(data)) {
        if (x.roteiroId === undefined) continue;
        const f = porRoteiro.get(x.roteiroId) || { itens: 0, ini: x.inicio, fim: 0 };
        f.itens++; f.fim = x.fim;
        porRoteiro.set(x.roteiroId, f);
      }
      return { dia, data, hoje: data === atual.data, porRoteiro };
    });

    const cabeca = colunas.map((c) => `
      <th scope="col" class="${c.hoje ? "hoje" : ""}"><span>${NOMES[c.dia]}</span>
        <button type="button" class="btn mini" data-copiar-dia="${c.dia}" aria-label="Copiar roteiros de ${NOMES[c.dia]}">Copiar dia</button></th>`).join("");

    const linhas = Array.from({ length: 24 }, (_, h) => `<tr><th scope="row">${hh(h)}</th>${colunas.map((c) => {
      const bloco = rascunho.blocoEm(h * 3600, c.data);
      const novoBloco = h === 0 || rascunho.blocoEm((h - 1) * 3600, c.data).id !== bloco.id;
      const [, cor] = bloco.tipo === "programa" ? ["", "#b9a6ff"] : paletaDe((bloco.generos || [])[0], bloco.id);
      const r = acharRoteiro(c.dia, h);
      const toca = r && c.porRoteiro.get(r.id);
      const continuacao = !r && [...c.porRoteiro.values()].some((f) => f.ini < h * 3600 && f.fim > h * 3600 + 60);
      let texto = `<span class="cel-auto">${continuacao ? "continua" : "automático"}</span>`, falha = false;
      if (r) {
        falha = (toca?.itens || 0) < r.itens.length;
        const cheio = Math.min(100, (duracaoDe(r.itens) / 3600) * 100);
        texto = `<span class="cel-roteiro">${r.itens.length} ${r.itens.length === 1 ? "item" : "itens"} · ${formatarTempo(duracaoDe(r.itens))}</span>
          <span class="cel-barra"><i style="width:${cheio}%"></i></span>`;
      }
      const agoraAqui = c.hoje && Math.floor(atual.seg / 3600) === h;
      return `<td><button type="button" class="cel ${r ? "tem-roteiro" : ""} ${falha ? "falha" : ""} ${agoraAqui ? "agora" : ""}" style="--bloco:${cor}"
        data-dia="${c.dia}" data-hora="${h}" title="${escapar(bloco.nome)}${falha ? " · há itens que não vão tocar" : ""}"
        aria-label="${NOMES[c.dia]}, ${hh(h)}, ${escapar(bloco.nome)}, ${r ? `${r.itens.length} itens no roteiro` : "automático"}">
        <span class="cel-bloco">${novoBloco ? escapar(bloco.nome) : "&nbsp;"}</span>${texto}</button></td>`;
    }).join("")}</tr>`).join("");

    $("#gradeSemanal").innerHTML = `<thead><tr><th><span class="so-leitor">Hora</span></th>${cabeca}</tr></thead><tbody>${linhas}</tbody>`;
    const total = roteiros().length;
    $("#resumoSemana").textContent = total
      ? `${total} de 168 horas com roteiro. As outras ${168 - total} tocam no automático, pelos blocos.`
      : "Nenhuma hora com roteiro ainda: a semana inteira toca no automático, pelos blocos.";
    relogio();
  }

  let espera;
  function renderizarDepois() { clearTimeout(espera); espera = setTimeout(renderizar, 250); }

  /* ---------- relógio e tempo regressivo ---------- */
  function relogio() {
    if (!noAr || $("#aba-grade").hidden) return;
    const ms = agoraMs();
    const { data, seg } = noAr.partesNoFuso(ms);
    $("#arRelogio").textContent = segParaHms(seg);
    const a = noAr.noAr(ms);
    if (!a) {
      $("#arTitulo").textContent = "Nada programado";
      $("#arInicio").textContent = $("#arFim").textContent = $("#arRegressivo").textContent = "--:--";
      $("#arProximo").textContent = "";
      $("#arProgresso").style.width = "0%";
    } else {
      const prox = noAr.sequencia(a.data, a.indice, 1)[0];
      $("#arTitulo").textContent = nomeDe(a.item.ref);
      $("#arInicio").textContent = segParaHms(a.item.inicio);
      $("#arFim").textContent = segParaHms(a.item.fim);
      $("#arRegressivo").textContent = `-${regressivo(a.restante)}`;
      $("#arRegressivo").classList.toggle("acabando", a.restante <= 15);
      $("#arProgresso").style.width = `${Math.min(100, (a.offset / (a.item.fim - a.item.inicio)) * 100)}%`;
      $("#arProximo").textContent = prox ? `A seguir, ${segParaHms(prox.inicio)}: ${nomeDe(prox.ref)}` : "";
    }
    if (!aberta) return;
    const base = diasAte(aberta.data) * DIA - agora().seg;
    for (const { el, ini, fim } of linhasTempo) {
      const falta = base + ini, resta = base + fim;
      const situacao = falta > 0 ? "espera" : resta > 0 ? "tocando" : "passou";
      el.textContent = situacao === "passou" ? "já tocou" : `-${regressivo(situacao === "espera" ? falta : resta)}`;
      el.closest("tr").dataset.situacao = situacao;
    }
    if (data !== aberta.hoje) renderizarEditor(); // virou o dia com o editor aberto
  }
  setInterval(relogio, 250);

  /* ---------- editor da hora ---------- */
  function abrir(dia, hora) {
    aberta = { dia, hora };
    if (!editor.open) editor.showModal();
    renderizarBiblioteca();
    renderizarEditor();
    $$("#copiarDias input").forEach((c) => { c.checked = false; });
    $("#copiarDe").value = $("#copiarAte").value = String(hora);
  }

  function alterou() {
    limparVazios();
    mudou();
    renderizar();
    if (aberta) renderizarEditor();
  }

  function renderizarEditor() {
    const { dia, hora } = aberta;
    aberta.data = dataDoDia(dia);
    aberta.hoje = agora().data;
    const r = acharRoteiro(dia, hora);
    const itens = r?.itens || [];
    const linha = rascunho.linhaDoDia(aberta.data);
    const bloco = rascunho.blocoEm(hora * 3600, aberta.data);
    const [a, m, d] = aberta.data.split("-");
    $("#editorTitulo").textContent = `${NOMES[dia]}, ${hh(hora)} às ${hh(hora + 1)}`;
    $("#editorSub").textContent = `${bloco.nome} · horários calculados para ${d}/${m}/${a}. O roteiro se repete toda semana.`;

    const total = duracaoDe(itens), falta = 3600 - total;
    $("#medidorTotal").textContent = formatarTempo(total);
    $("#medidorFalta").textContent = falta >= 0 ? `-${formatarTempo(falta)}` : `+${formatarTempo(-falta)}`;
    $("#medidorRotulo").textContent = Math.abs(falta) < 30 ? "hora fechada" : falta > 0 ? "falta para fechar a hora" : "além da hora";
    $("#medidorBarra").style.width = `${Math.min(100, (total / 3600) * 100)}%`;
    $("#medidorBarra").classList.toggle("passou", falta < -120);

    const tocam = new Map(linha.filter((x) => r && x.roteiroId === r.id).map((x) => [x.posicao, x]));
    const corpo = itens.map((it, i) => {
      const ref = resolver(it), x = tocam.get(i);
      let nota = "";
      if (!ref) nota = "Foi removido da biblioteca";
      else if (!x) nota = ref.ativa === false ? "Está fora do ar na biblioteca" : "Não cabe: outro roteiro ou o fim do dia chega antes";
      else if (x._cortada && x.fim - x.inicio < Number(ref.duracao) - 1) nota = `Cortada em ${formatarTempo(x.fim - x.inicio)} por um horário fixo ou pela meia-noite`;
      return `<tr draggable="true" data-pos="${i}" class="t-${it.tipo} ${x ? "" : "fora"}">
        <td class="alca" aria-hidden="true">⠿</td>
        <td class="mono inicio">${x ? segParaHms(x.inicio) : "--:--:--"}</td>
        <td class="nome"><b>${escapar(nomeDe(ref))}</b><span>${TIPOS[it.tipo]}${ref?.artista ? ` · ${escapar(ref.artista)}` : ""}</span>${nota ? `<em>${nota}</em>` : ""}</td>
        <td class="mono">${formatarTempo(ref?.duracao)}</td>
        <td class="mono regressivo" ${x ? `data-ini="${x.inicio}" data-fim="${x.fim}"` : ""}>${x ? "" : "não toca"}</td>
        <td class="td-acoes">
          <button type="button" class="btn mini" data-subir="${i}" aria-label="Subir ${escapar(nomeDe(ref))}" ${i ? "" : "disabled"}>↑</button>
          <button type="button" class="btn mini" data-descer="${i}" aria-label="Descer ${escapar(nomeDe(ref))}" ${i < itens.length - 1 ? "" : "disabled"}>↓</button>
          <button type="button" class="btn mini perigo" data-tirar="${i}" aria-label="Tirar ${escapar(nomeDe(ref))} do roteiro">✕</button>
        </td></tr>`;
    }).join("");

    // o que o automático coloca no restante da hora
    const auto = linha.filter((x) => (!r || x.roteiroId !== r.id) && x.inicio >= hora * 3600 && x.inicio < (hora + 1) * 3600)
      .map((x) => `<tr class="automatica"><td></td><td class="mono inicio">${segParaHms(x.inicio)}</td>
        <td class="nome"><b>${escapar(nomeDe(x.ref))}</b><span>${x._fixo ? "Horário fixo" : x.roteiroId ? "Roteiro anterior" : "Automático"}</span></td>
        <td class="mono">${formatarTempo(x.fim - x.inicio)}</td><td class="mono regressivo" data-ini="${x.inicio}" data-fim="${x.fim}"></td><td></td></tr>`).join("");

    $("#roteiroLinhas").innerHTML = (corpo || `<tr class="convite"><td colspan="6">Solte aqui seus MP3, escolha na biblioteca ou clique em "Completar a hora".</td></tr>`)
      + (auto ? `<tr class="divisor"><td colspan="6">${itens.length ? "O que mais toca nesta hora" : "Sem roteiro, o automático toca isto"}</td></tr>${auto}` : "");
    linhasTempo = $$("#roteiroLinhas [data-ini]").map((el) => ({ el, ini: Number(el.dataset.ini), fim: Number(el.dataset.fim) }));
    $("#limparHora").disabled = !itens.length;
    relogio();
  }

  function catalogo() {
    const e = lerEstado();
    if (tipoBiblioteca === "vinheta") return e.vinhetas.map((ref) => ({ ref, it: { tipo: "vinheta", refId: ref.id } }));
    if (tipoBiblioteca === "episodio") return e.programas.filter((p) => p.ativa !== false).flatMap((p) => (p.episodios || []).map((ref) => ({ ref, sub: p.nome, it: { tipo: "episodio", programaId: p.id, refId: ref.id } })));
    return e.musicas.map((ref) => ({ ref, it: { tipo: "musica", refId: ref.id } })).reverse();
  }

  function renderizarBiblioteca() {
    const busca = normalizarGenero($("#bibBusca").value);
    const lista = catalogo().filter(({ ref }) => ref.ativa !== false)
      .filter(({ ref, sub }) => !busca || normalizarGenero(`${nomeDe(ref)} ${ref.artista || ""} ${ref.genero || ""} ${sub || ""}`).includes(busca));
    $$("[data-bib]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.bib === tipoBiblioteca)));
    $("#bibEnviar").hidden = tipoBiblioteca === "episodio";
    $("#bibEnviar").textContent = tipoBiblioteca === "vinheta" ? "Enviar vinhetas" : "Enviar músicas";
    $("#bibLista").innerHTML = lista.map(({ ref, sub, it }) => {
      const item = escapar(JSON.stringify(it));
      return `<li draggable="true" data-item="${item}">
        <button type="button" class="btn mini" data-bib-ouvir="${escapar(ref.arquivo)}">Ouvir</button>
        <span class="bib-nome"><b>${escapar(nomeDe(ref))}</b><small>${formatarTempo(ref.duracao)}${ref.genero || sub ? ` · ${escapar(ref.genero || sub)}` : ""}</small></span>
        <button type="button" class="btn mini" data-por aria-label="Pôr ${escapar(nomeDe(ref))} no roteiro">+</button></li>`;
    }).join("") || `<li class="vazio">${busca ? "Nada encontrado." : tipoBiblioteca === "episodio" ? "Cadastre episódios na aba Programas." : "Nada aqui ainda. Envie seus arquivos."}</li>`;
  }

  function inserir(itens, dia, hora, posicao) {
    if (!itens.length) return;
    const lista = garantirRoteiro(dia, hora).itens;
    lista.splice(posicao ?? lista.length, 0, ...itens);
    alterou();
  }

  /* sobe os arquivos e já coloca na hora, na ordem dos nomes */
  async function enviarPara(files, dia, hora, tipo, posicao) {
    const novos = await carregarAudios(files, tipo, { reaproveitar: true, tipoVinheta: "avulsa" });
    if (!novos.length) return;
    inserir(novos.map((ref) => ({ tipo, refId: ref.id })), dia, hora, posicao);
    if (editor.open) renderizarBiblioteca();
    avisar(`${novos.length} ${novos.length === 1 ? "item" : "itens"} em ${NOMES[dia]}, ${hh(hora)}. Publique para colocar no ar.`, 4000);
  }

  /* ---------- preencher e intercalar ---------- */
  function completarHora() {
    const { dia, hora, data } = aberta;
    const itens = acharRoteiro(dia, hora)?.itens || [];
    const falta = 3600 - duracaoDe(itens);
    if (falta < 60) { avisar("Esta hora já está completa."); return; }
    const pool = rascunho.poolDoBloco(rascunho.blocoEm(hora * 3600, data));
    if (!pool.length) { avisar("Cadastre músicas antes de completar a hora."); return; }
    const daHora = new Set(itens.map((x) => x.refId));
    const doDia = new Set(roteiros().filter((r) => r.dia === dia).flatMap((r) => r.itens.map((x) => x.refId)));
    // primeiro as que ainda não tocaram no dia, depois as que não tocaram nesta hora
    const livres = pool.filter((m) => !daHora.has(m.id));
    const ordem = [...sortear(livres.filter((m) => !doDia.has(m.id))), ...sortear(livres.filter((m) => doDia.has(m.id)))];
    const escolhidas = [];
    let resto = falta;
    while (ordem.length && resto > 900) {
      const m = ordem.shift();
      escolhidas.push(m); resto -= Number(m.duracao);
    }
    const final = combinarDuracoes(ordem, resto, 20, 20);
    if (final.length) escolhidas.push(...final);
    else for (const m of ordem) if (Number(m.duracao) <= resto) { escolhidas.push(m); resto -= Number(m.duracao); }
    if (!escolhidas.length) { avisar("Nenhuma música nova cabe no tempo que falta."); return; }
    inserir(escolhidas.map((m) => ({ tipo: "musica", refId: m.id })), dia, hora);
    const sobra = 3600 - duracaoDe(acharRoteiro(dia, hora).itens);
    if (sobra > 60) avisar(`Faltaram músicas diferentes para fechar a hora. O automático cobre os ${formatarTempo(sobra)} restantes.`, 5000);
  }

  function intercalarVinhetas() {
    const n = Math.max(1, Number($("#intercalarN").value) || 3);
    const r = acharRoteiro(aberta.dia, aberta.hora);
    const vinhetas = lerEstado().vinhetas.filter((v) => v.ativa !== false && v.tipo !== "abertura" && !vinhetaLonga(v));
    if (!r?.itens.some((x) => x.tipo === "musica")) { avisar("Coloque músicas no roteiro antes de intercalar vinhetas."); return; }
    if (!vinhetas.length) { avisar("Cadastre pelo menos uma vinheta."); return; }
    const novos = [];
    let musicas = 0, k = 0;
    r.itens.forEach((it, i) => {
      novos.push(it);
      if (it.tipo !== "musica") { if (it.tipo === "vinheta") musicas = 0; return; }
      if (++musicas >= n && i < r.itens.length - 1 && r.itens[i + 1].tipo !== "vinheta") {
        novos.push({ tipo: "vinheta", refId: vinhetas[k++ % vinhetas.length].id });
        musicas = 0;
      }
    });
    r.itens = novos;
    alterou();
    avisar(k ? `${k} ${k === 1 ? "vinheta intercalada" : "vinhetas intercaladas"}.` : "Não havia espaço para novas vinhetas nesse intervalo.");
  }

  /* ---------- copiar ---------- */
  function copiarRoteiros(origens, destinos) {
    const ocupados = destinos.filter(({ de, dia, hora }) => origens.includes(de) && acharRoteiro(dia, hora)).length;
    if (ocupados && !confirm(`${ocupados} ${ocupados === 1 ? "hora já tem roteiro e será substituída" : "horas já têm roteiro e serão substituídas"}. Continuar?`)) return false;
    for (const { de, dia, hora } of destinos) garantirRoteiro(dia, hora).itens = JSON.parse(JSON.stringify(de.itens));
    alterou();
    avisar(`Roteiro copiado para ${destinos.length} ${destinos.length === 1 ? "hora" : "horas"}.`);
    return true;
  }

  $("#copiarDias").innerHTML = SEMANA.map((d) => `<label><input type="checkbox" value="${d}"> ${NOMES[d].slice(0, 3)}</label>`).join("");
  $("#copiarDe").innerHTML = $("#copiarAte").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${hh(h)}</option>`).join("");
  $("#copiarHora").addEventListener("click", () => {
    const de = acharRoteiro(aberta.dia, aberta.hora);
    if (!de) { avisar("Esta hora ainda não tem roteiro para copiar."); return; }
    const dias = $$("#copiarDias input:checked").map((c) => c.value);
    const ini = Number($("#copiarDe").value), fim = Number($("#copiarAte").value);
    if (!dias.length) { avisar("Marque pelo menos um dia."); return; }
    if (fim < ini) { avisar("A última hora precisa ser depois da primeira."); return; }
    const destinos = [];
    for (const dia of dias) for (let h = ini; h <= fim; h++) if (dia !== aberta.dia || h !== aberta.hora) destinos.push({ de, dia, hora: h });
    if (!destinos.length) { avisar("Escolha um dia ou horário diferente deste."); return; }
    copiarRoteiros([de], destinos);
  });

  function copiarDia(dia) {
    const origens = roteiros().filter((r) => r.dia === dia);
    if (!origens.length) { avisar(`${NOMES[dia]} ainda não tem roteiros para copiar.`); return; }
    abrirModal(`Copiar ${NOMES[dia]}`, `<p class="sub">Copia ${origens.length} ${origens.length === 1 ? "hora" : "horas"} com roteiro para os dias marcados.</p>
      <div class="dias-semana">${SEMANA.filter((d) => d !== dia).map((d) => `<label><input type="checkbox" name="dia" value="${d}"> ${NOMES[d]}</label>`).join("")}</div>`, (fd) => {
      const dias = fd.getAll("dia");
      if (!dias.length) { avisar("Marque pelo menos um dia."); return false; }
      return copiarRoteiros(origens, dias.flatMap((d) => origens.map((de) => ({ de, dia: d, hora: Number(de.hora) }))));
    });
  }

  /* ---------- eventos da grade ---------- */
  const grade = $("#gradeSemanal");
  grade.addEventListener("click", (e) => {
    const cel = e.target.closest(".cel");
    if (cel) return abrir(cel.dataset.dia, Number(cel.dataset.hora));
    const copia = e.target.closest("[data-copiar-dia]");
    if (copia) copiarDia(copia.dataset.copiarDia);
  });
  grade.addEventListener("dragover", (e) => {
    const cel = e.target.closest(".cel");
    if (!cel || !temArquivos(e)) return;
    e.preventDefault();
    $$(".cel.sobre", grade).forEach((c) => c !== cel && c.classList.remove("sobre"));
    cel.classList.add("sobre");
  });
  grade.addEventListener("dragleave", (e) => e.target.closest(".cel")?.classList.remove("sobre"));
  grade.addEventListener("drop", (e) => {
    const cel = e.target.closest(".cel");
    if (!cel || !temArquivos(e)) return;
    e.preventDefault();
    cel.classList.remove("sobre");
    enviarPara(e.dataTransfer.files, cel.dataset.dia, Number(cel.dataset.hora), "musica");
  });
  // soltar um MP3 fora do alvo abriria o arquivo e fecharia o Estúdio
  for (const ev of ["dragover", "drop"]) window.addEventListener(ev, (e) => { if (temArquivos(e)) e.preventDefault(); });

  /* ---------- eventos do editor ---------- */
  editor.addEventListener("close", () => {
    const { dia, hora } = aberta || {};
    aberta = null; linhasTempo = [];
    $(`.cel[data-dia="${dia}"][data-hora="${hora}"]`)?.focus({ preventScroll: true });
  });
  $("#fecharEditor").addEventListener("click", () => editor.close());
  function vizinha(passo) {
    let i = SEMANA.indexOf(aberta.dia) * 24 + aberta.hora + passo;
    i = (i + 168) % 168;
    abrir(SEMANA[Math.floor(i / 24)], i % 24);
  }
  $("#horaAnterior").addEventListener("click", () => vizinha(-1));
  $("#horaSeguinte").addEventListener("click", () => vizinha(1));
  $("#completarHora").addEventListener("click", completarHora);
  $("#intercalar").addEventListener("click", intercalarVinhetas);
  $("#limparHora").addEventListener("click", () => {
    if (!confirm("Tirar todos os itens desta hora? Os áudios continuam na biblioteca.")) return;
    const r = acharRoteiro(aberta.dia, aberta.hora);
    if (r) r.itens = [];
    alterou();
  });

  $$("[data-bib]").forEach((b) => b.addEventListener("click", () => { tipoBiblioteca = b.dataset.bib; renderizarBiblioteca(); }));
  $("#bibBusca").addEventListener("input", renderizarBiblioteca);
  $("#bibEnviar").addEventListener("click", () => $("#bibArquivos").click());
  $("#bibArquivos").addEventListener("change", (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    enviarPara(files, aberta.dia, aberta.hora, tipoBiblioteca);
  });
  $("#bibLista").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.bibOuvir !== undefined) return ouvir(b.dataset.bibOuvir, b);
    inserir([JSON.parse(b.closest("li").dataset.item)], aberta.dia, aberta.hora);
  });
  $("#bibLista").addEventListener("dragstart", (e) => {
    const li = e.target.closest("[data-item]");
    if (li) { arrastando = { item: JSON.parse(li.dataset.item) }; e.dataTransfer.setData("text/plain", ""); }
  });

  const linhas = $("#roteiroLinhas"), area = $("#roteiroArea");
  linhas.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { itens } = acharRoteiro(aberta.dia, aberta.hora);
    const mover = (de, para, botao) => {
      itens.splice(para, 0, itens.splice(de, 1)[0]);
      alterou();
      ($(`[data-${botao}="${para}"]:not(:disabled)`, linhas) || $(`[data-tirar="${para}"]`, linhas))?.focus();
    };
    if (b.dataset.subir !== undefined) mover(Number(b.dataset.subir), Number(b.dataset.subir) - 1, "subir");
    if (b.dataset.descer !== undefined) mover(Number(b.dataset.descer), Number(b.dataset.descer) + 1, "descer");
    if (b.dataset.tirar !== undefined) { itens.splice(Number(b.dataset.tirar), 1); alterou(); }
  });
  linhas.addEventListener("dragstart", (e) => {
    const tr = e.target.closest("[data-pos]");
    if (tr) { arrastando = { de: Number(tr.dataset.pos) }; e.dataTransfer.setData("text/plain", ""); }
  });
  editor.addEventListener("dragend", () => { arrastando = null; limparMarca(); });
  const limparMarca = () => { area.classList.remove("sobre"); $$(".antes, .depois", linhas).forEach((t) => t.classList.remove("antes", "depois")); };

  /* em que posição o item vai cair */
  function alvoDoArraste(e) {
    const tr = e.target.closest("[data-pos]");
    const total = acharRoteiro(aberta.dia, aberta.hora)?.itens.length || 0;
    if (!tr) return { pos: total };
    const caixa = tr.getBoundingClientRect();
    const depois = e.clientY > caixa.top + caixa.height / 2;
    return { tr, depois, pos: Number(tr.dataset.pos) + (depois ? 1 : 0) };
  }
  area.addEventListener("dragover", (e) => {
    if (!arrastando && !temArquivos(e)) return;
    e.preventDefault();
    limparMarca();
    area.classList.add("sobre");
    const { tr, depois } = alvoDoArraste(e);
    tr?.classList.add(depois ? "depois" : "antes");
  });
  area.addEventListener("dragleave", (e) => { if (!area.contains(e.relatedTarget)) limparMarca(); });
  area.addEventListener("drop", (e) => {
    if (!arrastando && !temArquivos(e)) return;
    e.preventDefault();
    const { pos } = alvoDoArraste(e);
    limparMarca();
    const { dia, hora } = aberta, a = arrastando;
    arrastando = null;
    if (!a) return void enviarPara(e.dataTransfer.files, dia, hora, tipoBiblioteca === "vinheta" ? "vinheta" : "musica", pos);
    if (a.item) return inserir([a.item], dia, hora, pos);
    const { itens } = acharRoteiro(dia, hora);
    const [item] = itens.splice(a.de, 1);
    itens.splice(pos > a.de ? pos - 1 : pos, 0, item);
    alterou();
  });

  return {
    renderizar, renderizarDepois,
    /* leva a grade até a hora atual ao abrir a aba */
    mostrarAgora() {
      const cel = $(".cel.agora", grade), caixa = grade.parentElement;
      if (cel) caixa.scrollTop = cel.closest("tr").offsetTop - grade.tHead.offsetHeight - 60;
    },
    async acertarRelogio() {
      const p = new Programacao({});
      await p.sincronizarRelogio();
      desvio = p.desvioRelogio;
      if (rascunho) relogio();
    },
  };
}
