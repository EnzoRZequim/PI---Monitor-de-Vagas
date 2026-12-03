import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';

import { requisitar } from '@/dados/api';
import { somarOcupacoes, type OcupacaoAtual } from '@/dados/ocupacaoAoVivo';

// Catálogo de parceiros, locais (campi) e blocos, vindo do backend (GET /catalogo). A área do parceiro
// grava pelas rotas /area-parceiro e atualiza este catálogo, então as telas públicas e a área do
// parceiro mostram sempre os mesmos dados. Os números vêm dos mapas: cada bloco aponta para um mapa
// (data/maps/<ID>.json) e mostra a ocupação que a IA mediu nele.
export type Bloco = {
  id: string;
  nome: string;
  // Vagas cadastradas pelo parceiro, usadas só enquanto o backend não informa as do mapa
  vagasTotais: number;
  // ID do mapa no backend: é dele que vêm as vagas e a ocupação
  mapaId?: string;
  // Bloco desligado na área do parceiro: não aparece nas telas públicas nem entra nas contas
  ativo?: boolean;
};

export type Campus = {
  id: string;
  nome: string;
  endereco?: string;
  blocos: Bloco[];
};

export type Parceiro = {
  id: string;
  nome: string;
  campi: Campus[];
};

export type Ocupacao = OcupacaoAtual;

// ===== Estado (cópia do que está no backend) =====

let parceiros: Parceiro[] = [];
// Vira true na primeira resposta (ou falha) do backend. Antes disso, "não encontrado" ainda não vale.
let carregado = false;
let buscando: Promise<void> | null = null;
const ouvintes = new Set<() => void>();

function inscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

function notificar() {
  ouvintes.forEach((ouvinte) => ouvinte());
}

// Busca o catálogo de novo. Chamadas ao mesmo tempo aproveitam a mesma requisição.
export function recarregarParceiros() {
  buscando ??= requisitar<Parceiro[]>('/catalogo')
    .then((lista) => {
      parceiros = Array.isArray(lista) ? lista : [];
    })
    .catch(() => {
    })
    .finally(() => {
      carregado = true;
      buscando = null;
      notificar();
    });
  return buscando;
}

// Primeira busca assim que o app abre
void recarregarParceiros();

function definir(novos: Parceiro[]) {
  parceiros = novos;
  notificar();
}

// Re-renderiza a tela quando o catálogo muda (local, bloco ou vínculo com mapa)
// Intervalo entre as buscas do catálogo enquanto uma tela que o usa está aberta
const INTERVALO_CATALOGO = 15000;

export function useParceiros() {
  // Busca de novo ao abrir a tela e depois a cada intervalo: parceiros aprovados e locais criados em
  // outra tela (ou por outra pessoa) aparecem sem precisar recarregar a página
  useFocusEffect(
    useCallback(() => {
      void recarregarParceiros();
      const id = setInterval(() => void recarregarParceiros(), INTERVALO_CATALOGO);
      return () => clearInterval(id);
    }, []),
  );
  return useSyncExternalStore(inscrever, () => parceiros);
}

// false enquanto a primeira resposta do backend não chega
export function useCatalogoCarregado() {
  return useSyncExternalStore(inscrever, () => carregado);
}

export const listarParceiros = () => parceiros;

export function buscarParceiro(parceiroId: string | undefined) {
  return parceiros.find((p) => p.id === parceiroId);
}

export function buscarCampus(parceiro: Parceiro | undefined, campusId: string | undefined) {
  return parceiro?.campi.find((c) => c.id === campusId);
}

// Troca os locais (campi) de um parceiro na cópia local, depois que o backend confirmou a gravação
export function substituirCampi(parceiroId: string, campi: Campus[]) {
  definir(parceiros.map((p) => (p.id === parceiroId ? { ...p, campi } : p)));
}

// ===== Blocos e ocupação =====

export const blocoAtivo = (bloco: Bloco) => bloco.ativo !== false;

// Blocos que aparecem nas telas públicas e entram nas contas (os desligados ficam de fora)
export const blocosDoCampus = (campus: Campus | undefined): Bloco[] => campus?.blocos.filter(blocoAtivo) ?? [];

export const blocosDoParceiro = (parceiro: Parceiro | undefined): Bloco[] =>
  parceiro?.campi.flatMap((campus) => blocosDoCampus(campus)) ?? [];

export const todosOsBlocos = (): readonly Bloco[] => parceiros.flatMap((parceiro) => blocosDoParceiro(parceiro));

// Campus e parceiro mostram a soma das vagas dos blocos que já têm análise da IA
export const ocupacaoDoCampus = (campus: Campus): Ocupacao => somarOcupacoes(blocosDoCampus(campus));

export const ocupacaoDoParceiro = (parceiro: Parceiro): Ocupacao => somarOcupacoes(blocosDoParceiro(parceiro));

// ===== Vínculo entre bloco e mapa do backend =====

function blocoPorId(campusId: string | undefined, blocoId: string | undefined) {
  return parceiros.flatMap((p) => p.campi).find((c) => c.id === campusId)?.blocos.find((b) => b.id === blocoId);
}

// Mapa (câmera) ligado ao bloco: é dele que vem a ocupação real da IA nos cartões
export function mapaDoBloco(campusId: string | undefined, blocoId: string | undefined) {
  return blocoPorId(campusId, blocoId)?.mapaId;
}

// Grava na cópia local o mapa do bloco, depois que o backend confirmou o vínculo
export function definirMapaDoBloco(campusId: string, blocoId: string, mapaId: string) {
  definir(
    parceiros.map((p) => ({
      ...p,
      campi: p.campi.map((c) =>
        c.id !== campusId ? c : { ...c, blocos: c.blocos.map((b) => (b.id === blocoId ? { ...b, mapaId } : b)) },
      ),
    })),
  );
}
