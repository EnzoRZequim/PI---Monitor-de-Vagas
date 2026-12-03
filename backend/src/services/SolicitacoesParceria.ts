import { abrirBanco } from "./BancoDados";

export type StatusSolicitacao = "pendente" | "aprovada" | "recusada";

export interface SolicitacaoParceria {
  id: number;
  nome: string;
  cnpj: string;
  email: string;
  login: string | null;
  nomeContato: string;
  telefone: string;
  endereco: string;
  possuiCameras: boolean;
  status: StatusSolicitacao;
  criadaEm: string;
  analisadaEm: string | null;
  analisadaPor: string | null;
  motivoRecusa: string | null;
}

type RegistroSolicitacao = {
  id: number;
  nome: string;
  cnpj: string;
  email: string;
  login: string | null;
  nome_contato: string;
  telefone: string;
  endereco: string;
  possui_cameras: number;
  status: StatusSolicitacao;
  criada_em: string;
  analisada_em: string | null;
  analisada_por: string | null;
  motivo_recusa: string | null;
};

// Nunca inclui senha_hash
const camposPublicos = `
  id,
  nome,
  cnpj,
  email,
  login,
  nome_contato,
  telefone,
  endereco,
  possui_cameras,
  status,
  criada_em,
  analisada_em,
  analisada_por,
  motivo_recusa
`;

export type FalhaAnalise =
  | "nao-encontrada"
  | "ja-analisada"
  | "sem-login"
  | "login-em-uso"
  | "cnpj-em-uso"
  | "email-em-uso";

export type ResultadoAnalise = { ok: true } | { ok: false; falha: FalhaAnalise };

function falha(motivo: FalhaAnalise): ResultadoAnalise {
  return { ok: false, falha: motivo };
}

function converterSolicitacao(registro: RegistroSolicitacao): SolicitacaoParceria {
  return {
    id: registro.id,
    nome: registro.nome,
    cnpj: registro.cnpj,
    email: registro.email,
    login: registro.login,
    nomeContato: registro.nome_contato,
    telefone: registro.telefone,
    endereco: registro.endereco,
    possuiCameras: registro.possui_cameras === 1,
    status: registro.status,
    criadaEm: registro.criada_em,
    analisadaEm: registro.analisada_em,
    analisadaPor: registro.analisada_por,
    motivoRecusa: registro.motivo_recusa
  };
}

function emTransacao<T>(executar: () => T): T {
  const banco = abrirBanco();

  banco.exec("BEGIN IMMEDIATE");

  try {
    const resultado = executar();

    banco.exec("COMMIT");

    return resultado;
  } catch (erro) {
    banco.exec("ROLLBACK");

    throw erro;
  }
}

// Sem status, lista todas; as mais recentes primeiro
export function listarSolicitacoes(
  status?: StatusSolicitacao
): SolicitacaoParceria[] {
  const banco = abrirBanco();

  const registros = (status
    ? banco.prepare(`
        SELECT ${camposPublicos}
        FROM solicitacoes_parceria
        WHERE status = ?
        ORDER BY criada_em DESC, id DESC
      `).all(status)
    : banco.prepare(`
        SELECT ${camposPublicos}
        FROM solicitacoes_parceria
        ORDER BY criada_em DESC, id DESC
      `).all()) as RegistroSolicitacao[];

  return registros.map(converterSolicitacao);
}

// Cria o parceiro definitivo a partir da solicitação. A senha escolhida no pedido vira a senha da
// conta: o hash é copiado, sem a senha trafegar de novo.
export function aprovarSolicitacao(
  id: number,
  administrador: string
): ResultadoAnalise {
  return emTransacao(() => {
    const banco = abrirBanco();

    const solicitacao = banco.prepare(`
      SELECT ${camposPublicos}, senha_hash
      FROM solicitacoes_parceria
      WHERE id = ?
    `).get(id) as (RegistroSolicitacao & { senha_hash: string }) | undefined;

    if (!solicitacao) return falha("nao-encontrada");
    if (solicitacao.status !== "pendente") return falha("ja-analisada");
    if (!solicitacao.login) return falha("sem-login");

    const existe = (sql: string, valor: string) => Boolean(banco.prepare(sql).get(valor));

    // O login não pode repetir o de outro parceiro nem o de um administrador
    if (
      existe("SELECT 1 FROM parceiros WHERE login = ?", solicitacao.login) ||
      existe("SELECT 1 FROM administradores WHERE usuario = ? COLLATE NOCASE", solicitacao.login)
    ) {
      return falha("login-em-uso");
    }

    if (existe("SELECT 1 FROM parceiros WHERE cnpj = ?", solicitacao.cnpj)) {
      return falha("cnpj-em-uso");
    }

    const email = solicitacao.email.trim().toLowerCase();

    if (existe("SELECT 1 FROM parceiros WHERE email = ?", email)) {
      return falha("email-em-uso");
    }

    banco.prepare(`
      INSERT INTO parceiros (
        nome,
        cnpj,
        email,
        login,
        senha_hash,
        nome_contato,
        telefone,
        endereco,
        possui_cameras,
        ativo
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      solicitacao.nome,
      solicitacao.cnpj,
      email,
      solicitacao.login,
      solicitacao.senha_hash,
      solicitacao.nome_contato,
      solicitacao.telefone,
      solicitacao.endereco,
      solicitacao.possui_cameras
    );

    banco.prepare(`
      UPDATE solicitacoes_parceria
      SET status = 'aprovada',
          analisada_em = CURRENT_TIMESTAMP,
          analisada_por = ?,
          motivo_recusa = NULL
      WHERE id = ?
    `).run(administrador, id);

    return { ok: true };
  });
}

// A recusa libera o CNPJ e o login para um novo pedido (ver POST /parcerias)
export function recusarSolicitacao(
  id: number,
  administrador: string,
  motivo: string | null
): ResultadoAnalise {
  const banco = abrirBanco();

  const resultado = banco.prepare(`
    UPDATE solicitacoes_parceria
    SET status = 'recusada',
        analisada_em = CURRENT_TIMESTAMP,
        analisada_por = ?,
        motivo_recusa = ?
    WHERE id = ? AND status = 'pendente'
  `).run(administrador, motivo, id);

  if (resultado.changes === 1) return { ok: true };

  const existe = banco.prepare("SELECT 1 FROM solicitacoes_parceria WHERE id = ?").get(id);

  return falha(existe ? "ja-analisada" : "nao-encontrada");
}
