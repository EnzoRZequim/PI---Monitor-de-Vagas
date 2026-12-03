import { randomBytes } from "node:crypto";
import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { badRequest, createError, internalError, ok, sendResponse } from "../common/ResponseHelper";

import { validarAdmin } from "../services/Administradores";
import { validarParceiroPorLogin } from "../services/Parceiros";

export type Perfil = "admin" | "parceiro";
type Autenticado = { perfil: Perfil; parceiroId?: number };
type Sessao = Autenticado & { usuario: string; expira: number };

const router = Router();
const cookie = "vaga_livre_admin";
const duracaoSessao = 8 * 60 * 60 * 1000;
const janelaTentativas = 60_000;
const sessoes = new Map<string, Sessao>();
const tentativas = new Map<string, { total: number; expira: number }>();

const credenciais = z.object({
  usuario: z.string().trim().min(1).max(254),
  senha: z.string().min(1).max(256),
  transporte: z.enum(["cookie", "bearer"]).default("cookie")
});

const opcoesCookie = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/"
};

function lerToken(req: Request): string | undefined {
  const autorizacao = req.get("Authorization");
  if (autorizacao) return /^Bearer ([a-f0-9]{64})$/.exec(autorizacao)?.[1];
  const valor = req.headers.cookie?.split(";").map(item => item.trim())
    .find(item => item.startsWith(cookie + "="))?.slice(cookie.length + 1);
  return valor && /^[a-f0-9]{64}$/.test(valor) ? valor : undefined;
}

function buscarSessao(req: Request) {
  const token = lerToken(req);
  const sessao = token ? sessoes.get(token) : undefined;
  return sessao && sessao.expira > Date.now() ? sessao : undefined;
}

export const origemFrontend = process.env.FRONTEND_ORIGEM?.trim() ||
  (process.env.NODE_ENV === "production" ? undefined : "http://localhost:8081");

export function origemPermitida(req: Request): boolean {
  const origem = req.get("Origin");
  return !origem || origem === origemFrontend || origem === `${req.protocol}://${req.get("Host")}`;
}

// Sessão disponível em res.locals.sessao depois de exigirSessao ou exigirAdmin
export type SessaoAtual = Autenticado & { usuario: string };

// Qualquer pessoa logada: administrador ou parceiro
export const exigirSessao: RequestHandler = (req, res, next) => {
  if (!origemPermitida(req)) {
    sendResponse(res, createError("Origem não autorizada.", 403));
    return;
  }
  const sessao = buscarSessao(req);
  if (!sessao) {
    sendResponse(res, createError("Entre na sua conta para continuar.", 401));
    return;
  }
  res.locals.sessao = sessao;
  next();
};

export const exigirAdmin: RequestHandler = (req, res, next) => {
  if (!origemPermitida(req)) {
    sendResponse(res, createError("Origem não autorizada.", 403));
    return;
  }
  const sessao = buscarSessao(req);
  if (!sessao) {
    sendResponse(res, createError("Entre como administrador para continuar.", 401));
    return;
  }
  // Parceiro logado não acessa rotas de administração
  if (sessao.perfil !== "admin") {
    sendResponse(res, createError("Acesso restrito a administradores.", 403));
    return;
  }
  res.locals.sessao = sessao;
  next();
};

// Administrador tem prioridade; depois tenta o login de um parceiro aprovado e ativo
async function autenticar(usuario: string, senha: string): Promise<Autenticado | null> {
  if (await validarAdmin(usuario, senha)) return { perfil: "admin" };
  const parceiro = await validarParceiroPorLogin(usuario, senha);
  return parceiro ? { perfil: "parceiro", parceiroId: parceiro.id } : null;
}

function limparSessao(req: Request, res: Response): void {
  const token = lerToken(req);
  if (token) sessoes.delete(token);
  res.clearCookie(cookie, opcoesCookie);
}

router.use((req, res, next) => {
  if (!origemPermitida(req)) {
    sendResponse(res, createError("Origem não autorizada.", 403));
    return;
  }
  res.set("Cache-Control", "no-store");
  next();
});

router.post("/login", async (req, res) => {
  if (!req.is("application/json")) {
    return sendResponse(res, createError("Envie as credenciais em JSON.", 415));
  }
  const entrada = credenciais.safeParse(req.body);
  if (!entrada.success) return sendResponse(res, badRequest("Informe usuário e senha."));

  const agora = Date.now();
  for (const [ip, tentativa] of tentativas) {
    if (tentativa.expira <= agora) tentativas.delete(ip);
  }
  const ip = req.ip ?? "desconhecido";
  const tentativa = tentativas.get(ip) ?? { total: 0, expira: agora + janelaTentativas };
  if (tentativa.total >= 5 || (!tentativas.has(ip) && tentativas.size >= 1_000)) {
    res.set("Retry-After", String(Math.ceil((tentativa.expira - agora) / 1000)));
    return sendResponse(res, createError("Muitas tentativas. Tente novamente em instantes.", 429));
  }

  tentativa.total++;
  tentativas.set(ip, tentativa);

  const { usuario, senha } = entrada.data;
  let autenticado: Autenticado | null;
  try {
    autenticado = await autenticar(usuario, senha);
  } catch {
    return sendResponse(res, internalError("Não foi possível verificar as credenciais."));
  }
  if (!autenticado) {
    return sendResponse(res, createError("Usuário ou senha inválidos.", 401));
  }

  for (const [token, sessao] of sessoes) {
    if (sessao.expira <= agora) sessoes.delete(token);
  }
  const anterior = lerToken(req);
  if (anterior) sessoes.delete(anterior);
  const token = randomBytes(32).toString("hex");
  sessoes.set(token, { usuario, ...autenticado, expira: Date.now() + duracaoSessao });
  if (entrada.data.transporte === "bearer") {
    return sendResponse(res, ok("Login realizado.", { usuario, ...autenticado, token }));
  }
  res.cookie(cookie, token, { ...opcoesCookie, maxAge: duracaoSessao });

  return sendResponse(res, ok("Login realizado.", { usuario, ...autenticado }));
});

router.get("/sessao", (req, res) => {
  const sessao = buscarSessao(req);
  if (!sessao) {
    limparSessao(req, res);
    return sendResponse(res, createError("Sessão inválida ou expirada.", 401));
  }

  return sendResponse(res, ok("Sessão ativa.", {
    usuario: sessao.usuario,
    perfil: sessao.perfil,
    parceiroId: sessao.parceiroId
  }));
});

router.post("/logout", (req, res) => {
  if (!req.is("application/json")) {
    return sendResponse(res, createError("Use Content-Type application/json.", 415));
  }
  limparSessao(req, res);
  return sendResponse(res, ok("Sessão encerrada.", { autenticado: false }));
});

export default router;
