
import { randomUUID } from "node:crypto";
import { abrirBanco } from "./BancoDados";

export interface DadosCadastroBloco {
  parceiroId: number;
  estacionamentoId: string;
  nome: string;
  mapaId?: string | null;
  ativo?: boolean;
}

export interface DadosAtualizacaoBloco {
  nome?: string;
  mapaId?: string | null;
  ativo?: boolean;
}

export interface Bloco {
  id: string;
  parceiroId: number;
  estacionamentoId: string;
  nome: string;
  mapaId: string | null;
  ativo: boolean;
  criadoEm: string;
}

type RegistroBloco = {
  id: string;
  parceiro_id: number;
  estacionamento_id: string;
  nome: string;
  mapa_id: string | null;
  ativo: number;
  criado_em: string;
};

export type ResultadoRemocaoBloco =
  | "removido"
  | "nao_encontrado"
  | "possui_cameras";

const campos = `
  b.id,
  e.parceiro_id,
  b.estacionamento_id,
  b.nome,
  b.mapa_id,
  b.ativo,
  b.criado_em
`;

function converterBloco(registro: RegistroBloco): Bloco {
  return {
    id: registro.id,
    parceiroId: registro.parceiro_id,
    estacionamentoId: registro.estacionamento_id,
    nome: registro.nome,
    mapaId: registro.mapa_id,
    ativo: registro.ativo === 1,
    criadoEm: registro.criado_em
  };
}

function normalizarMapaId(
  mapaId?: string | null
): string | null {
  return mapaId?.trim() || null;
}

export function buscarBlocoPorId(
  id: string,
  parceiroId: number
): Bloco | null {
  const registro = abrirBanco().prepare(`
    SELECT ${campos}
    FROM blocos b
    INNER JOIN estacionamentos e
      ON e.id = b.estacionamento_id
    WHERE b.id = ?
      AND e.parceiro_id = ?
  `).get(id, parceiroId) as RegistroBloco | undefined;

  return registro ? converterBloco(registro) : null;
}

export function listarBlocosDoEstacionamento(
  estacionamentoId: string,
  parceiroId: number
): Bloco[] {
  const registros = abrirBanco().prepare(`
    SELECT ${campos}
    FROM blocos b
    INNER JOIN estacionamentos e
      ON e.id = b.estacionamento_id
    WHERE b.estacionamento_id = ?
      AND e.parceiro_id = ?
    ORDER BY b.nome, b.id
  `).all(
    estacionamentoId,
    parceiroId
  ) as RegistroBloco[];

  return registros.map(converterBloco);
}

export function listarBlocosDoParceiro(
  parceiroId: number
): Bloco[] {
  const registros = abrirBanco().prepare(`
    SELECT ${campos}
    FROM blocos b
    INNER JOIN estacionamentos e
      ON e.id = b.estacionamento_id
    WHERE e.parceiro_id = ?
    ORDER BY e.nome, b.nome, b.id
  `).all(parceiroId) as RegistroBloco[];

  return registros.map(converterBloco);
}

export function listarTodosBlocos(): Bloco[] {
  const registros = abrirBanco().prepare(`
    SELECT ${campos}
    FROM blocos b
    INNER JOIN estacionamentos e
      ON e.id = b.estacionamento_id
    ORDER BY e.nome, b.nome, b.id
  `).all() as RegistroBloco[];

  return registros.map(converterBloco);
}

export function cadastrarBloco(
  dados: DadosCadastroBloco
): Bloco | null {
  const banco = abrirBanco();

  const nome = dados.nome.trim();
  const mapaId = normalizarMapaId(dados.mapaId);
  const ativo = dados.ativo ?? true;

  if (!nome) {
    return null;
  }

  const id = randomUUID();

  const resultado = banco.prepare(`
    INSERT INTO blocos (
      id,
      estacionamento_id,
      nome,
      mapa_id,
      ativo
    )
    SELECT ?, e.id, ?, ?, ?
    FROM estacionamentos e
    INNER JOIN parceiros p
      ON p.id = e.parceiro_id
    WHERE e.id = ?
      AND e.parceiro_id = ?
      AND p.ativo = 1
    ON CONFLICT(mapa_id) DO NOTHING
  `).run(
    id,
    nome,
    mapaId,
    Number(ativo),
    dados.estacionamentoId,
    dados.parceiroId
  );

  if (resultado.changes === 0) {
    return null;
  }

  return buscarBlocoPorId(id, dados.parceiroId);
}

export function atualizarBloco(
  id: string,
  parceiroId: number,
  dados: DadosAtualizacaoBloco
): Bloco | null {
  const banco = abrirBanco();

  const existente = buscarBlocoPorId(id, parceiroId);

  if (!existente) {
    return null;
  }

  const nome = dados.nome !== undefined
    ? dados.nome.trim()
    : existente.nome;

  const mapaId = dados.mapaId !== undefined
    ? normalizarMapaId(dados.mapaId)
    : existente.mapaId;

  const ativo = dados.ativo ?? existente.ativo;

  if (!nome) {
    return null;
  }

  const resultado = banco.prepare(`
    UPDATE OR IGNORE blocos
    SET nome = ?,
        mapa_id = ?,
        ativo = ?
    WHERE id = ?
      AND estacionamento_id IN (
        SELECT e.id
        FROM estacionamentos e
        INNER JOIN parceiros p
          ON p.id = e.parceiro_id
        WHERE e.parceiro_id = ?
          AND p.ativo = 1
      )
      AND (
        mapa_id IS ?
        OR NOT EXISTS (
          SELECT 1
          FROM cameras c
          WHERE c.bloco_id = blocos.id
        )
      )
  `).run(
    nome,
    mapaId,
    Number(ativo),
    id,
    parceiroId,
    mapaId
  );

  if (resultado.changes === 0) {
    return null;
  }

  return buscarBlocoPorId(id, parceiroId);
}

export function removerBloco(
  id: string,
  parceiroId: number
): ResultadoRemocaoBloco {
  const banco = abrirBanco();

  const resultado = banco.prepare(`
    DELETE FROM blocos
    WHERE id = ?
      AND estacionamento_id IN (
        SELECT id
        FROM estacionamentos
        WHERE parceiro_id = ?
      )
      AND NOT EXISTS (
        SELECT 1
        FROM cameras
        WHERE bloco_id = blocos.id
      )
  `).run(id, parceiroId);

  if (resultado.changes === 1) {
    return "removido";
  }

  const existente = buscarBlocoPorId(id, parceiroId);

  if (!existente) {
    return "nao_encontrado";
  }

  return "possui_cameras";
}
