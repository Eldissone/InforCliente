/**
 * Modo demonstração do portal do cliente.
 *
 * Ativa-se com `?demo=1` no URL (ou `localStorage["InfoCliente.portalDemo"] = "1"`)
 * e substitui apenas as respostas das APIs do portal por dados de exemplo.
 * Nenhuma escrita é feita na base de dados e o modo fica sempre identificado
 * por uma faixa visível no topo da página.
 */

const DEMO_STORAGE_KEY = "InfoCliente.portalDemo";

const DEMO_PDF = "comprovativo-1783420894849.pdf";
const DEMO_IMAGE = "clients/cmo1lp6rv0004hxn0559wrdi6/1776351406485-485868341.png";

const TALATONA = "demo-talatona";
const CAZENGA = "demo-cazenga";
const VIANA = "demo-viana";

function project({
  id,
  name,
  location,
  region,
  referencia,
  empreiteiro,
  startDate,
  dueDate,
  budget,
  paid,
  progress,
  director,
  technicians,
  activeStaffCount,
  lastAccidentDate,
  safetyHistory,
}) {
  return {
    id,
    name,
    location,
    region,
    subempreiteiro: null,
    referencia,
    empreiteiro,
    startDate,
    dueDate,
    budget,
    paid,
    debt: budget - paid,
    progress,
    currency: "AOA",
    director: { name: director.name, photo: null, phone: director.phone, email: director.email },
    technicians,
    lastAccidentDate,
    activeStaffCount,
    safetyHistory,
  };
}

const PROJECTS = [
  project({
    id: TALATONA,
    name: "Edifício Residencial Talatona",
    location: "Talatona",
    region: "Luanda",
    referencia: "OBR-2026-014",
    empreiteiro: "Construtora Kilamba, Lda.",
    startDate: "2026-02-12T08:00:00.000Z",
    dueDate: "2027-01-30T17:00:00.000Z",
    budget: 486500000,
    paid: 318900000,
    progress: 62,
    director: {
      name: "Eng.º Paulo Mendes",
      phone: "+244 923 114 502",
      email: "paulo.mendes@infocliente.ao",
    },
    technicians: [
      { name: "Ana Kiala", role: "Engenheira de obra", phone: "+244 926 551 208", email: "ana.kiala@infocliente.ao", photo: null },
      { name: "Rui Domingos", role: "Encarregado geral", phone: "+244 931 884 016", email: "rui.domingos@infocliente.ao", photo: null },
      { name: "Sofia Bumba", role: "Técnica de segurança", phone: "+244 924 730 119", email: "sofia.bumba@infocliente.ao", photo: null },
    ],
    activeStaffCount: 64,
    lastAccidentDate: "2026-07-12T09:00:00.000Z",
    safetyHistory: [
      { month: "Jun", count: 0 },
      { month: "Jul", count: 1 },
      { month: "Ago", count: 0 },
      { month: "Set", count: 0 },
      { month: "Out", count: 0 },
    ],
  }),
  project({
    id: CAZENGA,
    name: "Reabilitação do Hospital Municipal do Cazenga",
    location: "Cazenga",
    region: "Luanda",
    referencia: "OBR-2026-021",
    empreiteiro: "Obras & Saúde Angola",
    startDate: "2026-06-01T08:00:00.000Z",
    dueDate: "2027-12-31T17:00:00.000Z",
    budget: 1240000000,
    paid: 410000000,
    progress: 35,
    director: {
      name: "Eng.ª Marta Kiala",
      phone: "+244 923 776 410",
      email: "marta.kiala@infocliente.ao",
    },
    technicians: [
      { name: "João Cabral", role: "Engenheiro residente", phone: "+244 929 118 640", email: "joao.cabral@infocliente.ao", photo: null },
      { name: "Teresa Nzinga", role: "Arquitecta", phone: "+244 932 405 771", email: "teresa.nzinga@infocliente.ao", photo: null },
    ],
    activeStaffCount: 88,
    lastAccidentDate: "2026-09-04T10:30:00.000Z",
    safetyHistory: [
      { month: "Jul", count: 0 },
      { month: "Ago", count: 0 },
      { month: "Set", count: 1 },
      { month: "Out", count: 0 },
    ],
  }),
  project({
    id: VIANA,
    name: "Armazém Logístico de Viana",
    location: "Viana",
    region: "Luanda",
    referencia: "OBR-2025-009",
    empreiteiro: "Atlântico Engenharia",
    startDate: "2026-01-15T08:00:00.000Z",
    dueDate: "2026-09-30T17:00:00.000Z",
    budget: 320000000,
    paid: 320000000,
    progress: 100,
    director: {
      name: "Eng.º Hélder Santos",
      phone: "+244 927 302 118",
      email: "helder.santos@infocliente.ao",
    },
    technicians: [
      { name: "Nelson Vieira", role: "Fiscal de obra", phone: "+244 933 220 516", email: "nelson.vieira@infocliente.ao", photo: null },
    ],
    activeStaffCount: 0,
    lastAccidentDate: null,
    safetyHistory: [],
  }),
];

function task(projectId, itemGroup, description, unit, expectedQty, executedQty, unitValue, extra = {}) {
  return {
    id: `${projectId}-${extra.code || description}`.replace(/\s+/g, "-").toLowerCase(),
    projectId,
    itemGroup,
    wbsCode: extra.code || null,
    itemCode: extra.code || null,
    parentId: extra.parentId || null,
    order: extra.order || 0,
    description,
    expectedQty: String(expectedQty),
    executedQty: String(executedQty),
    unit,
    unitValue: String(unitValue),
    unitValueMaterial: null,
    unitValueService: null,
    totalValue: String(expectedQty * unitValue),
    currency: "AOA",
    createdAt: "2026-02-20T10:00:00.000Z",
  };
}

const TASKS = {
  [TALATONA]: [
    task(TALATONA, "Trabalhos preparatórios", "Estaleiro e trabalhos preparatórios", "vg", 1, 1, 12400000, { code: "01.01", order: 1 }),
    task(TALATONA, "Trabalhos preparatórios", "Demolições e limpeza do terreno", "m2", 1850, 1850, 6800, { code: "01.02", order: 2 }),
    task(TALATONA, "Estrutura de betão armado", "Fundações e ensoleiramento", "m3", 420, 420, 148000, { code: "02.01", order: 3 }),
    task(TALATONA, "Estrutura de betão armado", "Pilares e núcleos", "m3", 360, 288, 165000, { code: "02.02", order: 4 }),
    task(TALATONA, "Estrutura de betão armado", "Lajes dos pisos 1 a 5", "m2", 3100, 1984, 42000, { code: "02.03", order: 5 }),
    task(TALATONA, "Alvenaria e revestimentos", "Alvenaria de blocos", "m2", 4200, 2604, 18500, { code: "03.01", order: 6 }),
    task(TALATONA, "Alvenaria e revestimentos", "Reboco interior e exterior", "m2", 6800, 3128, 9200, { code: "03.02", order: 7 }),
    task(TALATONA, "Instalações técnicas", "Rede eléctrica e quadros", "vg", 1, 0.55, 54000000, { code: "04.01", order: 8 }),
    task(TALATONA, "Instalações técnicas", "Águas e esgotos", "vg", 1, 0.4, 38000000, { code: "04.02", order: 9 }),
  ],
  [CAZENGA]: [
    task(CAZENGA, "Demolições e estaleiro", "Demolições interiores", "m2", 2400, 2400, 12500, { code: "01.01", order: 1 }),
    task(CAZENGA, "Demolições e estaleiro", "Estaleiro e vedações", "vg", 1, 0.85, 18600000, { code: "01.02", order: 2 }),
    task(CAZENGA, "Estrutura e cobertura", "Reforço estrutural", "vg", 1, 0.32, 420000000, { code: "02.01", order: 3 }),
    task(CAZENGA, "Estrutura e cobertura", "Cobertura metálica", "m2", 3600, 900, 78000, { code: "02.02", order: 4 }),
    task(CAZENGA, "Acabamentos e equipamento", "Redes de gases medicinais", "vg", 1, 0.1, 265000000, { code: "03.01", order: 5 }),
  ],
  [VIANA]: [
    task(VIANA, "Estrutura", "Fundações e pavimento industrial", "m2", 5200, 5200, 32000, { code: "01.01", order: 1 }),
    task(VIANA, "Envolvente", "Cobertura e fechos metálicos", "m2", 6100, 6100, 26000, { code: "02.01", order: 2 }),
    task(VIANA, "Acabamentos", "Arruamentos e pátio exterior", "m2", 3800, 3800, 15500, { code: "03.01", order: 3 }),
  ],
};

const HISTORY = {
  [TALATONA]: [
    { date: "2026-11-04", task: { description: "Lajes dos pisos 1 a 5", unit: "m2" }, executedQty: 240, accumulatedQty: 1720, technicianName: "Ana Kiala" },
    { date: "2026-11-05", task: { description: "Lajes dos pisos 1 a 5", unit: "m2" }, executedQty: 264, accumulatedQty: 1984, technicianName: "Ana Kiala" },
    { date: "2026-11-06", task: { description: "Alvenaria de blocos", unit: "m2" }, executedQty: 320, accumulatedQty: 2404, technicianName: "Rui Domingos" },
    { date: "2026-11-07", task: { description: "Alvenaria de blocos", unit: "m2" }, executedQty: 200, accumulatedQty: 2604, technicianName: "Rui Domingos" },
    { date: "2026-11-10", task: { description: "Reboco interior e exterior", unit: "m2" }, executedQty: 428, accumulatedQty: 3128, technicianName: "Rui Domingos" },
    { date: "2026-11-12", task: { description: "Rede eléctrica e quadros", unit: "vg" }, executedQty: 0.15, accumulatedQty: 0.55, technicianName: "João Cabral" },
  ],
  [CAZENGA]: [
    { date: "2026-11-06", task: { description: "Demolições interiores", unit: "m2" }, executedQty: 380, accumulatedQty: 2140, technicianName: "João Cabral" },
    { date: "2026-11-09", task: { description: "Demolições interiores", unit: "m2" }, executedQty: 260, accumulatedQty: 2400, technicianName: "João Cabral" },
    { date: "2026-11-11", task: { description: "Cobertura metálica", unit: "m2" }, executedQty: 180, accumulatedQty: 900, technicianName: "Teresa Nzinga" },
  ],
  [VIANA]: [],
};

const FILES = {
  root: {
    folders: [
      { id: "demo-f-contratos", name: "Contratos e garantias", createdAt: "2026-02-14T10:00:00.000Z" },
      { id: "demo-f-plantas", name: "Plantas e projectos", createdAt: "2026-02-18T10:00:00.000Z" },
      { id: "demo-f-relatorios", name: "Relatórios e autos", createdAt: "2026-08-02T10:00:00.000Z" },
    ],
    files: [
      {
        id: "demo-file-1",
        originalName: "Contrato principal — Talatona.pdf",
        category: "CONTRATO",
        size: 1876352,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-02-14T11:20:00.000Z",
      },
      {
        id: "demo-file-2",
        originalName: "Planta geral de implantação.dwg",
        category: "PLANTA",
        size: 4300800,
        mimeType: "application/acad",
        path: null,
        createdAt: "2026-02-18T09:05:00.000Z",
      },
      {
        id: "demo-file-3",
        originalName: "Auto de medição nº 4.xlsx",
        category: "RELATORIO",
        size: 284672,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        path: null,
        createdAt: "2026-11-08T16:40:00.000Z",
      },
      {
        id: "demo-file-4",
        originalName: "Registo fotográfico — fachada.jpg",
        category: "FOTO",
        size: 2148352,
        mimeType: "image/jpeg",
        path: DEMO_IMAGE,
        createdAt: "2026-11-10T08:15:00.000Z",
      },
    ],
  },
  "demo-f-contratos": {
    folders: [],
    files: [
      {
        id: "demo-file-5",
        originalName: "Contrato assinado.pdf",
        category: "CONTRATO",
        size: 2417664,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-02-14T11:20:00.000Z",
      },
      {
        id: "demo-file-6",
        originalName: "Garantia bancária.pdf",
        category: "CONTRATO",
        size: 512000,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-02-20T14:30:00.000Z",
      },
    ],
  },
  "demo-f-plantas": {
    folders: [],
    files: [
      {
        id: "demo-file-7",
        originalName: "Planta piso 0.pdf",
        category: "PLANTA",
        size: 3145728,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-03-02T10:00:00.000Z",
      },
      {
        id: "demo-file-8",
        originalName: "Planta piso 1.pdf",
        category: "PLANTA",
        size: 2992128,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-03-02T10:05:00.000Z",
      },
      {
        id: "demo-file-9",
        originalName: "Corte transversal.dwg",
        category: "PLANTA",
        size: 1843200,
        mimeType: "application/acad",
        path: null,
        createdAt: "2026-03-05T09:40:00.000Z",
      },
    ],
  },
  "demo-f-relatorios": {
    folders: [],
    files: [
      {
        id: "demo-file-10",
        originalName: "Relatório mensal — setembro.pdf",
        category: "RELATORIO",
        size: 1048576,
        mimeType: "application/pdf",
        path: DEMO_PDF,
        createdAt: "2026-10-03T17:00:00.000Z",
      },
      {
        id: "demo-file-11",
        originalName: "Auto de medição nº 4.xlsx",
        category: "RELATORIO",
        size: 284672,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        path: null,
        createdAt: "2026-11-08T16:40:00.000Z",
      },
      {
        id: "demo-file-12",
        originalName: "Mapa de avanço físico.xlsx",
        category: "RELATORIO",
        size: 198656,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        path: null,
        createdAt: "2026-11-09T09:20:00.000Z",
      },
    ],
  },
};

function demoSummary() {
  const totalContract = PROJECTS.reduce((acc, p) => acc + p.budget, 0);
  const totalPaid = PROJECTS.reduce((acc, p) => acc + p.paid, 0);
  const overallProgress = Math.round(
    PROJECTS.reduce((acc, p) => acc + p.progress, 0) / PROJECTS.length
  );

  return {
    clientId: "demo-client",
    financials: { totalContract, totalPaid, totalDebt: totalContract - totalPaid },
    overallProgress,
    projects: PROJECTS,
    stock: [],
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Atraso artificial (apenas em testes de UI) para observar os skeletons. */
function demoSpeedDelay() {
  try {
    return new URLSearchParams(window.location.search).get("slow") === "1" ? 2200 : 0;
  } catch {
    return 0;
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isPortalDemoEnabled() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") return true;
    if (params.get("demo") === "0") {
      localStorage.removeItem(DEMO_STORAGE_KEY);
      return false;
    }
    return false;
  } catch {
    return false;
  }
}

export function disablePortalDemo() {
  try {
    localStorage.removeItem(DEMO_STORAGE_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete("demo");
    window.location.href = url.toString();
  } catch {
    window.location.reload();
  }
}

function matchFileSet(search) {
  const params = new URLSearchParams(search);
  const key = params.get("folderId") || params.get("parentId") || "root";
  return FILES[key] || { folders: [], files: [] };
}

/** Substitui as respostas das APIs do portal por dados de exemplo. */
export function installPortalDemo() {
  if (typeof window === "undefined" || window.__portalDemoInstalled) return false;
  if (!isPortalDemoEnabled()) return false;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    let url;
    try {
      url = new URL(typeof input === "string" ? input : input.url, window.location.href);
    } catch {
      return originalFetch(input, init);
    }

    const path = url.pathname;
    const method = String(init?.method || "GET").toUpperCase();

    if (method === "GET" && path.endsWith("/dashboard/client-summary")) {
      if (demoSpeedDelay()) await wait(demoSpeedDelay());
      return jsonResponse(demoSummary());
    }

    // Evita chamadas reais com identificadores fictícios.
    if (method === "GET" && path.endsWith("/daily-plans")) {
      const projectId = url.searchParams.get("projectId") || "";
      if (projectId.startsWith("demo-")) return jsonResponse({ items: [] });
    }

    const projectMatch = path.match(/\/projects\/([^/]+)\/(progress-tasks|progress-history|folders|files)$/);
    if (method === "GET" && projectMatch) {
      const [, projectId, resource] = projectMatch;
      if (demoSpeedDelay()) await wait(demoSpeedDelay());
      if (resource === "progress-tasks") {
        return jsonResponse({ tasks: TASKS[projectId] || TASKS[TALATONA] });
      }
      if (resource === "progress-history") {
        return jsonResponse({ items: HISTORY[projectId] || [] });
      }
      if (resource === "folders") {
        return jsonResponse({ items: matchFileSet(url.search).folders });
      }
      if (resource === "files") {
        return jsonResponse({ items: matchFileSet(url.search).files });
      }
    }

    return originalFetch(input, init);
  };

  window.__portalDemoInstalled = true;
  return true;
}

export function mountPortalDemoBanner() {
  if (!isPortalDemoEnabled()) return;
  const banner = document.getElementById("portalDemoBanner");
  if (!banner) return;

  banner.classList.remove("hidden");
  banner.querySelector("[data-demo-exit]")?.addEventListener("click", disablePortalDemo);
}
