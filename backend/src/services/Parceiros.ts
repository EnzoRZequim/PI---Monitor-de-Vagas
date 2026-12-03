
import { scrypt, timingSafeEqual } from "node:crypto";
import { abrirBanco } from "./BancoDados";
import { gerarHashSenha } from "./Administradores";

export interface DadosCadastroParceiro {
  nome: string;
  cnpj: string;
  email: string;
  senha: string;
  nomeContato: string;
  telefone: string;
  endereco: string;
  possuiCameras: boolean;
}

export interface Parceiro {
  id: number;
  nome: string;
  cnpj: string;
  email: string;
  nomeContato: string;
  telefone: string;
  endereco: string;
  possuiCameras: boolean;
  ativo: boolean;
  criadoEm: string;
}

type RegistroParceiro = {
  id: number;
  nome: string;
  cnpj: string;
  email: string;
  nome_contato: string;
  telefone: string;
  endereco: string;
  possui_cameras: number;
  ativo: number;
  criado_em: string;
};

const camposPublicos = `
  id,
  nome,
  cnpj,
  email,
  nome_contato,
  telefone,
  endereco,
  possui_cameras,
  ativo,
  criado_em
`;

function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizarCNPJ(cnpj: string): string {
  return cnpj.trim().replace(/[.\/-]/g, "").toUpperCase();
}

function converterParceiro(
  registro: RegistroParceiro
): Parceiro {
  return {
    id: registro.id,
    nome: registro.nome,
    cnpj: registro.cnpj,
    email: registro.email,
    nomeContato: registro.nome_contato,
    telefone: registro.telefone,
    endereco: registro.endereco,
    possuiCameras: registro.possui_cameras === 1,
    ativo: registro.ativo === 1,
    criadoEm: registro.criado_em
  };
}

export function buscarParceiroPorId(
  id: number
): Parceiro | null {
  const registro = abrirBanco().prepare(`
    SELECT ${camposPublicos}
    FROM parceiros
    WHERE id = ?
  `).get(id) as RegistroParceiro | undefined;

  return registro ? converterParceiro(registro) : null;
}

export function buscarParceiroPorEmail(
  email: string
): Parceiro | null {
  const registro = abrirBanco().prepare(`
    SELECT ${camposPublicos}
    FROM parceiros
    WHERE email = ?
  `).get(normalizarEmail(email)) as RegistroParceiro | undefined;

  return registro ? converterParceiro(registro) : null;
}

export function buscarParceiroPorCNPJ(
  cnpj: string
): Parceiro | null {
  const registro = abrirBanco().prepare(`
    SELECT ${camposPublicos}
    FROM parceiros
    WHERE cnpj = ?
  `).get(normalizarCNPJ(cnpj)) as RegistroParceiro | undefined;

  return registro ? converterParceiro(registro) : null;
}

export function listarParceiros(): Parceiro[] {
  const registros = abrirBanco().prepare(`
    SELECT ${camposPublicos}
    FROM parceiros
    ORDER BY nome
  `).all() as RegistroParceiro[];

  return registros.map(converterParceiro);
}

export async function cadastrarParceiro(
  dados: DadosCadastroParceiro
): Promise<Parceiro | null> {
  const email = normalizarEmail(dados.email);
  const cnpj = normalizarCNPJ(dados.cnpj);

  if (
    buscarParceiroPorEmail(email) ||
    buscarParceiroPorCNPJ(cnpj)
  ) {
    return null;
  }

  const senhaHash = await gerarHashSenha(dados.senha);

  const resultado = abrirBanco().prepare(`
    INSERT INTO parceiros (
      nome,
      cnpj,
      email,
      senha_hash,
      nome_contato,
      telefone,
      endereco,
      possui_cameras,
      ativo
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT DO NOTHING
  `).run(
    dados.nome.trim(),
    cnpj,
    email,
    senhaHash,
    dados.nomeContato.trim(),
    dados.telefone.replace(/\D/g, ""),
    dados.endereco.trim(),
    Number(dados.possuiCameras)
  );

  if (resultado.changes === 0) {
    return null;
  }

  return buscarParceiroPorId(
    Number(resultado.lastInsertRowid)
  );
}

const opcoesScrypt = {
  N: 2 ** 17,
  r: 8,
  p: 1,
  maxmem: 192 * 1024 * 1024
};

function derivarChave(
  senha: string,
  salt: Buffer
): Promise<Buffer> {
  return new Promise((resolver, rejeitar) => {
    scrypt(
      senha,
      salt,
      64,
      opcoesScrypt,
      (erro, chave) => {
        if (erro) rejeitar(erro);
        else resolver(chave);
      }
    );
  });
}

export function validarParceiro(
  email: string,
  senha: string
): Promise<Parceiro | null> {
  return validarCredencial("email", normalizarEmail(email), senha);
}

// Login escolhido na solicitação de parceria (guardado em minúsculas)
export function validarParceiroPorLogin(
  login: string,
  senha: string
): Promise<Parceiro | null> {
  return validarCredencial("login", login.trim().toLowerCase(), senha);
}

async function validarCredencial(
  coluna: "email" | "login",
  valor: string,
  senha: string
): Promise<Parceiro | null> {
  const registro = abrirBanco().prepare(`
    SELECT ${camposPublicos}, senha_hash
    FROM parceiros
    WHERE ${coluna} = ?
  `).get(valor) as
    | (RegistroParceiro & { senha_hash: string })
    | undefined;

  const hash = registro?.senha_hash ?? "";

  const partes = /^([0-9a-f]{32}):([0-9a-f]{128})$/.exec(hash);

  const salt = partes?.[1]
    ? Buffer.from(partes[1], "hex")
    : Buffer.alloc(16);

  const esperado = partes?.[2]
    ? Buffer.from(partes[2], "hex")
    : Buffer.alloc(64);

  const chave = await derivarChave(senha, salt);

  const senhaValida =
    timingSafeEqual(chave, esperado) && !!partes;

  if (!senhaValida || !registro || registro.ativo !== 1) {
    return null;
  }

  return converterParceiro(registro);
}

export function alterarStatusParceiro(
  id: number,
  ativo: boolean
): boolean {
  const resultado = abrirBanco().prepare(`
    UPDATE parceiros
    SET ativo = ?
    WHERE id = ?
  `).run(Number(ativo), id);

  return resultado.changes === 1;
}
