/**
 * Base de teste para os fluxos do Financeiro: cópia da base atual.
 *
 *   node scratch/baseTeste.js criar   → cria inforcliente_teste_fin e copia a base atual para lá
 *   node scratch/baseTeste.js apagar  → apaga inforcliente_teste_fin
 *
 * A base atual só é lida (pg_dump). A ligação vem do .env e não é mostrada.
 */
require("dotenv").config({ quiet: true });
const { spawnSync } = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");

const BIN = "C:/Program Files/PostgreSQL/18/bin";
const TESTE = "inforcliente_teste_fin";
const u = new URL(process.env.DATABASE_URL);
const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password) };
const base = ["-h", u.hostname, "-p", u.port || "5432", "-U", decodeURIComponent(u.username)];
const origem = u.pathname.slice(1);
if (origem === TESTE) throw new Error("A base de origem já é a de teste.");

function correr(bin, args) {
  const r = spawnSync(path.join(BIN, bin), args, { env, encoding: "utf8", maxBuffer: 1024 * 1024 * 64 });
  if (r.status !== 0) throw new Error(`${bin}: ${(r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" | ")}`);
  return r.stdout;
}

const acao = process.argv[2];
if (acao === "criar") {
  const dump = path.join(os.tmpdir(), `inforcliente-teste-${Date.now()}.dump`);
  correr("psql", [...base, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${TESTE}`]);
  correr("psql", [...base, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${TESTE}`]);
  correr("pg_dump", [...base, "-d", origem, "-Fc", "-f", dump]);
  correr("pg_restore", [...base, "-d", TESTE, "--no-owner", dump]);
  fs.unlinkSync(dump);
  const t = new URL(process.env.DATABASE_URL);
  t.pathname = `/${TESTE}`;
  fs.writeFileSync(path.join(__dirname, ".teste-db-url"), t.toString());
  console.log(`Base ${TESTE} criada a partir de ${origem}.`);
} else if (acao === "apagar") {
  correr("psql", [...base, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${TESTE} WITH (FORCE)`]);
  const f = path.join(__dirname, ".teste-db-url");
  if (fs.existsSync(f)) fs.unlinkSync(f);
  console.log(`Base ${TESTE} apagada.`);
} else {
  console.log("Use: criar | apagar");
}
