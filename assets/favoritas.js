/* Curtidas do ouvinte: a lista de favoritas fica no aparelho dele.
   Ao servidor vai só +1 ou -1 na música, sem nada que identifique a pessoa. */
const URL_CURTIR = "https://zwlvqrypqajfmzjzbfdj.supabase.co/rest/v1/rpc/radio_curtir";
const CHAVE_PUBLICA = "sb_publishable_2wvPPLx1Ls8LOzoTtb6Nvg_8w8JESoe";
const GUARDADAS = "radioPrompt.favoritas";
const naRadio = /(^|\.)radioprompt\.com\.br$/.test(location.hostname); // testes locais não somam

export const CORACAO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3S3.5 15.4 3.5 9.3A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8.5 2.4c0 6.1-8.5 11-8.5 11z"/></svg>';

let ids = [];
try { const g = JSON.parse(localStorage.getItem(GUARDADAS)); if (Array.isArray(g)) ids = [...new Set(g.map(String))]; } catch { /* sem armazenamento */ }
const ouvintes = new Set();

export const favoritas = {
  ids: () => ids.slice(),
  tem: (id) => ids.includes(id),
  aoMudar: (fn) => ouvintes.add(fn),
  /* devolve true se a música passou a ser favorita; a mais recente fica em primeiro */
  alternar(id) {
    const curtiu = !ids.includes(id);
    ids = curtiu ? [id, ...ids] : ids.filter((x) => x !== id);
    try { localStorage.setItem(GUARDADAS, JSON.stringify(ids)); } catch { /* vale só nesta visita */ }
    ouvintes.forEach((fn) => fn());
    if (naRadio) {
      fetch(URL_CURTIR, {
        method: "POST", keepalive: true,
        headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" },
        body: JSON.stringify({ p_musica: id, p_curtir: curtiu }),
      }).catch((e) => console.warn("Curtida guardada só no aparelho", e));
    }
    return curtiu;
  },
};
