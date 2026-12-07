/**
 * «+ Criar novo terceiro» a partir de qualquer ecrã (protótipo: a mesma ficha
 * `FXDRAW.terc` abre por cima do ecrã onde se está e volta com o terceiro escolhido).
 *
 * Abre a ficha única `/registos/terceiros` em modo `embed` numa janela por cima
 * e devolve o terceiro criado (a mesma resposta de `POST /suppliers/terceiro`,
 * com `id`, `name`, `nif`, `code`, `roles`, `clientId`…), ou `null` se cancelar.
 *
 *   const t = await abrirNovoTerceiro({ tipo: "fornecedor", nif, nome });
 *
 * Só aceita mensagens da mesma origem e da própria janela (iframe) que abriu.
 */

let aberto = null;

export function abrirNovoTerceiro({ tipo = "", nif = "", nome = "" } = {}) {
  return abrirFicha({ tipo, nif, nome }, "Novo terceiro");
}

/**
 * Editar cliente com a mesma ficha (lista de Clientes). Devolve
 * `{ guardado: terceiro }`, `{ excluido: true }` ou `null` se fechar sem gravar.
 */
export function abrirEditarCliente(clienteId) {
  return abrirFicha({ cliente: clienteId }, "Editar cliente");
}

function abrirFicha({ tipo = "", nif = "", nome = "", cliente = "" } = {}, titulo = "Novo terceiro") {
  if (aberto) return aberto;
  aberto = new Promise((resolve) => {
    const qs = new URLSearchParams({ embed: "1" });
    if (cliente) qs.set("cliente", String(cliente));
    if (tipo) qs.set("tipo", String(tipo).toLowerCase());
    if (nif) qs.set("nif", String(nif));
    if (nome) qs.set("nome", String(nome));

    const ov = document.createElement("div");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", titulo);
    ov.style.cssText = "position:fixed;inset:0;z-index:9990;background:rgba(15,23,42,.45);display:flex;justify-content:flex-end";
    ov.innerHTML = `
      <div style="position:relative;width:min(1100px,100%);height:100%;background:#f8fafc;box-shadow:-20px 0 50px rgba(0,0,0,.25);border-radius:16px 0 0 16px;overflow:hidden">
        <button type="button" data-tm-x aria-label="Fechar" title="Fechar (Esc)"
          style="position:absolute;top:10px;right:12px;z-index:2;width:2.25rem;height:2.25rem;border:1px solid #e2e8f0;border-radius:8px;background:#fff;cursor:pointer;font-size:1rem;color:#64748b">✕</button>
        <iframe title="${titulo}" src="/registos/terceiros?${qs}" style="width:100%;height:100%;border:0;display:block"></iframe>
      </div>`;
    document.body.appendChild(ov);
    const frame = ov.querySelector("iframe");

    const fim = (valor) => {
      window.removeEventListener("message", onMsg);
      document.removeEventListener("keydown", onKey);
      ov.remove();
      aberto = null;
      resolve(valor);
    };
    function onMsg(e) {
      if (e.origin !== window.location.origin || e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.type === "terceiro:criado" && d.terceiro?.id) fim(cliente ? { guardado: d.terceiro } : d.terceiro);
      else if (d.type === "terceiro:guardado" && d.terceiro?.id) fim(cliente ? { guardado: d.terceiro } : d.terceiro);
      else if (d.type === "terceiro:excluido") fim({ excluido: true });
      else if (d.type === "terceiro:cancelado") fim(null);
    }
    function onKey(e) {
      if (e.key === "Escape") fim(null);
    }
    window.addEventListener("message", onMsg);
    document.addEventListener("keydown", onKey);
    ov.querySelector("[data-tm-x]").addEventListener("click", () => fim(null));
    ov.addEventListener("click", (e) => {
      if (e.target === ov) fim(null);
    });
  });
  return aberto;
}
