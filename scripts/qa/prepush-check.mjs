#!/usr/bin/env node
// Roda no computador as mesmas etapas do job "Static release gates" do GitHub
// (.github/workflows/docker-images.yml), na mesma ordem, antes do push. As etapas são
// lidas do próprio workflow: etapa nova no GitHub passa a rodar aqui sem mexer neste arquivo.
//
//   node scripts/qa/prepush-check.mjs            roda tudo e para na primeira falha
//   node scripts/qa/prepush-check.mjs --list     só lista as etapas
//   node scripts/qa/prepush-check.mjs --only=lint  roda as etapas cujo nome ou comando contém o texto
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const yaml = createRequire(import.meta.url)("js-yaml");
const workflowPath = ".github/workflows/docker-images.yml";
const job = yaml.load(readFileSync(workflowPath, "utf8"))?.jobs?.["release-gates"];
if (!job?.steps?.length) {
  console.error(`Não achei o job "release-gates" em ${workflowPath}.`);
  process.exit(1);
}

const only = process.argv.find((argument) => argument.startsWith("--only="))?.slice(7).toLowerCase();
const listOnly = process.argv.includes("--list");
// "npm ci" reinstala tudo do zero: no computador as dependências já estão instaladas.
const skipped = new Set(["npm ci"]);
const steps = job.steps
  .filter((step) => typeof step.run === "string" && !skipped.has(step.run.trim()))
  .map((step) => ({ name: step.name ?? step.run.trim(), commands: step.run.split("\n").map((line) => line.trim()).filter(Boolean) }))
  .filter((step) => !only || `${step.name} ${step.commands.join(" ")}`.toLowerCase().includes(only));

if (listOnly) {
  steps.forEach((step, index) => console.log(`${String(index + 1).padStart(2)}. ${step.name}`));
  process.exit(0);
}

const hasGo = spawnSync("go", ["version"], { shell: true, stdio: "ignore" }).status === 0;
const goMissing = /spawnSync go ENOENT|go: (?:command )?not found|'go' (?:n[ãa]o [ée]|is not) recon?hec|executable file not found/i;
const startedAt = Date.now();
const withoutGo = [];
console.log(`Verificação antes do push: ${steps.length} etapas do GitHub (Static release gates).\n`);

for (const [index, step] of steps.entries()) {
  const label = `[${index + 1}/${steps.length}] ${step.name}`;
  const stepStartedAt = Date.now();
  process.stdout.write(`${label} ... `);
  let failure = null;
  for (const command of step.commands) {
    const result = spawnSync(command, { shell: true, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (result.status !== 0) {
      failure = { command, output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? `\n${result.error.message}` : ""}` };
      break;
    }
  }
  const seconds = Math.round((Date.now() - stepStartedAt) / 1000);
  if (!failure) {
    console.log(`ok (${seconds}s)`);
    continue;
  }
  if (!hasGo && goMissing.test(failure.output)) {
    console.log("pulada (precisa do Go, que não está instalado neste computador)");
    withoutGo.push(step.name);
    continue;
  }
  console.log(`FALHOU (${seconds}s)\n`);
  // O fim da saída é onde o teste diz o que quebrou.
  console.log(failure.output.trim().split("\n").slice(-60).join("\n"));
  console.error(`\nBarrado em: ${step.name}\nComando: ${failure.command}\nO GitHub barraria o push nesta mesma etapa. Corrija e rode de novo.`);
  process.exit(1);
}

const minutes = ((Date.now() - startedAt) / 60000).toFixed(1);
if (withoutGo.length) {
  console.log(`\nAtenção: ${withoutGo.length} etapa(s) não rodaram por falta do Go: ${withoutGo.join("; ")}.`);
}
console.log(`\nTudo certo em ${minutes} min. Pode enviar.`);
