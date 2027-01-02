/* Artista em destaque: o card aparece sozinho entre as datas de início e fim de data/destaques.json
   (horário de Brasília, as duas datas inclusas) e some quando o período acaba.
   Os horários vêm da própria grade: o destaque não muda a programação. */
import { proximaData, segParaHora } from "./motor.js?v=sorteio-1";

const diaMes = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" });
const periodo = ({ inicio, fim }) => {
  const mesmoMes = inicio.slice(0, 7) === fim.slice(0, 7);
  return `${mesmoMes ? Number(inicio.slice(8)) : diaMes(inicio)} a ${diaMes(fim)}`;
};
const juntar = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}` : l[0]);

export async function configurarDestaque({ prog, naPlaylist, incluir, tocando, alternar }) {
  const $ = (id) => document.getElementById(id);
  let lista = [], atual = null;

  async function carregar() {
    try {
      const r = await fetch(`data/destaques.json?v=${Date.now()}`, { cache: "no-store" });
      if (r.ok) lista = await r.json();
    } catch (e) { /* sem o arquivo, a rádio segue sem o card */ }
  }

  /* as próximas vezes em que a música entra na grade: hoje ou, se já passou, amanhã */
  function horarios(id) {
    const { data, seg } = prog.partesNoFuso(prog.agoraMs());
    const vezes = (dia, desde) => prog.linhaDoDia(dia).filter((x) => x.tipo === "musica" && x.ref.id === id && x.inicio > desde)
      .slice(0, 3).map((x) => segParaHora(x.inicio));
    const hoje = vezes(data, seg);
    if (hoje.length) return `Na rádio hoje, por volta de ${juntar(hoje)}`;
    const amanha = vezes(proximaData(data), -1);
    return amanha.length ? `Na rádio amanhã, por volta de ${juntar(amanha)}` : "";
  }

  function atualizar() {
    const { data } = prog.partesNoFuso(prog.agoraMs());
    const d = lista.find((x) => x.artista && x.inicio <= data && data <= x.fim) || null;
    $("artista-em-destaque").hidden = !d;
    if (!d) { atual = null; return; }
    if (atual !== d) {
      atual = d;
      $("destaqueFoto").src = d.foto;
      $("destaqueFoto").alt = d.fotoDescricao || d.artista;
      $("destaqueNome").textContent = d.artista;
      $("destaqueEstilo").textContent = d.estilo || "";
      $("destaqueTexto").textContent = d.texto || "";
      $("destaquePeriodo").textContent = periodo(d);
    }
    // música fora do ar: fica só a apresentação do artista
    const m = prog.musicas.find((x) => x.id === d.musicaId);
    $("destaqueMusica").hidden = $("destaqueAcoes").hidden = !m;
    if (!m) return;
    $("destaqueCapa").hidden = !m.capa;
    if (m.capa && $("destaqueCapa").getAttribute("src") !== m.capa) $("destaqueCapa").src = m.capa;
    $("destaqueTitulo").textContent = m.titulo;
    $("destaqueHorarios").textContent = horarios(m.id);
    $("destaqueOuvir").textContent = tocando(m.id) ? "Pausar" : "Ouvir a música";
    const dentro = naPlaylist(m.id);
    $("destaqueJuntar").disabled = dentro;
    $("destaqueJuntar").textContent = dentro ? "Na sua playlist" : "Pôr na playlist";
  }

  $("destaqueOuvir").addEventListener("click", () => { alternar(atual.musicaId); atualizar(); });
  $("destaqueJuntar").addEventListener("click", () => { incluir(atual.musicaId); atualizar(); });
  await carregar();
  atualizar();
  setInterval(atualizar, 30 * 1000);
  setInterval(() => carregar().then(atualizar), 10 * 60 * 1000);
  return { atualizar };
}
