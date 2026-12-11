// Painel "Giro Prompt": notícias, curiosidades e atualidades da rádio.
// Lê data/noticias.json (editado no Estúdio) e alterna com o painel "O prompt no ar".
const $ = (id) => document.getElementById(id);
const ROTACAO_MS = 9000;

async function carregar() {
  try {
    const r = await fetch(`data/noticias.json?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return [];
    const lista = await r.json();
    return Array.isArray(lista) ? lista.filter((n) => n && n.ativa !== false && (n.titulo || n.texto)) : [];
  } catch { return []; }
}

function iniciar(lista) {
  const secao = document.querySelector(".terminal");
  const abas = $("terminalAbas"), giro = $("giro");
  if (!secao || !abas || !giro || !lista.length) return;

  let i = 0, timer = null, pausado = false;
  const aba = { prompt: $("abaPrompt"), giro: $("abaGiro") };
  const pontos = $("giroPontos");

  abas.hidden = false;
  secao.classList.add("com-abas");

  pontos.innerHTML = lista.map((_, k) => `<button type="button" data-i="${k}" aria-label="Notícia ${k + 1}"></button>`).join("");

  function montar(n) {
    $("giroCategoria").textContent = n.categoria || "Notícia";
    const el = $("giroTexto");
    el.textContent = "";
    const t = document.createElement("strong"); t.textContent = n.titulo || "";
    const p = document.createElement("span"); p.textContent = n.texto || "";
    el.append(t, p);
    if (n.link && /^https?:\/\//i.test(n.link)) {
      const a = document.createElement("a");
      a.href = n.link; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Saiba mais";
      el.append(a);
    }
    [...pontos.children].forEach((b, k) => b.classList.toggle("ativo", k === i));
  }

  function ir(k) { i = (k + lista.length) % lista.length; montar(lista[i]); reiniciar(); }
  function reiniciar() {
    clearInterval(timer);
    if (lista.length > 1 && !pausado) timer = setInterval(() => { if (!giro.hidden) { i = (i + 1) % lista.length; montar(lista[i]); } }, ROTACAO_MS);
  }

  function mostrar(qual) {
    const noGiro = qual === "giro";
    secao.classList.toggle("modo-giro", noGiro);
    giro.hidden = !noGiro;
    aba.prompt.setAttribute("aria-selected", String(!noGiro));
    aba.giro.setAttribute("aria-selected", String(noGiro));
    try { sessionStorage.setItem("radioPrompt.painel", qual); } catch {}
    if (noGiro) { montar(lista[i]); reiniciar(); } else clearInterval(timer);
  }

  aba.prompt.addEventListener("click", () => mostrar("prompt"));
  aba.giro.addEventListener("click", () => mostrar("giro"));
  $("giroAnterior").addEventListener("click", () => ir(i - 1));
  $("giroProxima").addEventListener("click", () => ir(i + 1));
  pontos.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) ir(Number(b.dataset.i)); });
  giro.addEventListener("mouseenter", () => { pausado = true; clearInterval(timer); });
  giro.addEventListener("mouseleave", () => { pausado = false; reiniciar(); });

  let inicial = "prompt";
  try { inicial = sessionStorage.getItem("radioPrompt.painel") || "prompt"; } catch {}
  mostrar(inicial === "giro" ? "giro" : "prompt");
}

carregar().then(iniciar);
