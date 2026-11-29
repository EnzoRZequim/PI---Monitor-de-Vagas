import { useMemo } from 'react';

import type { CameraComStatus } from '@/dados/cameras';
import { ocupacaoDoBloco, somarOcupacoes } from '@/dados/ocupacaoAoVivo';
import {
  buscarParceiro,
  listarParceiros,
  mapaDoBloco,
  substituirCampi,
  useParceiros,
  vincularMapaAoBloco,
  type Bloco,
  type Ocupacao,
  type Parceiro,
} from '@/dados/parceiros';

// Locais e blocos do parceiro: são os mesmos do catálogo das telas públicas (dados/parceiros.ts),
// gravados no próprio aparelho. O backend não guarda essa estrutura; a ocupação e as câmeras vêm dele.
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

// Sem autenticação ainda: a área do parceiro sempre abre como o IMT
export const parceiroLogado = buscarParceiro('imt')!;

function locaisDe(lista: readonly Parceiro[]): LocalParceiro[] {
  const campi = lista.find((p) => p.id === parceiroLogado.id)?.campi ?? [];
  return campi.map((campus) => ({
    id: campus.id,
    nome: campus.nome,
    endereco: campus.endereco ?? '',
    blocos: campus.blocos.map((bloco) => ({ ...bloco, ativo: bloco.ativo !== false })),
  }));
}

const locaisAtuais = () => locaisDe(listarParceiros());

// Re-renderiza a tela quando um local é criado, editado ou removido
export function useLocaisParceiro() {
  const lista = useParceiros();
  return useMemo(() => locaisDe(lista), [lista]);
}

// Cria o local ou substitui o que tiver o mesmo id
export function salvarLocal(local: LocalParceiro) {
  const locais = locaisAtuais();
  const existe = locais.some((l) => l.id === local.id);
  substituirCampi(parceiroLogado.id, existe ? locais.map((l) => (l.id === local.id ? local : l)) : [...locais, local]);
}

export function removerLocal(id: string) {
  substituirCampi(
    parceiroLogado.id,
    locaisAtuais().filter((l) => l.id !== id),
  );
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

// Liga o bloco ao mapa (vale para a área do parceiro e para as telas públicas, que usam o mesmo catálogo)
export function vincularMapaAoBlocoDoLocal(localId: string | undefined, blocoId: string | undefined, mapaId: string) {
  vincularMapaAoBloco(localId, blocoId, mapaId);
}

// Mapas já ligados a blocos da área do parceiro, menos o bloco informado (um mapa não serve a dois blocos)
export function mapasDeOutrosBlocos(localId: string | undefined, blocoId: string | undefined) {
  const usados = new Set<string>();
  for (const local of locaisAtuais()) {
    for (const bloco of local.blocos) {
      if (local.id === localId && bloco.id === blocoId) continue;
      if (bloco.mapaId) usados.add(bloco.mapaId);
    }
  }
  return usados;
}
