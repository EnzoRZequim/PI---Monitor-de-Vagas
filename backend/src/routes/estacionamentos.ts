
import { Router } from "express";
import { z } from "zod";

import {
  ok,
  created,
  updated,
  deleted,
  badRequest,
  notFound,
  conflict,
  internalError,
  createError,
  sendResponse
} from "../common/ResponseHelper";

import { exigirAdmin } from "./auth";

import {
  buscarParceiroPorId
} from "../services/Parceiros";

import {
  buscarEstacionamentoPorId,
  listarEstacionamentosDoParceiro,
  cadastrarEstacionamento,
  atualizarEstacionamento,
  removerEstacionamento
} from "../services/Estacionamentos";

const router = Router();

// ==========================================
// VALIDACOES
// ==========================================

const schemaParceiroId = z.string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .refine(Number.isSafeInteger);

const schemaEstacionamentoId = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9-]+$/);

const schemaCadastro = z.object({
  nome: z.string().trim().min(1).max(200),
  endereco: z.string().trim().min(1).max(500)
}).strict();

const schemaAtualizacao = z.object({
  nome: z.string().trim().min(1).max(200).optional(),
  endereco: z.string().trim().min(1).max(500).optional()
}).strict().refine(
  (dados) =>
    dados.nome !== undefined ||
    dados.endereco !== undefined,
  {
    message: "Informe pelo menos um campo para atualizar."
  }
);

// ==========================================
// LISTAR ESTACIONAMENTOS DO PARCEIRO
// ==========================================

router.get(
  "/:parceiroId/estacionamentos",
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parceiroId = schemaParceiroId.safeParse(
      req.params.parceiroId
    );

    if (!parceiroId.success) {
      return sendResponse(
        res,
        badRequest("ID do parceiro inválido.")
      );
    }

    try {
      const parceiro = buscarParceiroPorId(
        parceiroId.data
      );

      if (!parceiro) {
        return sendResponse(
          res,
          notFound("Parceiro não encontrado.")
        );
      }

      const estacionamentos =
        listarEstacionamentosDoParceiro(
          parceiroId.data
        );

      return sendResponse(
        res,
        ok(
          "Estacionamentos encontrados.",
          estacionamentos
        )
      );
    } catch (erro) {
      console.error(
        "[ESTACIONAMENTOS] Erro ao listar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// CADASTRAR ESTACIONAMENTO
// ==========================================

router.post(
  "/:parceiroId/estacionamentos",
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    if (!req.is("application/json")) {
      return sendResponse(
        res,
        createError(
          "Use Content-Type application/json.",
          415
        )
      );
    }

    const parceiroId = schemaParceiroId.safeParse(
      req.params.parceiroId
    );

    const entrada = schemaCadastro.safeParse(
      req.body
    );

    if (!parceiroId.success) {
      return sendResponse(
        res,
        badRequest("ID do parceiro inválido.")
      );
    }

    if (!entrada.success) {
      return sendResponse(
        res,
        badRequest("Informe nome e endereço válidos.")
      );
    }

    try {
      const parceiro = buscarParceiroPorId(
        parceiroId.data
      );

      if (!parceiro) {
        return sendResponse(
          res,
          notFound("Parceiro não encontrado.")
        );
      }

      if (!parceiro.ativo) {
        return sendResponse(
          res,
          conflict("O parceiro está inativo.")
        );
      }

      const estacionamento =
        cadastrarEstacionamento({
          parceiroId: parceiroId.data,
          nome: entrada.data.nome,
          endereco: entrada.data.endereco
        });

      if (!estacionamento) {
        return sendResponse(
          res,
          conflict(
            "Não foi possível cadastrar o estacionamento."
          )
        );
      }

      return sendResponse(
        res,
        created(
          "Estacionamento cadastrado com sucesso.",
          estacionamento
        )
      );
    } catch (erro) {
      console.error(
        "[ESTACIONAMENTOS] Erro ao cadastrar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// CONSULTAR ESTACIONAMENTO
// ==========================================

router.get(
  "/:parceiroId/estacionamentos/:id",
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parceiroId = schemaParceiroId.safeParse(
      req.params.parceiroId
    );

    const id = schemaEstacionamentoId.safeParse(
      req.params.id
    );

    if (!parceiroId.success || !id.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    try {
      const estacionamento =
        buscarEstacionamentoPorId(
          id.data,
          parceiroId.data
        );

      if (!estacionamento) {
        return sendResponse(
          res,
          notFound("Estacionamento não encontrado.")
        );
      }

      return sendResponse(
        res,
        ok(
          "Estacionamento encontrado.",
          estacionamento
        )
      );
    } catch (erro) {
      console.error(
        "[ESTACIONAMENTOS] Erro ao consultar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// ATUALIZAR ESTACIONAMENTO
// ==========================================

router.put(
  "/:parceiroId/estacionamentos/:id",
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    if (!req.is("application/json")) {
      return sendResponse(
        res,
        createError(
          "Use Content-Type application/json.",
          415
        )
      );
    }

    const parceiroId = schemaParceiroId.safeParse(
      req.params.parceiroId
    );

    const id = schemaEstacionamentoId.safeParse(
      req.params.id
    );

    const entrada = schemaAtualizacao.safeParse(
      req.body
    );

    if (!parceiroId.success || !id.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    if (!entrada.success) {
      return sendResponse(
        res,
        badRequest("Dados de atualização inválidos.")
      );
    }

    try {
      const existente = buscarEstacionamentoPorId(
        id.data,
        parceiroId.data
      );

      if (!existente) {
        return sendResponse(
          res,
          notFound("Estacionamento não encontrado.")
        );
      }

      const parceiro = buscarParceiroPorId(
        parceiroId.data
      );

      if (!parceiro || !parceiro.ativo) {
        return sendResponse(
          res,
          conflict("O parceiro está inativo.")
        );
      }

      const dados: {
        nome?: string;
        endereco?: string;
      } = {};

      if (entrada.data.nome !== undefined) {
        dados.nome = entrada.data.nome;
      }

      if (entrada.data.endereco !== undefined) {
        dados.endereco = entrada.data.endereco;
      }

      const estacionamento =
        atualizarEstacionamento(
          id.data,
          parceiroId.data,
          dados
        );

      if (!estacionamento) {
        return sendResponse(
          res,
          conflict(
            "Não foi possível atualizar o estacionamento."
          )
        );
      }

      return sendResponse(
        res,
        updated(
          "Estacionamento atualizado com sucesso.",
          estacionamento
        )
      );
    } catch (erro) {
      console.error(
        "[ESTACIONAMENTOS] Erro ao atualizar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// REMOVER ESTACIONAMENTO
// ==========================================

router.delete(
  "/:parceiroId/estacionamentos/:id",
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parceiroId = schemaParceiroId.safeParse(
      req.params.parceiroId
    );

    const id = schemaEstacionamentoId.safeParse(
      req.params.id
    );

    if (!parceiroId.success || !id.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    try {
      const resultado = removerEstacionamento(
        id.data,
        parceiroId.data
      );

      if (resultado === "nao_encontrado") {
        return sendResponse(
          res,
          notFound("Estacionamento não encontrado.")
        );
      }

      if (resultado === "possui_blocos") {
        return sendResponse(
          res,
          conflict(
            "O estacionamento possui blocos associados. " +
            "Remova os blocos antes de excluir o estacionamento."
          )
        );
      }

      return sendResponse(
        res,
        deleted(
          "Estacionamento removido com sucesso.",
          { id: id.data }
        )
      );
    } catch (erro) {
      console.error(
        "[ESTACIONAMENTOS] Erro ao remover:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

export default router;
