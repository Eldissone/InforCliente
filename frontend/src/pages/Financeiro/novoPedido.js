import { apiRequest } from "/services/api.js";
import { getSessionUser } from "/services/auth.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast } from "/shared/ui.js";
import { sanitizeReturnTo } from "/shared/extraRequestModal.js";
import {
    initPurchaseOrderForm,
    ensureReferenceDataLoaded,
    applyTypeVisibility,
    applyQuoteRequirementVisibility,
    applyPedidoPresets,
    addItemRow,
    resetPedidoForm,
    fillPedidoForm,
    savePedido,
    uploadPedidoAttachment,
    aplicarMovimento,
    movimentoDoPedido,
    marcarJaPago,
    fillItemRows,
    ligarOrdemTrabalho,
} from "/shared/purchaseOrderForm.js";
import { apiUpload } from "/services/api.js";

const MAX_ATTACHMENT_MB = 20;

function returnToUrl() {
    const q = new URLSearchParams(window.location.search).get("returnTo");
    if (q) return sanitizeReturnTo(q);
    try {
        if (document.referrer) {
            const ref = new URL(document.referrer);
            if (ref.origin === window.location.origin) {
                return sanitizeReturnTo(`${ref.pathname}${ref.search}`);
            }
        }
    } catch { /* ignore */ }
    return sanitizeReturnTo("");
}

function wireBackLink() {
    for (const link of document.querySelectorAll(".pf-back, #btnCancelNovoPedido")) link.href = returnToUrl();
}

function showToast(msg, type = "info") {
    toast(msg, { type });
}

function apiError(err) {
    const e = err?.data?.error;
    if (e && typeof e === "object") {
        const fields = e.fieldErrors
            ? Object.entries(e.fieldErrors).flatMap(([k, msgs]) => (msgs || []).map((m) => `${k}: ${m}`))
            : [];
        const all = [...(e.formErrors || []), ...fields].filter(Boolean);
        if (all.length) return all.join(" · ");
    }
    if (typeof e === "string") {
        const map = {
            FORBIDDEN: "Sem permissão para esta acção",
            NOT_FOUND: "Pedido não encontrado",
            CANNOT_EDIT_IN_CURRENT_STATUS: "Este pedido já não pode ser editado neste estado",
            FILE_REQUIRED: "Seleccione um ficheiro",
            UPLOAD_FAILED: "Falha no envio do ficheiro",
        };
        return map[e] || e;
    }
    return err?.data?.message || err?.message || "Erro desconhecido";
}

// ─────────────────────────── Anexos ───────────────────────────
// PurchaseAttachment depende de uma requisição já existente, por isso num
// pedido novo os ficheiros ficam em memória e só sobem depois do POST.

const pendingFiles = [];
let uploadedAttachments = [];
let attachmentUploads = Promise.resolve();

function formatBytes(bytes) {
    const kb = Number(bytes) / 1024;
    if (kb < 1024) return `${kb.toFixed(0)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
}

function renderAttachments() {
    const list = document.getElementById("ccAttachmentList");
    if (!list) return;
    list.innerHTML = "";

    uploadedAttachments.forEach((att) => {
        list.appendChild(attachmentItem({
            name: att.fileName || "Documento",
            size: att.size,
            icon: "task_alt",
            removable: false,
        }));
    });

    pendingFiles.forEach((file, index) => {
        const el = attachmentItem({
            name: file.name,
            size: file.size,
            icon: "schedule",
            removable: true,
        });
        el.querySelector(".pf-attach-remove")?.addEventListener("click", () => {
            pendingFiles.splice(index, 1);
            renderAttachments();
        });
        list.appendChild(el);
    });
}

function attachmentItem({ name, size, icon, removable }) {
    const el = document.createElement("div");
    el.className = "pf-attach-item";
    el.innerHTML = `
        <span class="material-symbols-outlined">${icon}</span>
        <span class="pf-attach-name"></span>
        <span class="pf-attach-size">${size ? formatBytes(size) : ""}</span>
        ${removable ? `<button type="button" class="pf-attach-remove" aria-label="Remover ficheiro"><span class="material-symbols-outlined">close</span></button>` : ""}
    `;
    el.querySelector(".pf-attach-name").textContent = name;
    return el;
}

function queueFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const editId = document.getElementById("ccPedidoEditId")?.value || "";

    for (const file of files) {
        if (file.size > MAX_ATTACHMENT_MB * 1024 * 1024) {
            showToast(`"${file.name}" excede ${MAX_ATTACHMENT_MB} MB`, "error");
            continue;
        }
        pendingFiles.push(file);
    }
    renderAttachments();

    // Em edição o pedido já existe, por isso os anexos sobem de imediato.
    if (editId) flushAttachments(editId);
}

function flushAttachments(orderId) {
    if (!pendingFiles.length) return attachmentUploads;
    const queue = pendingFiles.splice(0, pendingFiles.length);
    renderAttachments();

    attachmentUploads = attachmentUploads.then(async () => {
        for (const file of queue) {
            try {
                const attachment = await uploadPedidoAttachment(orderId, file);
                uploadedAttachments.push(attachment || { fileName: file.name, size: file.size });
            } catch (err) {
                showToast(`Falha ao anexar "${file.name}": ${apiError(err)}`, "error");
            }
        }
        renderAttachments();
    });
    return attachmentUploads;
}

function bindAttachments() {
    const dropzone = document.getElementById("ccDropzone");
    const input = document.getElementById("ccAttachmentInput");
    if (!dropzone || !input) return;

    const openPicker = () => input.click();
    dropzone.addEventListener("click", openPicker);
    dropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openPicker();
        }
    });
    document.getElementById("btnCCAddFile")?.addEventListener("click", openPicker);

    input.addEventListener("change", () => {
        queueFiles(input.files);
        input.value = "";
    });

    ["dragenter", "dragover"].forEach((type) => {
        dropzone.addEventListener(type, (e) => {
            e.preventDefault();
            dropzone.classList.add("is-dragover");
        });
    });
    ["dragleave", "drop"].forEach((type) => {
        dropzone.addEventListener(type, (e) => {
            e.preventDefault();
            dropzone.classList.remove("is-dragover");
        });
    });
    dropzone.addEventListener("drop", (e) => queueFiles(e.dataTransfer?.files));
}

// ─────────────── Protótipo v749: criado com o comprovativo de pagamento ───────────────
// Com o comprovativo de pagamento anexado, o pedido fica logo pago (sem aprovação):
// indica-se a conta de saída e a data. Só para quem regista pagamentos.

let jaPago = false;
const hojeIso = () => new Date().toISOString().slice(0, 10);

function aplicarJaPago(on) {
    jaPago = Boolean(on);
    marcarJaPago(jaPago);
    document.getElementById("rqJaPagoBox")?.classList.toggle("hidden", !jaPago);
    const txt = document.getElementById("rqDocsTexto");
    if (txt) {
        txt.dataset.orig = txt.dataset.orig || txt.innerHTML;
        txt.innerHTML = jaPago ? "Anexe o <b>comprovativo de pagamento</b> (obrigatório)." : txt.dataset.orig;
    }
    const data = document.getElementById("rqPgData");
    if (jaPago && data && !data.value) data.value = document.getElementById("rqDataPedido")?.value || hojeIso();
    if (jaPago) {
        const cot = document.getElementById("rqCotSel");
        if (cot) cot.value = "N";
        applyQuoteRequirementVisibility();
    }
    setSubmitLabel(jaPago ? "Registar como pago" : "Submeter para aprovação");
}

async function prepararJaPago() {
    const wrap = document.getElementById("rqDocTipoWrap");
    const user = getSessionUser();
    const pode = (user?.role || "").toLowerCase() === "admin" || can("pedidosExtras", "pay");
    if (!wrap || !pode || movimentoDoPedido()) return;
    wrap.classList.remove("hidden");
    wrap.addEventListener("change", (e) => {
        if (e.target.name === "rqDocTipo") aplicarJaPago(e.target.value === "comprovativo");
    });
    try {
        const r = await apiRequest("/finance/options/cards");
        const sel = document.getElementById("rqPgConta");
        const cod = (c) => [c.bank, c.label].filter(Boolean).join(" ") + (c.lastDigits ? ` •${c.lastDigits}` : "");
        (r.items || [])
            .filter((c) => c.active !== false)
            .sort((a, b) => cod(a).localeCompare(cod(b), "pt", { numeric: true }))
            .forEach((c) => {
                if (!sel) return;
                const o = document.createElement("option");
                o.value = c.id;
                o.textContent = cod(c);
                sel.appendChild(o);
            });
    } catch { /* sem contas: a validação ao gravar avisa */ }
}

function dadosJaPago() {
    return {
        conta: document.getElementById("rqPgConta")?.value || "",
        data: document.getElementById("rqPgData")?.value || "",
        ref: (document.getElementById("rqPgRef")?.value || "").trim(),
    };
}

// ─────────────────────────── Formulário ───────────────────────────

function setSubmitLabel(text, { busy = false } = {}) {
    const btn = document.getElementById("btnSubmitNovoPedido");
    if (!btn) return;
    btn.disabled = busy;
    const label = btn.querySelector(".pf-btn-label");
    if (label) label.textContent = text;
    else btn.innerHTML = `<span class="material-symbols-outlined">save</span><span class="pf-btn-label">${text}</span>`;
}

// Protótipo v724: gravar o pedido só uma vez (um duplo clique criava dois pedidos iguais).
let aGravar = false;
let concluido = false;

async function onSubmit(e) {
    e.preventDefault();
    if (aGravar || concluido) return;
    const isEdit = Boolean(
        document.getElementById("ccPedidoEditId")?.value ||
        document.getElementById("ccPedidoExtraId")?.value
    );
    const mov = movimentoDoPedido();
    if (mov && !pendingFiles.length) {
        showToast("Anexe o comprovativo do pagamento.", "error");
        return;
    }
    const pg = jaPago && !isEdit ? dadosJaPago() : null;
    if (pg) {
        if (!pendingFiles.length) return showToast("Anexe o comprovativo de pagamento.", "error");
        if (!pg.conta || !pg.data) {
            document.getElementById(pg.conta ? "rqPgData" : "rqPgConta")?.focus();
            return showToast("Anexou um comprovativo de pagamento: indique a conta de saída e a data do pagamento.", "error");
        }
    }
    setSubmitLabel("A salvar...", { busy: true });
    aGravar = true;

    try {
        const result = await savePedido();
        if (!result) return;
        // O pedido já existe: daqui em diante o botão fica bloqueado até sair da página.
        concluido = true;

        // «Registar o Pagamento e Conciliar»: o pedido fica pago e ligado ao movimento.
        if (mov && result.saved?.id) {
            const fd = new FormData();
            fd.append("movementId", mov.id);
            fd.append("registarPagamento", "1");
            pendingFiles.splice(0).forEach((f) => fd.append("comprovativo", f));
            try {
                await apiUpload(`/purchase-orders/${encodeURIComponent(result.saved.id)}/bank-link`, fd);
                showToast(`Requisição ${result.saved.number} registada, paga e conciliada com o movimento.`, "success");
            } catch (err) {
                showToast(`A requisição ${result.saved.number} foi criada, mas não foi possível conciliar: ${apiError(err)}. Concilie-a na Conciliação Bancária.`, "error");
                setTimeout(() => { window.location.href = returnToUrl(); }, 2500);
                return;
            }
            window.location.href = returnToUrl();
            return;
        }

        // v749: criado com o comprovativo de pagamento — fica aprovado (dispensado) e pago.
        if (pg && result.saved?.id) {
            const fd = new FormData();
            fd.append("cardId", pg.conta);
            fd.append("paidAt", pg.data);
            if (pg.ref) fd.append("reference", pg.ref);
            pendingFiles.splice(0).forEach((f) => fd.append("comprovativo", f));
            try {
                await apiUpload(`/purchase-orders/${encodeURIComponent(result.saved.id)}/ja-pago`, fd);
                showToast(`Pedido ${result.saved.number} registado como pago.`, "success");
            } catch (err) {
                showToast(`O pedido ${result.saved.number} foi gravado, mas não foi possível registar o pagamento: ${apiError(err)}.`, "error");
                setTimeout(() => { window.location.href = returnToUrl(); }, 3000);
                return;
            }
            window.location.href = returnToUrl();
            return;
        }

        const { saved, requiresQuote } = result;
        const extraId = document.getElementById("ccPedidoExtraId")?.value;
        if (!extraId && saved?.id) {
            await attachmentUploads;
            await flushAttachments(saved.id);
        }

        const number = saved?.number;
        showToast(
            isEdit
                ? (number ? `Pedido ${number} actualizado` : "Pedido actualizado")
                : number
                    ? (requiresQuote
                        ? `Requisição ${number} criada e enviada às Compras para cotação`
                        : `Requisição ${number} submetida para aprovação`)
                    : "Pedido criado com sucesso",
            "success"
        );
        window.location.href = returnToUrl();
    } catch (err) {
        showToast(apiError(err), "error");
        // O pedido já foi gravado: não se deixa gravar outra vez, volta-se à lista.
        if (concluido) setTimeout(() => { window.location.href = returnToUrl(); }, 2500);
    } finally {
        aGravar = false;
        if (concluido) setSubmitLabel("A abrir…", { busy: true });
        else setSubmitLabel(isEdit ? "Guardar alterações" : jaPago ? "Registar como pago" : "Submeter para aprovação");
    }
}

async function startNewPedido() {
    resetPedidoForm();
    addItemRow();

    const due = new Date();
    due.setDate(due.getDate() + 7);
    const dateEl = document.getElementById("ccPedidoData");
    if (dateEl) dateEl.value = due.toISOString().slice(0, 10);

    const user = getSessionUser();
    const solicitante = document.getElementById("ccPedidoSolicitante");
    if (solicitante && !solicitante.value) solicitante.value = user?.name || user?.email || "";

    applyTypeVisibility();
    applyQuoteRequirementVisibility();
    try {
        await ensureReferenceDataLoaded();
    } catch { /* dados de referência são melhor-esforço */ }
    await applyPedidoPresets(readCreatePresets());
    preencherLinhaDoEndereco();

    // Vindo da Conciliação Bancária › «Registar o Pagamento e Conciliar».
    const movId = new URLSearchParams(window.location.search).get("movimento");
    if (movId) {
        try {
            const r = await apiRequest(`/finance/bank-movements?id=${encodeURIComponent(movId)}`);
            const m = (r.items || [])[0];
            if (!m) throw new Error("movimento não encontrado");
            if (m.direction !== "SAIDA" || m.purchaseOrderId) throw new Error("este movimento não é uma saída por conciliar");
            aplicarMovimento(m);
        } catch (err) {
            showToast(`Não foi possível abrir o movimento: ${apiError(err)}`, "error");
        }
    }
}

/**
 * Pré-preenchimento opcional por endereço (ex.: RH › Seguros › «Pedir Renovação»):
 * ?linhaDesc=…&linhaValor=…(com IVA)&linhaIva=14&linhaObs=…&venc=AAAA-MM-DD.
 * Só se aplica quando os parâmetros existem; o resto do formulário fica igual.
 */
function preencherLinhaDoEndereco() {
    const q = new URLSearchParams(window.location.search);
    const desc = (q.get("linhaDesc") || "").trim();
    const venc = q.get("venc") || "";
    // Frota › viatura: «Requisição de Combustível», «Requisição de Fundos», «Solicitar pagamento»
    const viat = (q.get("viatura") || "").trim();
    const nat = (q.get("natureza") || "").trim();
    const vEl = document.getElementById("ccPedidoViatura");
    if (viat && vEl) vEl.value = viat;
    const nEl = document.getElementById("rqFrotaNatureza");
    if (nat && nEl) {
        if (![...nEl.options].some((o) => o.value === nat)) nEl.add(new Option(nat, nat));
        nEl.value = nat;
        nEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // Oficina › OT › «Gerar Requisição de Compra»: as linhas da cotação e a ligação à OT
    const ot = (q.get("ot") || "").trim();
    if (ot) ligarOrdemTrabalho(ot, q.get("otCode") || "");
    let linhas = null;
    try {
        linhas = q.get("linhas") ? JSON.parse(q.get("linhas")) : null;
    } catch {
        linhas = null;
    }
    if (Array.isArray(linhas) && linhas.length) {
        fillItemRows(linhas.slice(0, 80));
        const obs = (q.get("obs") || "").trim();
        const j = document.getElementById("ccPedidoJust");
        if (obs && j && !j.value) j.value = obs;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(venc)) {
        const d = document.getElementById("ccPedidoData");
        if (d) d.value = venc;
    }
    if (!desc) return;
    const tr = document.querySelector("#ccItemsBody .cc-item-row");
    if (!tr) return;
    const set = (sel, v) => {
        const el = tr.querySelector(sel) || tr._det?.querySelector(sel);
        if (!el || v === "" || v == null) return;
        el.value = String(v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const iva = Number(q.get("linhaIva") || 14);
    const total = Number(q.get("linhaValor") || 0);
    set(".cc-item-desc", desc.toUpperCase());
    set(".cc-item-vat", iva);
    // O valor vem com IVA (o prémio do seguro); o preço da linha é sem IVA.
    if (total > 0) set(".cc-item-price", Math.round((total / (1 + iva / 100)) * 100) / 100);
    set(".cc-item-obs", q.get("linhaObs") || "");
}

function readCreatePresets() {
    const q = new URLSearchParams(window.location.search);
    const flag = (key) => {
        const v = q.get(key);
        return v === "1" || v === "true";
    };
    return {
        type: q.get("type") || "",
        projectId: q.get("projectId") || "",
        costCenterId: q.get("costCenterId") || "",
        costCategoryId: q.get("costCategoryId") || q.get("generalCostCenterId") || "",
        lockType: flag("lockType"),
        lockProject: flag("lockProject"),
        // G1 Impostos › «Criar pedido de pagamento».
        imposto: q.get("obrigacao")
            ? {
                  obrigacaoId: q.get("obrigacao"),
                  tipo: q.get("imp") || "",
                  mes: q.get("mes") || "",
                  limite: q.get("limite") || "",
                  valor: q.get("valor") || "",
                  rupe: q.get("rupe") || "",
              }
            : null,
    };
}

async function startEditPedido(id) {
    try {
        const order = await apiRequest(`/purchase-orders/${id}`);
        resetPedidoForm();
        await fillPedidoForm(order);

        document.title = `Info Gestor — ${order.number || "Editar pedido"}`;
        setSubmitLabel("Guardar alterações");

        uploadedAttachments = order.requisition?.attachments || [];
        renderAttachments();
    } catch (err) {
        showToast("Não foi possível abrir o pedido para edição: " + apiError(err), "error");
        setTimeout(() => { window.location.href = returnToUrl(); }, 2000);
    }
}

function extraAsPedido(extra) {
    return {
        id: extra.id,
        number: extra.number || `PE-${String(extra.id || "").slice(-6).toUpperCase()}`,
        priority: extra.priority,
        requestedByName: extra.requestedBy,
        needDate: extra.desiredDate,
        description: extra.description,
        justification: extra.notes,
        requiresQuote: extra.requiresQuote,
        projectId: extra.type === "OBRA" ? extra.projectId : extra.projectId,
        costCenterId: extra.costCenterId,
        costCategoryId: extra.costCategoryId,
        supplierId: extra.supplierId,
        supplierName: extra.supplierName || extra.supplierRef?.name,
        supplier: extra.supplierRef,
        items: (extra.items || []).map((it) => ({
            name: it.description || it.name,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            notes: it.notes,
        })),
    };
}

async function startEditExtra(extraId) {
    try {
        const extra = await apiRequest(`/extra-requests/${extraId}`);
        resetPedidoForm();
        const order = extraAsPedido(extra);
        await fillPedidoForm(order, { extra: true });
        await applyPedidoPresets({
            type: extra.type,
            projectId: extra.projectId,
            costCenterId: extra.costCenterId,
            costCategoryId: extra.costCategoryId,
        });

        document.title = `Info Gestor — ${order.number}`;
        setSubmitLabel("Guardar alterações");
    } catch (err) {
        showToast("Não foi possível abrir o pedido para edição: " + apiError(err), "error");
        setTimeout(() => { window.location.href = returnToUrl(); }, 2000);
    }
}

async function guardAccess() {
    const user = getSessionUser();
    if (!user) return false;
    await initPermissionLayer();
    if ((user.role || "").toLowerCase() === "admin") return true;
    if (can("pedidosExtras", "view")) return true;
    return guardPageAccess("pedidosExtras", "view");
}

async function init() {
    if (!(await guardAccess())) return;

    wireLogout();
    wireUsersNav();
    initMobileMenu();

    initPurchaseOrderForm({ showToast, apiError });
    bindAttachments();
    wireBackLink();
    document.getElementById("formNovoPedido")?.addEventListener("submit", onSubmit);

    const q = new URLSearchParams(window.location.search);
    const editId = q.get("id");
    const extraId = q.get("extraId");
    if (editId) await startEditPedido(editId);
    else if (extraId) await startEditExtra(extraId);
    else {
        await startNewPedido();
        await prepararJaPago();
    }
}

init();
