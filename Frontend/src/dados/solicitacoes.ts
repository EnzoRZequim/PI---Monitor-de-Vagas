import { requisitarAutenticado } from './autenticacao';

// Mesmo formato de backend/src/services/SolicitacoesParceria.ts
export type StatusSolicitacao = 'pendente' | 'aprovada' | 'recusada';

export type Solicitacao = {
  id: number;
  nome: string;
  cnpj: string;
  email: string;
  // Solicitações anteriores ao campo de login chegam sem ele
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
};

export function listarSolicitacoes(status: StatusSolicitacao) {
  return requisitarAutenticado<Solicitacao[]>(`/parcerias/solicitacoes?status=${status}`);
}

// Cria o acesso definitivo do parceiro com o login e a senha que ele escolheu no pedido
export function aprovarSolicitacao(id: number) {
  return requisitarAutenticado<{ id: number; status: 'aprovada' }>(`/parcerias/solicitacoes/${id}/aprovar`, {});
}

export function recusarSolicitacao(id: number, motivo: string) {
  return requisitarAutenticado<{ id: number; status: 'recusada' }>(
    `/parcerias/solicitacoes/${id}/recusar`,
    motivo ? { motivo } : {},
  );
}
