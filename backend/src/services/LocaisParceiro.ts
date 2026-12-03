import { abrirBanco, emTransacao } from "./BancoDados";

// Catálogo de parceiros, locais (tabela estacionamentos) e blocos no formato que o app usa
// (Frontend/src/dados/parceiros.ts): IDs em texto e os locais chamados de "campi".
export type BlocoCatalogo = {
  id: string;
  nome: string;
  vagasTotais: number;
  mapaId?: string;
  ativo: boolean;
};

export type LocalCatalogo = {
  id: string;
  nome: string;
  endereco: string;
  blocos: BlocoCatalogo[];
};

export type ParceiroCatalogo = {
  id: string;
  nome: string;
  campi: LocalCatalogo[];
};

// O que a Área do Parceiro envia ao salvar um local (o formulário manda o local inteiro)
export type DadosBloco = {
  id: string;
  nome: string;
  vagasTotais: number;
  mapaId?: string | null | undefined;
  ativo: boolean;
};

export type DadosLocal = {
  nome: string;
  endereco: string;
  blocos: DadosBloco[];
};

export type FalhaLocal =
  | "parceiro-inexistente"
  | "local-nao-encontrado"
  | "local-de-outro-parceiro"
  | "bloco-nao-encontrado"
  | "bloco-de-outro-local"
  | "bloco-com-cameras"
  | "mapa-em-uso";

export type ResultadoLocal =
  | { ok: true }
  | { ok: false; falha: FalhaLocal; detalhe?: string | undefined };

const sucesso: ResultadoLocal = { ok: true };

const falha = (motivo: FalhaLocal, detalhe?: string): ResultadoLocal => ({
  ok: false,
  falha: motivo,
  detalhe
});

type RegistroLocal = {
  id: string;
  parceiro_id: number;
  nome: string;
  endereco: string;
};

type RegistroBloco = {
  id: string;
  estacionamento_id: string;
  nome: string;
  mapa_id: string | null;
  ativo: number;
  vagas_totais: number;
};

// Parceiros ativos com locais e blocos. Os blocos desligados vêm com ativo = false: as telas
// públicas os escondem, a Área do Parceiro os mostra. Locais e blocos na ordem de cadastro.
export function listarCatalogo(): ParceiroCatalogo[] {
  const banco = abrirBanco();

  const parceiros = banco.prepare(`
    SELECT id, nome
    FROM parceiros
    WHERE ativo = 1
    ORDER BY nome, id
  `).all() as { id: number; nome: string }[];

  const locais = banco.prepare(`
    SELECT e.id, e.parceiro_id, e.nome, e.endereco
    FROM estacionamentos e
    INNER JOIN parceiros p ON p.id = e.parceiro_id
    WHERE p.ativo = 1
    ORDER BY e.rowid
  `).all() as RegistroLocal[];

  const blocos = banco.prepare(`
    SELECT b.id, b.estacionamento_id, b.nome, b.mapa_id, b.ativo, b.vagas_totais
    FROM blocos b
    INNER JOIN estacionamentos e ON e.id = b.estacionamento_id
    INNER JOIN parceiros p ON p.id = e.parceiro_id
    WHERE p.ativo = 1
    ORDER BY b.rowid
  `).all() as RegistroBloco[];

  const blocosPorLocal = new Map<string, BlocoCatalogo[]>();
  for (const bloco of blocos) {
    const lista = blocosPorLocal.get(bloco.estacionamento_id) ?? [];
    lista.push({
      id: bloco.id,
      nome: bloco.nome,
      vagasTotais: bloco.vagas_totais,
      ...(bloco.mapa_id ? { mapaId: bloco.mapa_id } : {}),
      ativo: bloco.ativo === 1
    });
    blocosPorLocal.set(bloco.estacionamento_id, lista);
  }

  const locaisPorParceiro = new Map<number, LocalCatalogo[]>();
  for (const local of locais) {
    const lista = locaisPorParceiro.get(local.parceiro_id) ?? [];
    lista.push({
      id: local.id,
      nome: local.nome,
      endereco: local.endereco,
      blocos: blocosPorLocal.get(local.id) ?? []
    });
    locaisPorParceiro.set(local.parceiro_id, lista);
  }

  return parceiros.map(parceiro => ({
    id: String(parceiro.id),
    nome: parceiro.nome,
    campi: locaisPorParceiro.get(parceiro.id) ?? []
  }));
}

// Cria o local ou substitui o que já existe com esse ID, junto com todos os blocos: os que
// saíram do formulário são apagados. Os IDs vêm do app, que os gera ao abrir o formulário.
export function salvarLocal(
  parceiroId: number,
  localId: string,
  dados: DadosLocal
): ResultadoLocal {
  return emTransacao(() => {
    const banco = abrirBanco();

    if (!banco.prepare("SELECT 1 FROM parceiros WHERE id = ? AND ativo = 1").get(parceiroId)) {
      return falha("parceiro-inexistente");
    }

    const existente = banco.prepare(
      "SELECT parceiro_id FROM estacionamentos WHERE id = ?"
    ).get(localId) as { parceiro_id: number } | undefined;

    if (existente && existente.parceiro_id !== parceiroId) {
      return falha("local-de-outro-parceiro");
    }

    // Todas as conferências vêm antes de gravar, para uma falha não deixar o local pela metade
    const localDoBloco = banco.prepare("SELECT estacionamento_id FROM blocos WHERE id = ?");
    const mapaEmOutroLocal = banco.prepare(
      "SELECT 1 FROM blocos WHERE mapa_id = ? AND estacionamento_id <> ?"
    );

    for (const bloco of dados.blocos) {
      const atual = localDoBloco.get(bloco.id) as { estacionamento_id: string } | undefined;
      if (atual && atual.estacionamento_id !== localId) {
        return falha("bloco-de-outro-local");
      }
      if (bloco.mapaId && mapaEmOutroLocal.get(bloco.mapaId, localId)) {
        return falha("mapa-em-uso", bloco.mapaId);
      }
    }

    const ficam = new Set(dados.blocos.map(bloco => bloco.id));
    const saem = (banco.prepare(
      "SELECT id, nome FROM blocos WHERE estacionamento_id = ?"
    ).all(localId) as { id: string; nome: string }[]).filter(bloco => !ficam.has(bloco.id));

    const temCameras = banco.prepare("SELECT 1 FROM cameras WHERE bloco_id = ?");
    const comCameras = saem.find(bloco => temCameras.get(bloco.id));
    if (comCameras) {
      return falha("bloco-com-cameras", comCameras.nome);
    }

    if (existente) {
      banco.prepare(
        "UPDATE estacionamentos SET nome = ?, endereco = ? WHERE id = ?"
      ).run(dados.nome, dados.endereco, localId);
    } else {
      banco.prepare(
        "INSERT INTO estacionamentos (id, parceiro_id, nome, endereco) VALUES (?, ?, ?, ?)"
      ).run(localId, parceiroId, dados.nome, dados.endereco);
    }

    const remover = banco.prepare("DELETE FROM blocos WHERE id = ?");
    for (const bloco of saem) {
      remover.run(bloco.id);
    }

    // Solta os mapas do local antes de gravar, para dois blocos poderem trocar de mapa entre si
    banco.prepare("UPDATE blocos SET mapa_id = NULL WHERE estacionamento_id = ?").run(localId);

    const gravar = banco.prepare(`
      INSERT INTO blocos (id, estacionamento_id, nome, mapa_id, ativo, vagas_totais)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        nome = excluded.nome,
        mapa_id = excluded.mapa_id,
        ativo = excluded.ativo,
        vagas_totais = excluded.vagas_totais
    `);
    for (const bloco of dados.blocos) {
      gravar.run(
        bloco.id,
        localId,
        bloco.nome,
        bloco.mapaId || null,
        Number(bloco.ativo),
        bloco.vagasTotais
      );
    }

    return sucesso;
  });
}

// Apaga o local e os blocos dele
export function removerLocal(parceiroId: number, localId: string): ResultadoLocal {
  return emTransacao(() => {
    const banco = abrirBanco();

    if (!banco.prepare(
      "SELECT 1 FROM estacionamentos WHERE id = ? AND parceiro_id = ?"
    ).get(localId, parceiroId)) {
      return falha("local-nao-encontrado");
    }

    const comCameras = banco.prepare(`
      SELECT b.nome
      FROM blocos b
      INNER JOIN cameras c ON c.bloco_id = b.id
      WHERE b.estacionamento_id = ?
      LIMIT 1
    `).get(localId) as { nome: string } | undefined;

    if (comCameras) {
      return falha("bloco-com-cameras", comCameras.nome);
    }

    banco.prepare("DELETE FROM blocos WHERE estacionamento_id = ?").run(localId);
    banco.prepare("DELETE FROM estacionamentos WHERE id = ?").run(localId);

    return sucesso;
  });
}

// Liga o bloco a um mapa (ao cadastrar a câmera ou analisar uma foto a partir do bloco).
// Um mapa serve a um bloco só (mapa_id é UNIQUE).
export function vincularMapaAoBloco(
  parceiroId: number,
  blocoId: string,
  mapaId: string
): ResultadoLocal {
  return emTransacao(() => {
    const banco = abrirBanco();

    const bloco = banco.prepare(`
      SELECT b.id
      FROM blocos b
      INNER JOIN estacionamentos e ON e.id = b.estacionamento_id
      WHERE b.id = ? AND e.parceiro_id = ?
    `).get(blocoId, parceiroId);

    if (!bloco) {
      return falha("bloco-nao-encontrado");
    }

    if (banco.prepare("SELECT 1 FROM blocos WHERE mapa_id = ? AND id <> ?").get(mapaId, blocoId)) {
      return falha("mapa-em-uso", mapaId);
    }

    banco.prepare("UPDATE blocos SET mapa_id = ? WHERE id = ?").run(mapaId, blocoId);

    return sucesso;
  });
}
