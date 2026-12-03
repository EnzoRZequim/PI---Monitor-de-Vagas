import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { badRequest, conflict, createError, created, internalError, ok, sendResponse } from "../common/ResponseHelper";
import { cnpjValido } from "../common/cnpj";
import { gerarHashSenha } from "../services/Administradores";
import { abrirBanco } from "../services/BancoDados";
import {
  aprovarSolicitacao,
  listarSolicitacoes,
  recusarSolicitacao,
  type FalhaAnalise
} from "../services/SolicitacoesParceria";
import { exigirAdmin, origemPermitida } from "./auth";

const router = Router();
const formulario = z.object({
  nome: z.string().trim().min(1).max(200),
  cnpj: z.string().trim().max(18)
    .transform(valor => valor.replace(/[.\/-]/g, "").toUpperCase())
    .refine(cnpjValido, "CNPJ inválido."),
  email: z.string().trim().max(254).email(),
  // Login de acesso escolhido pelo parceiro; guardado em minúsculas para "Maria" e "maria" não coexistirem
  login: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/),
  senha: z.string().min(8).max(256),
  nomeContato: z.string().trim().min(1).max(200),
  telefone: z.string().trim().max(20).regex(/^[0-9() -]+$/)
    .transform(valor => valor.replace(/\D/g, "")).pipe(z.string().regex(/^\d{10,11}$/)),
  endereco: z.string().trim().min(1).max(500),
  possuiCameras: z.boolean()
});

let enviosEmAndamento = 0;

router.post("/", async (req, res) => {
  if (!origemPermitida(req)) return sendResponse(res, createError("Origem não autorizada.", 403));
  if (!req.is("application/json")) return sendResponse(res, createError("Envie os dados em JSON.", 415));

  const entrada = formulario.safeParse(req.body);
  if (!entrada.success) {
    return sendResponse(res, badRequest("Confira o CNPJ, o login, a senha, os dados de contato e os demais campos."));
  }

  if (enviosEmAndamento >= 4) {
    return sendResponse(res, createError("Servidor ocupado. Tente novamente em instantes.", 503));
  }

  const { nome, cnpj, email, login, senha, nomeContato, telefone, endereco, possuiCameras } = entrada.data;
  enviosEmAndamento++;
  try {
    const banco = abrirBanco();

    // Um CNPJ recusado pode enviar um novo pedido: a solicitação antiga é reaproveitada
    const anterior = banco.prepare("SELECT id, status FROM solicitacoes_parceria WHERE cnpj = ?").get(cnpj) as
      | { id: number; status: string }
      | undefined;
    if (anterior?.status === "aprovada") {
      return sendResponse(res, conflict("Este CNPJ já é parceiro da plataforma."));
    }
    if (anterior?.status === "pendente") {
      return sendResponse(res, conflict("Já existe uma solicitação em análise para este CNPJ."));
    }

    const loginEmUso =
      banco.prepare("SELECT 1 FROM solicitacoes_parceria WHERE login = ? AND status <> 'recusada'").get(login) ||
      banco.prepare("SELECT 1 FROM parceiros WHERE login = ?").get(login);
    if (loginEmUso) return sendResponse(res, conflict("Este login já está em uso. Escolha outro."));

    const senhaHash = await gerarHashSenha(senha);
    const valores = [nome, email, login, senhaHash, nomeContato, telefone, endereco, Number(possuiCameras)] as const;

    let id: number;
    if (anterior) {
      const reenvio = banco.prepare(`
        UPDATE solicitacoes_parceria
        SET nome = ?, email = ?, login = ?, senha_hash = ?, nome_contato = ?, telefone = ?, endereco = ?,
            possui_cameras = ?, status = 'pendente', criada_em = CURRENT_TIMESTAMP,
            analisada_em = NULL, analisada_por = NULL, motivo_recusa = NULL
        WHERE id = ? AND status = 'recusada'
      `).run(...valores, anterior.id);
      if (!reenvio.changes) {
        return sendResponse(res, conflict("Já existe uma solicitação em análise para este CNPJ."));
      }
      id = anterior.id;
    } else {
      const resultado = banco.prepare(`
        INSERT INTO solicitacoes_parceria (nome, email, login, senha_hash, nome_contato, telefone, endereco, possui_cameras, cnpj)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (cnpj) DO NOTHING
      `).run(...valores, cnpj);
      if (!resultado.changes) {
        return sendResponse(res, conflict("Já existe uma solicitação para este CNPJ."));
      }
      id = Number(resultado.lastInsertRowid);
    }

    return sendResponse(res, created("Solicitação recebida.", { id, status: "pendente" }));
  } catch (erro) {
    // Duas solicitações com o mesmo login ao mesmo tempo: o índice único barra a segunda
    if (erro instanceof Error && erro.message.includes("solicitacoes_parceria.login")) {
      return sendResponse(res, conflict("Este login já está em uso. Escolha outro."));
    }
    return sendResponse(res, internalError("Não foi possível salvar a solicitação."));
  } finally {
    enviosEmAndamento--;
  }
});

// ===== Análise das solicitações (somente administradores) =====

const MENSAGENS_FALHA: Record<FalhaAnalise, [number, string]> = {
  "nao-encontrada": [404, "Solicitação não encontrada."],
  "ja-analisada": [409, "Esta solicitação já foi analisada."],
  "sem-login": [409, "Solicitação anterior ao campo de login. Recuse-a pedindo um novo envio."],
  "login-em-uso": [409, "O login desta solicitação já pertence a outro usuário."],
  "cnpj-em-uso": [409, "Já existe um parceiro com este CNPJ."],
  "email-em-uso": [409, "Já existe um parceiro com este e-mail."]
};

const filtroStatus = z.enum(["pendente", "aprovada", "recusada", "todas"]).catch("pendente");
const idSolicitacao = z.coerce.number().int().positive();
const corpoRecusa = z.object({ motivo: z.string().trim().max(500).optional() }).catch({});

function responderFalha(res: Response, motivo: FalhaAnalise) {
  const [codigo, mensagem] = MENSAGENS_FALHA[motivo];
  return sendResponse(res, createError(mensagem, codigo));
}

router.get("/solicitacoes", exigirAdmin, (req, res) => {
  const status = filtroStatus.parse(req.query.status);
  try {
    const lista = listarSolicitacoes(status === "todas" ? undefined : status);
    return sendResponse(res, ok("Solicitações encontradas.", lista));
  } catch {
    return sendResponse(res, internalError("Não foi possível listar as solicitações."));
  }
});

router.post("/solicitacoes/:id/aprovar", exigirAdmin, (req, res) => {
  const id = idSolicitacao.safeParse(req.params.id);
  if (!id.success) return sendResponse(res, badRequest("Solicitação inválida."));
  try {
    const resultado = aprovarSolicitacao(id.data, res.locals.sessao.usuario);
    if (!resultado.ok) return responderFalha(res, resultado.falha);
    return sendResponse(res, ok("Solicitação aprovada.", { id: id.data, status: "aprovada" }));
  } catch {
    return sendResponse(res, internalError("Não foi possível aprovar a solicitação."));
  }
});

router.post("/solicitacoes/:id/recusar", exigirAdmin, (req, res) => {
  const id = idSolicitacao.safeParse(req.params.id);
  if (!id.success) return sendResponse(res, badRequest("Solicitação inválida."));
  const motivo = corpoRecusa.parse(req.body ?? {}).motivo || null;
  try {
    const resultado = recusarSolicitacao(id.data, res.locals.sessao.usuario, motivo);
    if (!resultado.ok) return responderFalha(res, resultado.falha);
    return sendResponse(res, ok("Solicitação recusada.", { id: id.data, status: "recusada" }));
  } catch {
    return sendResponse(res, internalError("Não foi possível recusar a solicitação."));
  }
});

export default router;
