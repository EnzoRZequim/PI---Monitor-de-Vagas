import { useMemo, useSyncExternalStore } from 'react';

import { requisitarAutenticado, type Perfil, type Sessao } from '@/dados/autenticacao';
import type { CameraComStatus } from '@/dados/cameras';
import { ocupacaoDoBloco, somarOcupacoes } from '@/dados/ocupacaoAoVivo';
import {
  buscarParceiro,
  definirMapaDoBloco,
  listarParceiros,
  mapaDoBloco,
  substituirCampi,
  useCatalogoCarregado,
  useParceiros,
  type Bloco,
  type Ocupacao,
  type Parceiro,
  recarregarParceiros,
} from '@/dados/parceiros';

// Locais e blocos do parceiro: são os mesmos do catálogo das telas públicas (dados/parceiros.ts), que vem
// do backend. Salvar, remover e ligar mapa passam pelas rotas /area-parceiro, que conferem a sessão.
export type BlocoParceiro = Bloco & {
  // Bloco desligado não entra na contagem de vagas monitoradas
  ativo: boolean;
};

export type LocalParceiro = {
  id: string;
  nome: string;
  endereco: string;
  blocos: BlocoParceiro[];
};

// ===== Quem está na área =====
// O parceiro vê os próprios locais. O administrador escolhe o parceiro no seletor do Início.

type EstadoArea = { sessao: Sessao | null; selecionado: string | null };

let estado: EstadoArea = { sessao: null, selecionado: null };
const ouvintes = new Set<() => void>();

function inscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

// Sempre um objeto novo, para o React perceber a mudança
function alterar(mudanca: Partial<EstadoArea>) {
  estado = { ...estado, ...mudanca };
  ouvintes.forEach((ouvinte) => ouvinte());
}

// Chamado pelo layout da área (app/area-parceiro/_layout.tsx) a cada conferência da sessão
export function definirSessaoDaArea(nova: Sessao | null) {
  const atual = estado.sessao;
  const mesma =
    nova?.usuario === atual?.usuario && nova?.perfil === atual?.perfil && nova?.parceiroId === atual?.parceiroId;
  if (!mesma) alterar({ sessao: nova });
}

// Seletor do administrador
export function selecionarParceiro(parceiroId: string) {
  alterar({ selecionado: parceiroId });
}

function idDoParceiro(lista: readonly Parceiro[], { sessao, selecionado }: EstadoArea): string | undefined {
  if (!sessao) return undefined;
  if (sessao.perfil === 'parceiro') return sessao.parceiroId === undefined ? undefined : String(sessao.parceiroId);
  // Administrador: o escolhido, se ainda existir; senão, o primeiro da lista
  return lista.find((p) => p.id === selecionado)?.id ?? lista[0]?.id;
}

export type AreaDoParceiro = {
  perfil: Perfil | undefined;
  // undefined enquanto carrega, ou se o parceiro foi desativado
  parceiro: Parceiro | undefined;
  // Todos os parceiros, para o seletor do administrador
  parceiros: readonly Parceiro[];
  // Catálogo ainda chegando do backend: "nenhum local" e "não encontrado" ainda não valem
  carregando: boolean;
};

export function useParceiroLogado(): AreaDoParceiro {
  const lista = useParceiros();
  const carregado = useCatalogoCarregado();
  const atual = useSyncExternalStore(inscrever, () => estado);
  const id = idDoParceiro(lista, atual);
  return {
    perfil: atual.sessao?.perfil,
    parceiro: lista.find((p) => p.id === id),
    parceiros: lista,
    carregando: !carregado,
  };
}

function locaisDe(parceiro: Parceiro | undefined): LocalParceiro[] {
  return (parceiro?.campi ?? []).map((campus) => ({
    id: campus.id,
    nome: campus.nome,
    endereco: campus.endereco ?? '',
    blocos: campus.blocos.map((bloco) => ({ ...bloco, ativo: bloco.ativo !== false })),
  }));
}

// Re-renderiza a tela quando um local é criado, editado ou removido (ou o administrador troca de parceiro)
export function useLocaisParceiro() {
  const { parceiro } = useParceiroLogado();
  return useMemo(() => locaisDe(parceiro), [parceiro]);
}

export const SEM_PARCEIRO_APROVADO =
  'Nenhum parceiro aprovado ainda. Aprove um pedido em Solicitações antes de cadastrar locais.';

// Administrador sem nenhum parceiro aprovado: os locais não têm de quem ser
export const adminSemParceiro = ({ perfil, parceiros, carregando }: AreaDoParceiro) =>
  perfil === 'admin' && !carregando && parceiros.length === 0;

// Parceiro das gravações. Guardado no início de cada uma, para valer mesmo se o seletor mudar no meio.
function parceiroDasGravacoes() {
  const id = idDoParceiro(listarParceiros(), estado);
  if (id) return id;
  throw new Error(estado.sessao?.perfil === 'admin' ? SEM_PARCEIRO_APROVADO : 'Sua sessão expirou. Entre novamente.');
}

const caminhoDoParceiro = (parceiroId: string) => `/area-parceiro/${encodeURIComponent(parceiroId)}`;

// Cria o local ou substitui o que tiver o mesmo id (com todos os blocos). Lança erro com o motivo.
export async function salvarLocal(local: LocalParceiro) {
  const parceiroId = parceiroDasGravacoes();
  await requisitarAutenticado(
    `${caminhoDoParceiro(parceiroId)}/locais/${encodeURIComponent(local.id)}`,
    {
      nome: local.nome,
      endereco: local.endereco,
      blocos: local.blocos.map((bloco) => ({
        id: bloco.id,
        nome: bloco.nome,
        vagasTotais: bloco.vagasTotais,
        mapaId: bloco.mapaId ?? null,
        ativo: bloco.ativo,
      })),
    },
    'PUT',
  );
  const locais = locaisDe(buscarParceiro(parceiroId));
  const existe = locais.some((l) => l.id === local.id);
  substituirCampi(parceiroId, existe ? locais.map((l) => (l.id === local.id ? local : l)) : [...locais, local]);
  // Confirma com o backend (e traz o que outras telas ou pessoas mudaram)
  void recarregarParceiros();
}

export async function removerLocal(id: string) {
  const parceiroId = parceiroDasGravacoes();
  await requisitarAutenticado(`${caminhoDoParceiro(parceiroId)}/locais/${encodeURIComponent(id)}`, undefined, 'DELETE');
  substituirCampi(
    parceiroId,
    locaisDe(buscarParceiro(parceiroId)).filter((l) => l.id !== id),
  );
  // Confirma com o backend (e traz o que outras telas ou pessoas mudaram)
  void recarregarParceiros();
}

export function novoId(prefixo: string) {
  return `${prefixo}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function porcentagem(parte: number, total: number) {
  return total > 0 ? Math.round((parte / total) * 100) : 0;
}

// Soma só os blocos ativos que já têm análise da IA
export const ocupacaoDoLocal = (local: LocalParceiro): Ocupacao => somarOcupacoes(local.blocos.filter((bloco) => bloco.ativo));

// Números dos cartões do painel. As câmeras são as do backend: "ativas" são as que estão ao vivo agora.
export function resumoDosLocais(lista: LocalParceiro[], cameras: readonly CameraComStatus[] | null) {
  const blocosAtivos = lista.flatMap((local) => local.blocos.filter((bloco) => bloco.ativo));

  return {
    locaisAtivos: lista.filter((local) => local.blocos.some((bloco) => bloco.ativo)).length,
    blocosAtivos: blocosAtivos.length,
    // Todas as vagas dos blocos ativos, com ou sem análise
    vagasMonitoradas: blocosAtivos.reduce((total, bloco) => total + ocupacaoDoBloco(bloco).vagasTotais, 0),
    // Só dos blocos com análise
    ocupacao: somarOcupacoes(blocosAtivos),
    camerasAtivas: cameras?.filter((camera) => camera.Status === 'RODANDO').length ?? null,
    camerasTotais: cameras?.length ?? null,
  };
}

// ===== Vínculo entre bloco e mapa do backend =====
// O bloco de um local recebe a ocupação e as câmeras do mapa a que está ligado.

// Mapa ligado ao bloco do local, se houver
export const mapaDoBlocoDoLocal = (localId: string | undefined, blocoId: string | undefined) => mapaDoBloco(localId, blocoId);

// Liga o bloco ao mapa no backend (vale para a área do parceiro e para as telas públicas). Lança erro com o motivo.
export async function vincularMapaAoBlocoDoLocal(localId: string | undefined, blocoId: string | undefined, mapaId: string) {
  if (!localId || !blocoId || mapaDoBloco(localId, blocoId) === mapaId) return;
  const parceiroId = parceiroDasGravacoes();
  await requisitarAutenticado(
    `${caminhoDoParceiro(parceiroId)}/blocos/${encodeURIComponent(blocoId)}/mapa`,
    { mapaId },
    'PUT',
  );
  definirMapaDoBloco(localId, blocoId, mapaId);
  void recarregarParceiros();
}

// Mapas já ligados a outros blocos, de qualquer parceiro (um mapa não serve a dois blocos)
export function mapasDeOutrosBlocos(localId: string | undefined, blocoId: string | undefined) {
  const usados = new Set<string>();
  for (const parceiro of listarParceiros()) {
    for (const local of parceiro.campi) {
      for (const bloco of local.blocos) {
        if (local.id === localId && bloco.id === blocoId) continue;
        if (bloco.mapaId) usados.add(bloco.mapaId);
      }
    }
  }
  return usados;
}
