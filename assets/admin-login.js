// Login do Estúdio (Supabase Auth). Só monta o painel depois que o servidor confirma o admin.
// A chave abaixo é a "publishable": feita para ficar no navegador, não dá acesso a dados.
// O código do painel é público no repositório; quem impede alterações na rádio são
// o token do GitHub e as chaves do R2, que nunca devem ser gravados aqui.
const URL_AUTH = "https://zwlvqrypqajfmzjzbfdj.supabase.co/auth/v1";
const CHAVE_PUBLICA = "sb_publishable_2wvPPLx1Ls8LOzoTtb6Nvg_8w8JESoe";
const ADMIN_ID = "2c1355b9-bf67-497f-a862-1caeac341647";
const SESSAO = "radioPrompt.sessao";

const telaLogin = document.getElementById("login");
const form = document.getElementById("formLogin");
const aviso = document.getElementById("loginAviso");
const botao = form.querySelector("button");

// sessionStorage: a sessão termina quando a aba é fechada.
const lerSessao = () => { try { return sessionStorage.getItem(SESSAO); } catch { return null; } };
const gravarSessao = (t) => { try { sessionStorage.setItem(SESSAO, t); } catch {} };
const apagarSessao = () => { try { sessionStorage.removeItem(SESSAO); } catch {} };

function chamar(caminho, { token, ...opcoes } = {}) {
  const headers = { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(URL_AUTH + caminho, { ...opcoes, headers, cache: "no-store" });
}

async function ehAdmin(token) {
  const r = await chamar("/user", { token });
  if (r.status >= 500) throw new Error("Servidor de login indisponível.");
  return r.ok && (await r.json()).id === ADMIN_ID;
}

const encerrar = (token) => chamar("/logout?scope=local", { method: "POST", token }).catch(() => {});

async function abrirEstudio() {
  const modelo = document.getElementById("estudio");
  telaLogin.remove();
  document.body.append(modelo.content.cloneNode(true));
  modelo.remove();
  document.getElementById("sair").addEventListener("click", async () => {
    const token = lerSessao();
    apagarSessao();
    if (token) await encerrar(token);
    location.reload();
  });
  import("./acessos.js?v=3").then((m) => m.iniciarAcessos(CHAVE_PUBLICA, lerSessao)).catch((e) => console.warn("Acessos indisponíveis", e));
  await import("./admin.js?v=sem-repique-1");
}

function mostrarLogin(mensagem = "") {
  telaLogin.hidden = false;
  aviso.textContent = mensagem;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  aviso.textContent = "";
  botao.disabled = true;
  try {
    const r = await chamar("/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email: form.email.value.trim(), password: form.senha.value }),
    });
    form.senha.value = "";
    if (r.status === 429) return mostrarLogin("Muitas tentativas. Aguarde alguns minutos e tente de novo.");
    if (r.status >= 500) return mostrarLogin("Servidor de login indisponível. Tente de novo em instantes.");
    if (!r.ok) return mostrarLogin("E-mail ou senha incorretos.");
    const { access_token: token } = await r.json();
    if (!(await ehAdmin(token))) {
      await encerrar(token);
      return mostrarLogin("Esta conta não tem acesso ao Estúdio.");
    }
    gravarSessao(token);
    await abrirEstudio();
  } catch {
    mostrarLogin("Não foi possível entrar. Verifique a internet e tente de novo.");
  } finally {
    botao.disabled = false;
  }
});

async function comecar() {
  const token = lerSessao();
  if (!token) return mostrarLogin();
  let liberado;
  try { liberado = await ehAdmin(token); }
  catch { return mostrarLogin("Não foi possível confirmar seu acesso. Entre de novo."); }
  if (liberado) return abrirEstudio();
  apagarSessao();
  mostrarLogin("Sua sessão expirou. Entre de novo.");
}
comecar();
