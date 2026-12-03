import { Platform } from 'react-native';

import { API_URL } from './api';

const web = Platform.OS === 'web';
let token: string | undefined;

// Mesmo formato de backend/src/routes/auth.ts
export type Perfil = 'admin' | 'parceiro';
export type Sessao = { usuario: string; perfil: Perfil; parceiroId?: number; token?: string };
type Resposta<T> = { success: boolean; data?: T; error?: string };

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

// Envia com a sessão atual: cookie na web, token no celular
async function enviar(caminho: string, corpo?: object, metodo: Metodo = corpo ? 'POST' : 'GET'): Promise<Response> {
  try {
    return await fetch(`${API_URL}${caminho}`, {
      method: metodo,
      credentials: web ? 'include' : 'omit',
      headers: {
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new Error('Não foi possível conectar ao servidor. Tente novamente.');
  }
}

async function lerResposta<T>(resposta: Response): Promise<T> {
  const json = await resposta.json().catch(() => null) as Resposta<T> | null;
  if (!resposta.ok || !json?.success || json.data === undefined) {
    throw new Error(json?.error ?? 'Não foi possível concluir a solicitação.');
  }
  return json.data;
}

async function chamar<T>(rota: string, corpo?: object): Promise<T | null> {
  const resposta = await enviar(`/auth/${rota}`, corpo);
  if (rota === 'sessao' && resposta.status === 401) return null;
  return lerResposta<T>(resposta);
}

// Rotas que exigem login (ex.: análise das solicitações e os locais da Área do Parceiro).
// Sem método, usa POST quando há corpo e GET quando não há.
export async function requisitarAutenticado<T>(caminho: string, corpo?: object, metodo?: Metodo): Promise<T> {
  return lerResposta<T>(await enviar(caminho, corpo, metodo));
}

export async function entrar(usuario: string, senha: string) {
  const sessao = await chamar<Sessao>('login', { usuario, senha, transporte: web ? 'cookie' : 'bearer' });
  token = sessao?.token;
  if (!(await consultarSessao())) {
    throw new Error('O servidor aceitou o login, mas a sessão não foi iniciada.');
  }
}

export function consultarSessao() {
  return chamar<Sessao>('sessao');
}

export async function encerrarSessao() {
  await chamar('logout', {});
  token = undefined;
}
