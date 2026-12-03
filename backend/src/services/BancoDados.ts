
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../config/paths";
import { DatabaseSync } from "node:sqlite";

let banco: DatabaseSync | undefined;

export function abrirBanco(): DatabaseSync {
  if (banco) return banco;

  const caminho = join(DATA_DIR, "vaga-livre.sqlite");

  mkdirSync(DATA_DIR, { recursive: true });

  const conexao = new DatabaseSync(caminho);

  try {
    // Configuracoes da conexao
    conexao.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA foreign_keys = ON;
    `);

    conexao.exec("BEGIN IMMEDIATE;");

conexao.exec(`
  -- Controle de migracoes executadas
  CREATE TABLE IF NOT EXISTS migracoes (
    id TEXT PRIMARY KEY NOT NULL,
    executada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) STRICT;

  -- Tabela existente de administradores
  CREATE TABLE IF NOT EXISTS administradores (
    id INTEGER PRIMARY KEY,
    usuario TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL
  ) STRICT;

      -- Tabela existente de solicitacoes de parceria
      CREATE TABLE IF NOT EXISTS solicitacoes_parceria (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL,
        cnpj TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        senha_hash TEXT NOT NULL,
        nome_contato TEXT NOT NULL,
        telefone TEXT NOT NULL,
        endereco TEXT NOT NULL,
        possui_cameras INTEGER NOT NULL
          CHECK (possui_cameras IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'pendente',
        criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) STRICT;

      -- Parceiros cadastrados na plataforma
      CREATE TABLE IF NOT EXISTS parceiros (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL,
        cnpj TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        senha_hash TEXT NOT NULL,
        nome_contato TEXT NOT NULL,
        telefone TEXT NOT NULL,
        endereco TEXT NOT NULL,
        possui_cameras INTEGER NOT NULL DEFAULT 0
          CHECK (possui_cameras IN (0, 1)),
        ativo INTEGER NOT NULL DEFAULT 1
          CHECK (ativo IN (0, 1)),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) STRICT;

      -- Estacionamentos pertencentes aos parceiros
      CREATE TABLE IF NOT EXISTS estacionamentos (
        id TEXT PRIMARY KEY NOT NULL,
        parceiro_id INTEGER NOT NULL,
        nome TEXT NOT NULL,
        endereco TEXT NOT NULL,
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (parceiro_id)
          REFERENCES parceiros(id)
          ON DELETE RESTRICT
      ) STRICT;

      -- Blocos pertencentes aos estacionamentos
      CREATE TABLE IF NOT EXISTS blocos (
        id TEXT PRIMARY KEY NOT NULL,
        estacionamento_id TEXT NOT NULL,
        nome TEXT NOT NULL,
        mapa_id TEXT UNIQUE,
        ativo INTEGER NOT NULL DEFAULT 1
          CHECK (ativo IN (0, 1)),
        criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (estacionamento_id)
          REFERENCES estacionamentos(id)
          ON DELETE RESTRICT
      ) STRICT;

      -- Configuracoes persistentes das cameras
      CREATE TABLE IF NOT EXISTS cameras (
        id TEXT PRIMARY KEY NOT NULL,
        bloco_id TEXT,
        nome TEXT NOT NULL,
        mapa_id TEXT NOT NULL,
        url TEXT NOT NULL,

        intervalo_segundos INTEGER NOT NULL DEFAULT 5
          CHECK (intervalo_segundos BETWEEN 1 AND 60),

        usar_mascara INTEGER NOT NULL DEFAULT 0
          CHECK (usar_mascara IN (0, 1)),

        otimizar_movimento INTEGER NOT NULL DEFAULT 0
          CHECK (otimizar_movimento IN (0, 1)),

        ativa INTEGER NOT NULL DEFAULT 0
          CHECK (ativa IN (0, 1)),

        criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (bloco_id)
          REFERENCES blocos(id)
          ON DELETE RESTRICT
      ) STRICT;

      -- Indices para consultas por relacionamento
      CREATE INDEX IF NOT EXISTS idx_estacionamentos_parceiro
        ON estacionamentos(parceiro_id);

      CREATE INDEX IF NOT EXISTS idx_blocos_estacionamento
        ON blocos(estacionamento_id);

      CREATE INDEX IF NOT EXISTS idx_cameras_bloco
        ON cameras(bloco_id);

      CREATE INDEX IF NOT EXISTS idx_cameras_mapa
        ON cameras(mapa_id);
    `);

    // Migracao: login escolhido pelo parceiro na solicitacao. Fica fora do CREATE TABLE
    // porque bancos ja criados precisam receber a coluna por ALTER TABLE.
    const migracaoLogin = "2026-12-login-solicitacoes-parceria";
    if (!conexao.prepare("SELECT id FROM migracoes WHERE id = ?").get(migracaoLogin)) {
      const colunaExiste = conexao.prepare(
        "SELECT 1 FROM pragma_table_info('solicitacoes_parceria') WHERE name = 'login'"
      ).get();
      if (!colunaExiste) {
        // Sem NOT NULL: solicitacoes antigas nao tem login; a API exige o campo nas novas
        conexao.exec("ALTER TABLE solicitacoes_parceria ADD COLUMN login TEXT COLLATE NOCASE;");
      }
      conexao.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_solicitacoes_login
          ON solicitacoes_parceria(login) WHERE login IS NOT NULL;
      `);
      conexao.prepare("INSERT INTO migracoes (id) VALUES (?)").run(migracaoLogin);
    }

    // Migracao: analise das solicitacoes pelo administrador e login dos parceiros aprovados
    const migracaoAprovacao = "2026-12-aprovacao-parcerias";
    if (!conexao.prepare("SELECT id FROM migracoes WHERE id = ?").get(migracaoAprovacao)) {
      const colunasDe = (tabela: string) => new Set(
        (conexao.prepare("SELECT name FROM pragma_table_info(?)").all(tabela) as { name: string }[])
          .map(coluna => coluna.name)
      );

      const solicitacoes = colunasDe("solicitacoes_parceria");
      for (const coluna of ["analisada_em", "analisada_por", "motivo_recusa"]) {
        if (!solicitacoes.has(coluna)) {
          conexao.exec(`ALTER TABLE solicitacoes_parceria ADD COLUMN ${coluna} TEXT;`);
        }
      }
      if (!colunasDe("parceiros").has("login")) {
        conexao.exec("ALTER TABLE parceiros ADD COLUMN login TEXT COLLATE NOCASE;");
      }

      conexao.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_parceiros_login
          ON parceiros(login) WHERE login IS NOT NULL;

        -- Solicitacao recusada libera o login para um novo pedido
        DROP INDEX IF EXISTS idx_solicitacoes_login;
        CREATE UNIQUE INDEX idx_solicitacoes_login
          ON solicitacoes_parceria(login) WHERE login IS NOT NULL AND status <> 'recusada';
      `);
      conexao.prepare("INSERT INTO migracoes (id) VALUES (?)").run(migracaoAprovacao);
    }

    // Migracao: Area do Parceiro ligada ao banco. Os blocos guardam as vagas cadastradas e o IMT,
    // que antes vinha fixo no app, vira um parceiro de demonstracao gerenciado pelo administrador.
    const migracaoAreaParceiro = "2026-12-area-parceiro-dinamica";
    if (!conexao.prepare("SELECT id FROM migracoes WHERE id = ?").get(migracaoAreaParceiro)) {
      const colunasBlocos = conexao.prepare("SELECT name FROM pragma_table_info('blocos')").all() as { name: string }[];
      if (!colunasBlocos.some(coluna => coluna.name === "vagas_totais")) {
        // Usado enquanto o bloco nao tem mapa; com mapa, as vagas vem do proprio mapa
        conexao.exec(`
          ALTER TABLE blocos ADD COLUMN vagas_totais INTEGER NOT NULL DEFAULT 0 CHECK (vagas_totais >= 0);
        `);
      }

      // Sem login e com uma senha que nunca confere: ninguem entra como o IMT
      const demo = conexao.prepare(`
        INSERT INTO parceiros (nome, cnpj, email, senha_hash, nome_contato, telefone, endereco, possui_cameras)
        VALUES ('Instituto Mauá de Tecnologia', 'DEMO-IMT', 'demo-imt@vagalivre.local', '!',
                'Demonstração', '-', 'Praça Mauá, 1 - São Caetano do Sul', 1)
        ON CONFLICT DO NOTHING
      `).run();
      if (demo.changes === 1) {
        conexao.prepare(`
          INSERT INTO estacionamentos (id, parceiro_id, nome, endereco)
          VALUES ('imt-sao-caetano', ?, 'IMT - São Caetano', 'Praça Mauá, 1')
        `).run(Number(demo.lastInsertRowid));
        // Os mesmos mapas reais que o app usava: data/maps/Teste.json e Video.json
        conexao.exec(`
          INSERT INTO blocos (id, estacionamento_id, nome, mapa_id) VALUES
            ('imt-bloco-a', 'imt-sao-caetano', 'Bloco A', 'Teste'),
            ('imt-bloco-b', 'imt-sao-caetano', 'Bloco B', 'Video')
          ON CONFLICT DO NOTHING;
        `);
      }
      conexao.prepare("INSERT INTO migracoes (id) VALUES (?)").run(migracaoAreaParceiro);
    }

    conexao.exec("COMMIT;");
  } catch (erro) {
    try {
      conexao.exec("ROLLBACK;");
    } catch {
      // Nenhuma transacao ativa.
    }

    conexao.close();

    throw erro;
  }

  banco = conexao;

  return conexao;
}

// Tudo ou nada: se executar() lançar erro, nada do que gravou fica no banco
export function emTransacao<T>(executar: () => T): T {
  const conexao = abrirBanco();

  conexao.exec("BEGIN IMMEDIATE");

  try {
    const resultado = executar();

    conexao.exec("COMMIT");

    return resultado;
  } catch (erro) {
    conexao.exec("ROLLBACK");

    throw erro;
  }
}
