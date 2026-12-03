import { Router } from "express";
import type { RequestHandler, Response } from "express";
import { z } from "zod";

import { badRequest, createError, ok, sendResponse } from "../common/ResponseHelper";
import { exigirSessao, type SessaoAtual } from "./auth";
import {
  listarCatalogo,
  removerLocal,
  salvarLocal,
  vincularMapaAoBloco,
  type FalhaLocal,
  type ResultadoLocal
} from "../services/LocaisParceiro";

// IDs gerados pelo app (ex.: "local-m3x9k2ab") ou pela migração (ex.: "imt-bloco-a")
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const mapaId = z.string().trim().min(1).max(100);

const corpoLocal = z.object({
  nome: z.string().trim().min(1).max(120),
  endereco: z.string().trim().min(1).max(200),
  blocos: z.array(z.object({
    id,
    nome: z.string().trim().min(1).max(60),
    vagasTotais: z.number().int().min(0).max(100_000),
    mapaId: mapaId.nullish(),
    ativo: z.boolean()
  })).min(1, "Adicione ao menos um bloco monitorado.").max(100)
})
  .refine(
    local => new Set(local.blocos.map(bloco => bloco.id)).size === local.blocos.length,
    "Há blocos repetidos no local."
  )
  .refine(local => {
    const mapas = local.blocos.flatMap(bloco => (bloco.mapaId ? [bloco.mapaId] : []));
    return new Set(mapas).size === mapas.length;
  }, "Um mapa não pode ficar em dois blocos.");

const corpoMapa = z.object({ mapaId });

const RESPOSTAS: Record<FalhaLocal, [number, (detalhe?: string) => string]> = {
  "parceiro-inexistente": [404, () => "Parceiro não encontrado ou desativado."],
  "local-nao-encontrado": [404, () => "Local não encontrado."],
  "local-de-outro-parceiro": [409, () => "Este local pertence a outro parceiro."],
  "bloco-nao-encontrado": [404, () => "Bloco não encontrado. Salve o local antes de ligar o mapa."],
  "bloco-de-outro-local": [409, () => "Um dos blocos pertence a outro local."],
  "bloco-com-cameras": [409, nome => `O ${nome} tem câmeras ligadas a ele. Remova as câmeras antes.`],
  "mapa-em-uso": [409, mapa => `O mapa "${mapa}" já está ligado a outro bloco.`]
};

function responder(res: Response, resultado: ResultadoLocal, mensagem: string, dados: object) {
  if (resultado.ok) {
    return sendResponse(res, ok(mensagem, dados));
  }
  const [status, texto] = RESPOSTAS[resultado.falha];
  return sendResponse(res, createError(texto(resultado.detalhe), status));
}

// Mensagem dos refine acima; os demais erros do zod saem em inglês, então ficam genéricos
function problemaDe(erro: z.ZodError) {
  const proprio = erro.issues.find(item => item.code === "custom" || item.path.join(".") === "blocos");
  return proprio?.message ?? "Confira os dados do local e dos blocos.";
}

// Parceiro só mexe nos próprios locais; o administrador, nos de qualquer parceiro
const acessoAoParceiro: RequestHandler = (req, res, next) => {
  const sessao = res.locals.sessao as SessaoAtual;
  const parceiroId = Number(req.params.parceiroId);

  if (!Number.isInteger(parceiroId) || parceiroId <= 0) {
    sendResponse(res, badRequest("Parceiro inválido."));
    return;
  }
  if (sessao.perfil !== "admin" && sessao.parceiroId !== parceiroId) {
    sendResponse(res, createError("Você só pode alterar os seus próprios locais.", 403));
    return;
  }

  res.locals.parceiroId = parceiroId;
  next();
};

const exigirJson: RequestHandler = (req, res, next) => {
  if (!req.is("application/json")) {
    sendResponse(res, createError("Envie os dados em JSON.", 415));
    return;
  }
  next();
};

// ===== Área do Parceiro (exige login) =====

const router = Router();

router.use(exigirSessao);
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Cria ou atualiza o local com todos os blocos
router.put("/:parceiroId/locais/:localId", acessoAoParceiro, exigirJson, (req, res) => {
  const localId = id.safeParse(req.params.localId);
  if (!localId.success) return sendResponse(res, badRequest("Local inválido."));

  const entrada = corpoLocal.safeParse(req.body);
  if (!entrada.success) return sendResponse(res, badRequest(problemaDe(entrada.error)));

  const resultado = salvarLocal(res.locals.parceiroId as number, localId.data, entrada.data);
  return responder(res, resultado, "Local salvo.", { id: localId.data });
});

router.delete("/:parceiroId/locais/:localId", acessoAoParceiro, (req, res) => {
  const localId = id.safeParse(req.params.localId);
  if (!localId.success) return sendResponse(res, badRequest("Local inválido."));

  const resultado = removerLocal(res.locals.parceiroId as number, localId.data);
  return responder(res, resultado, "Local removido.", { id: localId.data });
});

router.put("/:parceiroId/blocos/:blocoId/mapa", acessoAoParceiro, exigirJson, (req, res) => {
  const blocoId = id.safeParse(req.params.blocoId);
  const entrada = corpoMapa.safeParse(req.body);
  if (!blocoId.success || !entrada.success) {
    return sendResponse(res, badRequest("Informe o bloco e o mapa."));
  }

  const resultado = vincularMapaAoBloco(res.locals.parceiroId as number, blocoId.data, entrada.data.mapaId);
  return responder(res, resultado, "Mapa ligado ao bloco.", { blocoId: blocoId.data, mapaId: entrada.data.mapaId });
});

export default router;

// ===== Catálogo público (telas "Acessar locais", sem login) =====

export const catalogoRouter = Router();

catalogoRouter.get("/", (_req, res) => {
  sendResponse(res, ok("Catálogo de parceiros.", listarCatalogo()));
});
