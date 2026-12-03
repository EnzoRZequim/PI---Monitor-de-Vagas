
import { Router } from "express";
import type { Request, Response } from "express";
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
  buscarEstacionamentoPorId
} from "../services/Estacionamentos";

import {
  buscarBlocoPorId,
  listarBlocosDoEstacionamento,
  cadastrarBloco,
  atualizarBloco,
  removerBloco
} from "../services/Blocos";

import type {
  DadosCadastroBloco,
  DadosAtualizacaoBloco
} from "../services/Blocos";

import { buscarMapa } from "../services/MapaStorage";

const router = Router();

const rotaBase =
  "/:parceiroId/estacionamentos/:estacionamentoId/blocos";

// ==========================================
// VALIDACOES
// ==========================================

const schemaParceiroId = z.string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .refine(Number.isSafeInteger);

const schemaId = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9-]+$/);

const schemaMapaId = z.string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9-]+$/)
  .nullable();

const schemaParametros = z.object({
  parceiroId: schemaParceiroId,
  estacionamentoId: schemaId
});

const schemaParametrosBloco = schemaParametros.extend({
  blocoId: schemaId
});

const schemaCadastro = z.object({
  nome: z.string().trim().min(1).max(200),
  mapaId: schemaMapaId.optional(),
  ativo: z.boolean().optional()
}).strict();

const schemaAtualizacao = z.object({
  nome: z.string().trim().min(1).max(200).optional(),
  mapaId: schemaMapaId.optional(),
  ativo: z.boolean().optional()
}).strict().refine(
  (dados) =>
    dados.nome !== undefined ||
    dados.mapaId !== undefined ||
    dados.ativo !== undefined,
  {
    message: "Informe pelo menos um campo para atualizar."
  }
);

// ==========================================
// FUNCOES AUXILIARES
// ==========================================

function exigirJSON(req: Request, res: Response): boolean {
  if (!req.is("application/json")) {
    sendResponse(
      res,
      createError(
        "Use Content-Type application/json.",
        415
      )
    );

    return false;
  }

  return true;
}

function buscarBlocoDoEstacionamento(
  blocoId: string,
  estacionamentoId: string,
  parceiroId: number
) {
  const bloco = buscarBlocoPorId(
    blocoId,
    parceiroId
  );

  if (
    !bloco ||
    bloco.estacionamentoId !== estacionamentoId
  ) {
    return null;
  }

  return bloco;
}

// ==========================================
// LISTAR BLOCOS
// ==========================================

router.get(
  rotaBase,
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parametros = schemaParametros.safeParse(
      req.params
    );

    if (!parametros.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    const { parceiroId, estacionamentoId } =
      parametros.data;

    try {
      const estacionamento =
        buscarEstacionamentoPorId(
          estacionamentoId,
          parceiroId
        );

      if (!estacionamento) {
        return sendResponse(
          res,
          notFound("Estacionamento não encontrado.")
        );
      }

      const blocos = listarBlocosDoEstacionamento(
        estacionamentoId,
        parceiroId
      );

      return sendResponse(
        res,
        ok("Blocos encontrados.", blocos)
      );

    } catch (erro) {
      console.error(
        "[BLOCOS] Erro ao listar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// CADASTRAR BLOCO
// ==========================================

router.post(
  rotaBase,
  exigirAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    if (!exigirJSON(req, res)) return;

    const parametros = schemaParametros.safeParse(
      req.params
    );

    const entrada = schemaCadastro.safeParse(
      req.body
    );

    if (!parametros.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    if (!entrada.success) {
      return sendResponse(
        res,
        badRequest("Dados de cadastro inválidos.")
      );
    }

    const { parceiroId, estacionamentoId } =
      parametros.data;

    try {
      const estacionamento =
        buscarEstacionamentoPorId(
          estacionamentoId,
          parceiroId
        );

      if (!estacionamento) {
        return sendResponse(
          res,
          notFound("Estacionamento não encontrado.")
        );
      }

      const parceiro = buscarParceiroPorId(
        parceiroId
      );

      if (!parceiro || !parceiro.ativo) {
        return sendResponse(
          res,
          conflict("O parceiro está inativo.")
        );
      }

      if (
        entrada.data.mapaId !== undefined &&
        entrada.data.mapaId !== null
      ) {
        const mapa = await buscarMapa(
          entrada.data.mapaId
        );

        if (!mapa) {
          return sendResponse(
            res,
            notFound("Mapa não encontrado.")
          );
        }
      }

      const dados: DadosCadastroBloco = {
        parceiroId,
        estacionamentoId,
        nome: entrada.data.nome
      };

      if (entrada.data.mapaId !== undefined) {
        dados.mapaId = entrada.data.mapaId;
      }

      if (entrada.data.ativo !== undefined) {
        dados.ativo = entrada.data.ativo;
      }

      const bloco = cadastrarBloco(dados);

      if (!bloco) {
        return sendResponse(
          res,
          conflict(
            "Não foi possível cadastrar o bloco. " +
            "Verifique o parceiro, o estacionamento " +
            "e se o mapa já está associado a outro bloco."
          )
        );
      }

      return sendResponse(
        res,
        created(
          "Bloco cadastrado com sucesso.",
          bloco
        )
      );

    } catch (erro) {
      console.error(
        "[BLOCOS] Erro ao cadastrar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// CONSULTAR BLOCO
// ==========================================

router.get(
  `${rotaBase}/:blocoId`,
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parametros =
      schemaParametrosBloco.safeParse(req.params);

    if (!parametros.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    const {
      parceiroId,
      estacionamentoId,
      blocoId
    } = parametros.data;

    try {
      const bloco = buscarBlocoDoEstacionamento(
        blocoId,
        estacionamentoId,
        parceiroId
      );

      if (!bloco) {
        return sendResponse(
          res,
          notFound("Bloco não encontrado.")
        );
      }

      return sendResponse(
        res,
        ok("Bloco encontrado.", bloco)
      );

    } catch (erro) {
      console.error(
        "[BLOCOS] Erro ao consultar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// ATUALIZAR BLOCO
// ==========================================

router.put(
  `${rotaBase}/:blocoId`,
  exigirAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    if (!exigirJSON(req, res)) return;

    const parametros =
      schemaParametrosBloco.safeParse(req.params);

    const entrada = schemaAtualizacao.safeParse(
      req.body
    );

    if (!parametros.success) {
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

    const {
      parceiroId,
      estacionamentoId,
      blocoId
    } = parametros.data;

    try {
      const existente =
        buscarBlocoDoEstacionamento(
          blocoId,
          estacionamentoId,
          parceiroId
        );

      if (!existente) {
        return sendResponse(
          res,
          notFound("Bloco não encontrado.")
        );
      }

      const parceiro = buscarParceiroPorId(
        parceiroId
      );

      if (!parceiro || !parceiro.ativo) {
        return sendResponse(
          res,
          conflict("O parceiro está inativo.")
        );
      }

      if (
        entrada.data.mapaId !== undefined &&
        entrada.data.mapaId !== null
      ) {
        const mapa = await buscarMapa(
          entrada.data.mapaId
        );

        if (!mapa) {
          return sendResponse(
            res,
            notFound("Mapa não encontrado.")
          );
        }
      }

      const dados: DadosAtualizacaoBloco = {};

      if (entrada.data.nome !== undefined) {
        dados.nome = entrada.data.nome;
      }

      if (entrada.data.mapaId !== undefined) {
        dados.mapaId = entrada.data.mapaId;
      }

      if (entrada.data.ativo !== undefined) {
        dados.ativo = entrada.data.ativo;
      }

      const bloco = atualizarBloco(
        blocoId,
        parceiroId,
        dados
      );

      if (!bloco) {
        return sendResponse(
          res,
          conflict(
            "Não foi possível atualizar o bloco. " +
            "Verifique se o mapa já está associado " +
            "a outro bloco ou se existem câmeras " +
            "impedindo a alteração do mapa."
          )
        );
      }

      return sendResponse(
        res,
        updated(
          "Bloco atualizado com sucesso.",
          bloco
        )
      );

    } catch (erro) {
      console.error(
        "[BLOCOS] Erro ao atualizar:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

// ==========================================
// REMOVER BLOCO
// ==========================================

router.delete(
  `${rotaBase}/:blocoId`,
  exigirAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");

    const parametros =
      schemaParametrosBloco.safeParse(req.params);

    if (!parametros.success) {
      return sendResponse(
        res,
        badRequest("Identificadores inválidos.")
      );
    }

    const {
      parceiroId,
      estacionamentoId,
      blocoId
    } = parametros.data;

    try {
      const bloco = buscarBlocoDoEstacionamento(
        blocoId,
        estacionamentoId,
        parceiroId
      );

      if (!bloco) {
        return sendResponse(
          res,
          notFound("Bloco não encontrado.")
        );
      }

      const resultado = removerBloco(
        blocoId,
        parceiroId
      );

      if (resultado === "nao_encontrado") {
        return sendResponse(
          res,
          notFound("Bloco não encontrado.")
        );
      }

      if (resultado === "possui_cameras") {
        return sendResponse(
          res,
          conflict(
            "O bloco possui câmeras associadas. " +
            "Remova as câmeras antes de excluir o bloco."
          )
        );
      }

      return sendResponse(
        res,
        deleted(
          "Bloco removido com sucesso.",
          { id: blocoId }
        )
      );

    } catch (erro) {
      console.error(
        "[BLOCOS] Erro ao remover:",
        erro
      );

      return sendResponse(res, internalError());
    }
  }
);

export default router;
