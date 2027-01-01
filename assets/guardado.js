/* Listas guardadas no aparelho do ouvinte (playlist e favoritas). */
export function lerLista(chave) {
  try { const g = JSON.parse(localStorage.getItem(chave)); return Array.isArray(g) ? [...new Set(g.map(String))] : []; } catch { return []; }
}

let pediu = false;
export function guardarLista(chave, ids) {
  try { localStorage.setItem(chave, JSON.stringify(ids)); } catch { return; /* vale só nesta visita */ }
  // pede ao navegador para não apagar as listas quando faltar espaço no aparelho
  if (!pediu) { pediu = true; navigator.storage?.persist?.().catch(() => {}); }
}

/* avisa quando outra aba da rádio muda a lista, para uma não apagar o que a outra salvou */
export function aoMudarEmOutraAba(chave, fn) {
  window.addEventListener("storage", (e) => { if (e.key === chave || e.key === null) fn(lerLista(chave)); });
}
