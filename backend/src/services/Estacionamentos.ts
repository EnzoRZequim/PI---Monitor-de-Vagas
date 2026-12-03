
import { randomUUID } from "node:crypto";
import { abrirBanco } from "./BancoDados";

export interface DadosCadastroEstacionamento {
  parceiroId: number;
  nome: string;
  endereco: string;
}

export interface DadosAtualizacaoEstacionamento {
  nome?: string;
  endereco?: string;
}

export interface Estacionamento {
  id: string;
  parceiroId: number;
  nome: string;
  endereco: string;
  criadoEm: string;
}

type RegistroEstacionamento = {
  id: string;
  parceiro_id: number;
  nome: string;
  endereco: string;
  criado_em: string;
};

export type ResultadoRemocaoEstacionamento =
  | "removido"
  | "nao_encontrado"
  | "possui_blocos";

const campos = `
  id,
  parceiro_id,
  nome,
  endereco,
  criado_em
`;

function converterEstacionamento(
  registro: RegistroEstacionamento
): Estacionamento {
  return {
    id: registro.id,
    parceiroId: registro.parceiro_id,
    nome: registro.nome,
    endereco: registro.endereco,
    criadoEm: registro.criado_em
  };
}

export function buscarEstacionamentoPorId(
  id: string,
  parceiroId: number
): Estacionamento | null {
  const registro = abrirBanco().prepare(`
    SELECT ${campos}
    FROM estacionamentos
    WHERE id = ? AND parceiro_id = ?
  `).get(id, parceiroId) as
    | RegistroEstacionamento
    | undefined;

  return registro
    ? converterEstacionamento(registro)
    : null;
}

export function listarEstacionamentosDoParceiro(
  parceiroId: number
): Estacionamento[] {
  const registros = abrirBanco().prepare(`
    SELECT ${campos}
    FROM estacionamentos
    WHERE parceiro_id = ?
    ORDER BY nome, id
  `).all(parceiroId) as RegistroEstacionamento[];

  return registros.map(converterEstacionamento);
}

export function listarTodosEstacionamentos(): Estacionamento[] {
  const registros = abrirBanco().prepare(`
    SELECT ${campos}
    FROM estacionamentos
    ORDER BY nome, id
  `).all() as RegistroEstacionamento[];

  return registros.map(converterEstacionamento);
}

export function cadastrarEstacionamento(
  dados: DadosCadastroEstacionamento
): Estacionamento | null {
  const banco = abrirBanco();

  const nome = dados.nome.trim();
  const endereco = dados.endereco.trim();

  if (!nome || !endereco) {
    return null;
  }

  const id = randomUUID();

  const resultado = banco.prepare(`
    INSERT INTO estacionamentos (
      id,
      parceiro_id,
      nome,
      endereco
    )
    SELECT ?, id, ?, ?
    FROM parceiros
    WHERE id = ? AND ativo = 1
  `).run(
    id,
    nome,
    endereco,
    dados.parceiroId
  );

  if (resultado.changes === 0) {
    return null;
  }

  return buscarEstacionamentoPorId(
    id,
    dados.parceiroId
  );
}

export function atualizarEstacionamento(
  id: string,
  parceiroId: number,
  dados: DadosAtualizacaoEstacionamento
): Estacionamento | null {
  const existente = buscarEstacionamentoPorId(
    id,
    parceiroId
  );

  if (!existente) {
    return null;
  }

  const nome = dados.nome !== undefined
    ? dados.nome.trim()
    : existente.nome;

  const endereco = dados.endereco !== undefined
    ? dados.endereco.trim()
    : existente.endereco;

  if (!nome || !endereco) {
    return null;
  }

  const resultado = abrirBanco().prepare(`
    UPDATE estacionamentos
    SET nome = ?, endereco = ?
    WHERE id = ? AND parceiro_id = ?
  `).run(
    nome,
    endereco,
    id,
    parceiroId
  );

  if (resultado.changes === 0) {
    return null;
  }

  return buscarEstacionamentoPorId(
    id,
    parceiroId
  );
}

export function removerEstacionamento(
  id: string,
  parceiroId: number
): ResultadoRemocaoEstacionamento {
  const banco = abrirBanco();

  const resultado = banco.prepare(`
    DELETE FROM estacionamentos
    WHERE id = ?
      AND parceiro_id = ?
      AND NOT EXISTS (
        SELECT 1
        FROM blocos
        WHERE estacionamento_id = estacionamentos.id
      )
  `).run(id, parceiroId);

  if (resultado.changes === 1) {
    return "removido";
  }

  const existente = buscarEstacionamentoPorId(
    id,
    parceiroId
  );

  if (!existente) {
    return "nao_encontrado";
  }

  return "possui_blocos";
}
