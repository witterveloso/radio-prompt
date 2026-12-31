/* =========================================================
   Rádio Prompt · motor de programação
   Calcula, a partir do relógio, o que está tocando agora.
   Todo ouvinte calcula a mesma grade, então todos escutam
   a mesma faixa no mesmo segundo, sem servidor de streaming.
   ========================================================= */

export const DIA = 86400;

/* arquivo de vinheta mais longo que isso (em segundos) não entra na rotação automática:
   costuma ser exportação com várias vinhetas ou silêncio no fim. Na grade ou em horário fixo ele toca. */
export const VINHETA_MAX = 120;
export const vinhetaLonga = (v) => v.tipo !== "avulsa" && Number(v.duracao) > VINHETA_MAX;

/* ---------- utilidades ---------- */
export function hashTexto(str) {
  let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

export function aleatorio(semente) {
  let a = typeof semente === "number" ? semente >>> 0 : hashTexto(String(semente)) >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function embaralhar(lista, rnd) {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function horaParaSeg(hhmm) {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return Math.min(DIA, (h || 0) * 3600 + (m || 0) * 60);
}

export function segParaHora(seg) {
  seg = ((Math.floor(seg) % DIA) + DIA) % DIA;
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatarTempo(seg) {
  seg = Math.max(0, Math.floor(seg || 0));
  const m = Math.floor(seg / 60), s = seg % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function escapar(txt) {
  return String(txt ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function normalizarGenero(g) {
  return String(g || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function proximaData(dataStr, delta = 1) {
  const [y, m, d] = dataStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
export function diaDaSemana(dataStr) {
  return DIAS_SEMANA[new Date(dataStr + "T12:00:00Z").getUTCDay()];
}

export function segParaHms(seg) {
  seg = Math.max(0, Math.floor(seg + 0.001));
  return [Math.floor(seg / 3600), Math.floor((seg % 3600) / 60), seg % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

/* escolhe faixas cuja soma chega o mais perto possível do tempo pedido (em segundos).
   minimo: quanto pode terminar antes; maximo: quanto pode passar */
export function combinarDuracoes(pool, tempo, minimo = 1.5, maximo = 20) {
  const teto = Math.floor(tempo + maximo);
  const caminhos = new Map([[0, []]]);
  for (let k = 0; k < pool.length; k++) {
    const d = Math.round(Number(pool[k].duracao));
    if (!(d > 0)) continue;
    for (const [soma, idx] of [...caminhos]) {
      const nova = soma + d;
      if (nova <= teto && !caminhos.has(nova)) caminhos.set(nova, [...idx, k]);
    }
  }
  let melhor = null, nota = Infinity;
  for (const [soma, idx] of caminhos) {
    if (!idx.length) continue;
    const dif = soma - tempo;
    if (dif < -minimo) continue;           // terminaria cedo demais
    const n = dif < 0 ? -dif : dif * 0.6;  // cortar o finalzinho pesa menos que adiantar
    if (n < nota) { nota = n; melhor = idx; }
  }
  return melhor ? melhor.map((k) => pool[k]) : [];
}

/* ---------- carregamento ---------- */
export async function carregarDados(base = "") {
  const pegar = async (arq, padrao) => {
    try {
      const r = await fetch(`${base}data/${arq}?v=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) {
      console.warn("Não foi possível carregar", arq, e);
      return padrao;
    }
  };
  const [config, musicas, vinhetas, grade, programas, noticias, agendamentos, roteiros] = await Promise.all([
    pegar("config.json", {}),
    pegar("musicas.json", []),
    pegar("vinhetas.json", []),
    pegar("grade.json", []),
    pegar("programas.json", []),
    pegar("noticias.json", []),
    pegar("agendamentos.json", []),
    pegar("roteiros.json", []),
  ]);
  return { config, musicas, vinhetas, grade, programas, noticias, agendamentos, roteiros };
}

/* ---------- programação ---------- */
export class Programacao {
  constructor(dados) {
    this.atualizar(dados);
    this.desvioRelogio = 0;
  }

  atualizar({ config = {}, musicas = [], vinhetas = [], grade = [], programas = [], agendamentos = [], roteiros = [] }) {
    this.config = Object.assign(
      { fusoHorario: "America/Sao_Paulo", vinhetaACadaMusicas: 3, aberturaDeBloco: true },
      config
    );
    this.musicas = musicas.filter((m) => m.ativa !== false && Number(m.duracao) > 0);
    this.vinhetas = vinhetas.filter((v) => v.ativa !== false && Number(v.duracao) > 0);
    this.programas = programas.filter((p) => p.ativa !== false);
    this.agendamentos = (Array.isArray(agendamentos) ? agendamentos : []).filter((a) => a && a.ativo !== false && a.hora);
    this.roteiros = (Array.isArray(roteiros) ? roteiros : []).filter((x) => x && x.itens?.length);
    this.grade = grade
      .map((b) => ({ ...b, _ini: horaParaSeg(b.inicio), _fim: horaParaSeg(b.fim) || DIA }))
      .sort((a, b) => a._ini - b._ini);
    this._cache = new Map();
    this._fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: this.config.fusoHorario,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
  }

  /* relógio corrigido pelo horário do servidor (cabeçalho Date) */
  async sincronizarRelogio(url = "data/config.json") {
    try {
      const t0 = Date.now();
      const r = await fetch(`${url}?t=${t0}`, { method: "HEAD", cache: "no-store" });
      const t1 = Date.now();
      const data = r.headers.get("date");
      if (!data) return;
      const servidor = new Date(data).getTime() + 500;
      const desvio = servidor - (t0 + t1) / 2;
      if (Math.abs(desvio) > 2500) this.desvioRelogio = desvio;
    } catch (e) { /* segue com o relógio local */ }
  }

  agoraMs() { return Date.now() + this.desvioRelogio; }

  partesNoFuso(ms) {
    const p = Object.fromEntries(this._fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    const seg = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second) + (ms % 1000) / 1000;
    return { data: `${p.year}-${p.month}-${p.day}`, seg };
  }

  /* bloco que vale em um dia e horário. Bloco de dia específico ganha do bloco de todos os dias,
     e um bloco que atravessa a meia-noite continua valendo na madrugada seguinte. */
  blocoEm(seg, data = this.partesNoFuso(this.agoraMs()).data) {
    const hoje = diaDaSemana(data), ontem = diaDaSemana(proximaData(data, -1));
    let geral = null;
    for (const b of this.grade) {
      const atravessa = b._ini > b._fim;
      const depoisDoInicio = seg >= b._ini && (atravessa || seg < b._fim);
      const madrugada = atravessa && seg < b._fim;
      if (!depoisDoInicio && !madrugada) continue;
      if (!b.diasDaSemana?.length) { geral ??= b; continue; }
      if (b.diasDaSemana.includes(madrugada ? ontem : hoje)) return b;
    }
    return geral || { id: "livre", nome: "Programação livre", generos: [], descricao: "", _ini: 0, _fim: DIA, _livre: true };
  }

  /* o dia dividido em trechos contínuos do mesmo bloco, de 00:00 a 24:00 */
  trechosDoDia(data) {
    const cortes = [...new Set([0, ...this.grade.flatMap((b) => [b._ini, b._fim])])].filter((x) => x < DIA).sort((x, y) => x - y);
    const out = [];
    cortes.forEach((ini, k) => {
      const bloco = this.blocoEm(ini, data), fim = cortes[k + 1] ?? DIA;
      const ultimo = out[out.length - 1];
      if (ultimo && ultimo.bloco.id === bloco.id) ultimo.fim = fim;
      else out.push({ bloco, ini, fim });
    });
    return out;
  }

  /* roteiros montados à mão para as horas de um dia, com os áudios já encontrados */
  roteirosDoDia(data) {
    const dia = diaDaSemana(data);
    return this.roteiros
      .filter((x) => x.dia === dia)
      .map((x) => ({
        id: x.id,
        _ini: Number(x.hora) * 3600,
        itens: x.itens.map((it, pos) => ({ pos, item: this.itemDoAgendamento(it) })).filter((f) => f.item),
      }))
      .filter((x) => x.itens.length && x._ini >= 0 && x._ini < DIA)
      .sort((x, y) => x._ini - y._ini);
  }

  poolDoBloco(bloco) {
    const gs = (bloco.generos || []).map(normalizarGenero).filter(Boolean);
    if (!gs.length) return this.musicas;
    const pool = this.musicas.filter((m) => gs.includes(normalizarGenero(m.genero)));
    return pool.length ? pool : this.musicas;
  }

  /* encontra o áudio de um horário fixo (música, vinheta ou episódio) */
  itemDoAgendamento(a) {
    if (a.tipo === "vinheta") {
      const v = this.vinhetas.find((x) => x.id === a.refId);
      return v ? { tipo: "vinheta", ref: v } : null;
    }
    if (a.tipo === "episodio") {
      const prog = this.programas.find((p) => p.id === a.programaId);
      const ep = (prog?.episodios || []).find((e) => e.id === a.refId && e.ativa !== false && Number(e.duracao) > 0);
      return ep ? { tipo: "musica", ref: { ...ep, _episodio: true, artista: prog.apresentador || "" } } : null;
    }
    const m = this.musicas.find((x) => x.id === a.refId);
    return m ? { tipo: "musica", ref: m } : null;
  }

  /* horários fixos que valem em uma data, já com o áudio encontrado e em ordem */
  fixosDoDia(data) {
    const dia = diaDaSemana(data);
    return this.agendamentos
      .filter((a) => !a.dias || !a.dias.length || a.dias.includes(dia))
      .filter((a) => (!a.dataInicio || data >= a.dataInicio) && (!a.dataFim || data <= a.dataFim))
      .map((a) => ({ ag: a, seg: horaParaSeg(a.hora), item: this.itemDoAgendamento(a) }))
      .filter((f) => f.item && f.seg < DIA)
      .sort((x, y) => x.seg - y.seg || String(x.ag.id).localeCompare(String(y.ag.id)));
  }

  /* monta a linha do tempo completa de um dia (00:00 até 24:00) */
  linhaDoDia(data) {
    if (this._cache.has(data)) return this._cache.get(data);
    const linha = [];

    const temMusicas = this.musicas.length > 0;
    const temProgramas = this.programas.some((p) =>
      (p.episodios || []).some((e) => e.ativa !== false && Number(e.duracao) > 0)
    );
    const fixos = this.fixosDoDia(data);
    const roteiros = this.roteirosDoDia(data);
    if (!temMusicas && !temProgramas && !fixos.length && !roteiros.length) { this._cache.set(data, linha); return linha; }

    const blocoEmDia = (seg) => this.blocoEm(seg, data);

    // vinheta "avulsa" só toca em roteiro ou horário fixo
    const ids = this.vinhetas.filter((v) => v.tipo !== "abertura" && v.tipo !== "avulsa" && !vinhetaLonga(v));
    const aberturas = this.vinhetas.filter((v) => v.tipo === "abertura" && !vinhetaLonga(v));
    const N = Number(this.config.vinhetaACadaMusicas) || 0;
    const epIndices = new Map();
    let t = 0, blocoAtual = null, cont = 0, ultima = null, idxVinheta = 0, iFixo = 0, iRoteiro = 0;
    let fila = [], roteiroAtual = null;

    /* próximo horário fixo "na hora exata" ainda não tocado: nada pode passar dele */
    const limiteFixo = () => {
      for (let k = iFixo; k < fixos.length; k++) if (fixos[k].ag.modo !== "depois") return fixos[k].seg;
      return Infinity;
    };
    const inicioRoteiro = () => (iRoteiro < roteiros.length ? roteiros[iRoteiro]._ini : Infinity);
    /* a programação automática também respeita o início do próximo roteiro e o fim do dia */
    const limiteExato = () => Math.min(limiteFixo(), inicioRoteiro(), DIA);
    /* cabe = termina até a hora marcada, ou passa no máximo 20 s (o finalzinho é cortado) */
    const TOLERANCIA_CORTE = 20;
    const cabe = (ref) => t + Math.max(1, Number(ref.duracao)) <= limiteExato() + TOLERANCIA_CORTE;
    const cabeInteira = (ref) => t + Math.max(1, Number(ref.duracao)) <= limiteExato() + 0.5;

    /* descanso: uma música só volta depois que 3/4 das outras tocaram, venha de que bloco vier */
    const DESCANSO = Math.floor((this.musicas.length - 1) * 0.75);
    /* virada do dia: cada dia é sorteado sozinho, então um terço das músicas fica reservado para fechar a noite
       e outro para abrir a manhã seguinte. Assim nada repete perto da meia-noite. */
    const virada = (dia) => {
      const lista = embaralhar(this.musicas, aleatorio(`${dia}|virada`)), n = Math.floor(lista.length / 3);
      return { abre: new Set(lista.slice(0, n).map((m) => m.id)), fecha: new Set(lista.slice(lista.length - n).map((m) => m.id)) };
    };
    const comeco = virada(data), fimDoDia = virada(proximaData(data));
    const JANELA = Math.min(2100, this.musicas.reduce((x, m) => x + Number(m.duracao), 0) * 0.3);
    const permitida = (id) => {
      if (t < JANELA) return comeco.abre.has(id);
      if (t < JANELA * 2) return !comeco.fecha.has(id);
      if (t > DIA - JANELA) return fimDoDia.fecha.has(id);
      if (t > DIA - JANELA * 2) return !fimDoDia.abre.has(id) && !fimDoDia.fecha.has(id);
      if (t > DIA - JANELA * 3) return !fimDoDia.fecha.has(id);
      return true;
    };

    const descansadas = (descanso, bloco) => {
      const tocouHa = new Map(); // id: quantas músicas atrás
      for (let k = linha.length - 1, n = 1; k >= 0 && tocouHa.size < this.musicas.length && n < 400; k--) {
        const x = linha[k];
        if (x.tipo !== "musica" || x.ref._episodio) continue;
        if (!tocouHa.has(x.ref.id)) tocouHa.set(x.ref.id, n);
        n++;
      }
      const ha = (m) => tocouHa.get(m.id) ?? Infinity;
      let base = this.musicas.filter((m) => permitida(m.id));
      if (!base.length) base = this.musicas;
      let pool = base.filter((m) => ha(m) > descanso);
      /* poucas músicas: fica com as que tocaram há mais tempo */
      if (!pool.length) pool = base.slice().sort((x, y) => (ha(y) > ha(x)) - (ha(y) < ha(x))).slice(0, Math.max(1, Math.floor(base.length / 8)));
      if (!bloco) return pool;
      const doBloco = new Set(this.poolDoBloco(bloco).map((m) => m.id)), preferidas = pool.filter((m) => doBloco.has(m.id));
      return preferidas.length ? preferidas : pool;
    };

    /* até 15 min antes de um horário fixo exato, escolhe músicas cuja soma termine na hora marcada */
    let plano = [];
    const planejar = (folga) => {
      const minimo = limiteExato() === DIA ? 0 : 1.5;
      for (const parte of [1, 0.8, 0.6, 0.4]) { // só encurta o descanso se não houver combinação que feche a hora
        const pool = embaralhar(descansadas(Math.floor(DESCANSO * parte)), aleatorio(`${data}|plano|${Math.round(t)}`));
        const lista = combinarDuracoes(pool, folga, minimo, TOLERANCIA_CORTE);
        if (lista.length) return lista;
      }
      return [];
    };

    /* nunca duas vinhetas seguidas: a segunda é pulada, venha de onde vier */
    const ultimoFoiVinheta = () => linha[linha.length - 1]?.tipo === "vinheta";
    const empurrar = (tipo, ref, bloco, extra = {}) => {
      if (tipo === "vinheta" && ultimoFoiVinheta()) {
        if (!extra._fixo || linha[linha.length - 1]._fixo) return;
        /* a de horário fixo tem preferência: sai a automática ou a do roteiro que tocaria antes */
        t = linha.pop().inicio;
      }
      const d = Math.max(1, Number(ref.duracao));
      const limite = extra._fixo ? DIA : extra.roteiroId ? Math.min(limiteFixo(), DIA) : limiteExato();
      const fim = Math.min(t + d, limite);
      linha.push({ tipo, ref, inicio: t, fim, blocoId: bloco.id, data, ...extra, ...(fim < t + d ? { _cortada: true } : {}) });
      t = fim;
    };

    /* toca os horários fixos que já chegaram */
    const tocarFixos = (bloco) => {
      let tocou = false;
      while (iFixo < fixos.length && fixos[iFixo].seg <= t + 0.5) {
        const f = fixos[iFixo++];
        empurrar(f.item.tipo, f.item.ref, bloco, { _fixo: true, agendamentoId: f.ag.id, horaMarcada: horaParaSeg(f.ag.hora) });
        if (f.item.tipo === "musica" && !f.item.ref._episodio) ultima = f.item.ref;
        tocou = true;
      }
      if (tocou) plano = [];
      return tocou;
    };

    /* faltam poucos segundos para um horário fixo exato: ele entra agora */
    const adiantarFixos = (bloco) => {
      for (let k = iFixo; k < fixos.length; k++) {
        fixos[k].seg = Math.min(fixos[k].seg, t);
        if (fixos[k].ag.modo !== "depois") break;
      }
      tocarFixos(bloco);
    };

    /* sorteia a próxima música entre as que estão descansadas; as do gênero do bloco têm preferência */
    const sortearMusica = (bloco) => {
      const pool = descansadas(DESCANSO, bloco);
      if (!pool.length) return null;
      const rnd = aleatorio(`${data}|sorteio|${linha.length}|${Math.round(t)}`);
      const cabem = pool.filter(cabe);
      if (cabem.length) return cabem[Math.floor(rnd() * cabem.length)];
      /* nenhuma descansada cabe antes do horário marcado: aceita uma que tocou há mais tempo e cabe */
      const outras = descansadas(Math.floor(DESCANSO / 2)).filter(cabe);
      return outras.length ? outras[Math.floor(rnd() * outras.length)] : pool[Math.floor(rnd() * pool.length)];
    };

    let guarda = 0;
    while (t < DIA && guarda++ < 20000) {
      const bloco = blocoEmDia(t);
      if (tocarFixos(bloco)) continue;
      /* chegou a hora de um roteiro: ele assume, e o que sobrou do anterior não toca */
      while (inicioRoteiro() <= t + 0.5) {
        roteiroAtual = roteiros[iRoteiro++];
        fila = roteiroAtual.itens.slice();
        plano = [];
      }
      if (fila.length) {
        const { item, pos } = fila[0];
        if (limiteFixo() - t < 30 && t + Number(item.ref.duracao) > limiteFixo() + TOLERANCIA_CORTE) { adiantarFixos(bloco); continue; }
        fila.shift();
        empurrar(item.tipo, item.ref, bloco, { roteiroId: roteiroAtual.id, posicao: pos });
        if (item.tipo === "musica" && !item.ref._episodio) ultima = item.ref;
        blocoAtual = bloco.id;
        cont = 0;
        continue;
      }
      /* sobram poucos segundos até um horário marcado e nenhuma música cabe:
         ele entra alguns segundos antes, em vez de cortar uma música no começo */
      const alvo = limiteExato();
      if (alvo < DIA && alvo - t < 60 && !this.musicas.some((m) => cabe(m))) {
        if (inicioRoteiro() < limiteFixo()) roteiros[iRoteiro]._ini = t;
        else adiantarFixos(bloco);
        continue;
      }
      if (bloco.id !== blocoAtual) {
        blocoAtual = bloco.id;
        cont = 0;
        if (this.config.aberturaDeBloco && aberturas.length && linha.length) {
          const ab = aberturas[idxVinheta % aberturas.length];
          if (cabeInteira(ab)) { idxVinheta++; empurrar("vinheta", ab, bloco); plano = []; continue; }
        }
      }

      /* bloco de programa: toca episódios em sequência */
      if (bloco.tipo === "programa" && bloco.programaId) {
        const prog = this.programas.find((p) => p.id === bloco.programaId);
        if (prog) {
          const eps = (prog.episodios || []).filter((e) => e.ativa !== false && Number(e.duracao) > 0);
          if (eps.length) {
            const idx = epIndices.get(bloco.id) || 0;
            empurrar("musica", { ...eps[idx % eps.length], _episodio: true, artista: prog.apresentador || "" }, bloco);
            epIndices.set(bloco.id, idx + 1);
            cont++;
            continue;
          }
        }
        /* programa sem episódios: cai para musical */
      }

      /* bloco musical */
      if (!plano.length) {
        const alvoPlano = limiteExato();
        if (alvoPlano - t <= 900 && alvoPlano - t > 30) plano = planejar(alvoPlano - t);
      }
      const musica = plano.length ? plano.shift() : sortearMusica(bloco);
      if (!musica) {
        const proximo = Math.min(iFixo < fixos.length ? fixos[iFixo].seg : Infinity, inicioRoteiro());
        if (proximo < DIA) { t = Math.max(t, proximo); continue; }
        break;
      }
      empurrar("musica", musica, bloco);
      ultima = musica;
      cont++;
      if (N > 0 && ids.length && cont % N === 0 && t < DIA && blocoEmDia(t).id === bloco.id && !plano.length && cabeInteira(ids[idxVinheta % ids.length])
        && t + Number(ids[idxVinheta % ids.length].duracao) < DIA - 60) { // perto da meia-noite não, para não encostar na primeira do dia seguinte
        empurrar("vinheta", ids[idxVinheta++ % ids.length], bloco);
      }
    }
    this._cache.set(data, linha);
    return linha;
  }

  /* o que está no ar em um instante (ms) */
  noAr(ms = this.agoraMs()) {
    const { data, seg } = this.partesNoFuso(ms);
    const linha = this.linhaDoDia(data);
    if (!linha.length) return null;
    let lo = 0, hi = linha.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (linha[mid].inicio <= seg) lo = mid; else hi = mid - 1;
    }
    const item = linha[lo];
    return {
      item, indice: lo, data, seg,
      offset: Math.max(0, seg - item.inicio),
      restante: Math.max(0, item.fim - seg),
      bloco: this.blocoEm(seg, data),
    };
  }

  /* itens a partir de uma posição, atravessando a meia-noite se precisar */
  sequencia(data, indice, quantidade, direcao = 1) {
    const out = [];
    let d = data, i = indice, linha = this.linhaDoDia(d);
    while (out.length < quantidade && linha.length) {
      i += direcao;
      if (i >= linha.length) { d = proximaData(d, 1); linha = this.linhaDoDia(d); i = 0; }
      if (i < 0) { d = proximaData(d, -1); linha = this.linhaDoDia(d); i = linha.length - 1; }
      out.push(linha[i]);
    }
    return out;
  }

  proximas(n = 4, a = this.noAr()) {
    if (!a) return [];
    return this.sequencia(a.data, a.indice, n * 3, 1).filter((x) => x.tipo === "musica" && x.inicio < DIA).slice(0, n);
  }

  anteriores(n = 6, a = this.noAr()) {
    if (!a) return [];
    return this.sequencia(a.data, a.indice, n * 3, -1).filter((x) => x.tipo === "musica").slice(0, n);
  }
}

/* ---------- capa generativa ---------- */
const PALETAS = {
  lofi: ["#2b1d3a", "#f2a65a", "#e85d75", "#ffd6a5"],
  synthwave: ["#160b33", "#ff2e88", "#7b2cff", "#21e1ff"],
  bossa: ["#0f3b33", "#f6c453", "#3ab795", "#fef6e4"],
  house: ["#0b0b18", "#ff5a1f", "#6b5bff", "#f4f1ff"],
  ambient: ["#0a1a2a", "#5fb3d9", "#b9a6ff", "#e8f6ff"],
  pop: ["#2a0b2e", "#ff4fa3", "#ffcc33", "#ffffff"],
};
export function paletaDe(genero, semente) {
  const p = PALETAS[normalizarGenero(genero)];
  if (p) return p;
  const r = aleatorio(normalizarGenero(genero) || String(semente) + "pal");
  const h = Math.floor(r() * 360);
  return [hslHex(h, 45, 9), hslHex((h + 30) % 360, 90, 60), hslHex((h + 200) % 360, 80, 62), hslHex(h, 60, 92)];
}

function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function desenharCapa(canvas, semente, genero) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const W = canvas.width, H = canvas.height;
  const r = aleatorio(String(semente));
  const [fundo, c1, c2, c3] = paletaDe(genero, semente);
  ctx.fillStyle = fundo;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) {
    const x = r() * W, y = r() * H, rad = W * (0.35 + r() * 0.5);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, [c1, c2, c3][i] + "cc");
    g.addColorStop(1, "transparent");
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.lineWidth = Math.max(1, W / 220);
  const linhas = 14 + Math.floor(r() * 10);
  const freq = 2 + r() * 5, amp = H * (0.03 + r() * 0.08), fase = r() * Math.PI * 2;
  for (let l = 0; l < linhas; l++) {
    const y0 = H * 0.18 + (l / linhas) * H * 0.64;
    ctx.strokeStyle = `rgba(255,255,255,${0.08 + 0.25 * (l / linhas)})`;
    ctx.beginPath();
    for (let x = 0; x <= W; x += W / 120) {
      const k = Math.sin((x / W) * Math.PI);
      const y = y0 + Math.sin((x / W) * Math.PI * freq + fase + l * 0.35) * amp * k * (0.3 + l / linhas);
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}
