import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { somarOcupacoes, type OcupacaoAtual } from '@/dados/ocupacaoAoVivo';

// Catálogo de parceiros, locais (campi) e blocos. O backend não guarda essa estrutura (só mapas e
// câmeras), então ela fica no app: a área do parceiro edita, as telas públicas leem, e tudo é gravado
// no próprio aparelho (no navegador, no localStorage). Os números vêm todos do backend: cada bloco
// aponta para um mapa (data/maps/<ID>.json) e mostra a ocupação que a IA mediu nele.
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

// Ponto de partida: Blocos A e B usam os mapas reais "Teste" e "Video" do backend
const CATALOGO_INICIAL: Parceiro[] = [
  {
    id: 'imt',
    nome: 'Instituto Mauá de Tecnologia',
    campi: [
      {
        id: 'sao-caetano',
        nome: 'IMT - São Caetano',
        endereco: 'Praça Mauá, 1',
        blocos: [
          { id: 'a', nome: 'Bloco A', vagasTotais: 0, mapaId: 'Teste', ativo: true },
          { id: 'b', nome: 'Bloco B', vagasTotais: 0, mapaId: 'Video', ativo: true },
        ],
      },
    ],
  },
];

// ===== Estado (com gravação no aparelho) =====

const CHAVE = 'vagas-maua:catalogo:v1';

let parceiros: Parceiro[] = CATALOGO_INICIAL;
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

// Confere o formato do que veio do armazenamento; qualquer coisa estranha é descartada
function catalogoValido(valor: unknown): valor is Parceiro[] {
  return (
    Array.isArray(valor) &&
    valor.every(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p?.nome === 'string' &&
        Array.isArray(p?.campi) &&
        p.campi.every(
          (c: Campus) =>
            typeof c?.id === 'string' &&
            typeof c?.nome === 'string' &&
            Array.isArray(c?.blocos) &&
            c.blocos.every((b: Bloco) => typeof b?.id === 'string' && typeof b?.nome === 'string' && typeof b?.vagasTotais === 'number'),
        ),
    )
  );
}

// Lê o catálogo gravado assim que o app abre. Sem armazenamento (ex.: navegação privada), segue com o inicial.
AsyncStorage.getItem(CHAVE)
  .then((texto) => {
    const salvo = texto ? JSON.parse(texto) : null;
    if (catalogoValido(salvo)) {
      parceiros = salvo;
      notificar();
    }
  })
  .catch(() => {});

function definir(novos: Parceiro[]) {
  parceiros = novos;
  notificar();
  AsyncStorage.setItem(CHAVE, JSON.stringify(novos)).catch(() => {});
}

// Re-renderiza a tela quando o catálogo muda (local, bloco ou vínculo com mapa)
export function useParceiros() {
  return useSyncExternalStore(inscrever, () => parceiros);
}

export const listarParceiros = () => parceiros;

export function buscarParceiro(parceiroId: string | undefined) {
  return parceiros.find((p) => p.id === parceiroId);
}

export function buscarCampus(parceiro: Parceiro | undefined, campusId: string | undefined) {
  return parceiro?.campi.find((c) => c.id === campusId);
}

// Troca os locais (campi) de um parceiro: usado pela área do parceiro ao salvar ou remover um local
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

// Liga o bloco ao mapa (ao cadastrar a câmera ou analisar uma foto a partir do ícone de mapa do bloco).
// A partir daí os cartões do bloco, do local e do parceiro mostram a ocupação desse mapa.
export function vincularMapaAoBloco(campusId: string | undefined, blocoId: string | undefined, mapaId: string) {
  const bloco = blocoPorId(campusId, blocoId);
  if (!bloco || bloco.mapaId === mapaId) return false;
  definir(
    parceiros.map((p) => ({
      ...p,
      campi: p.campi.map((c) =>
        c.id !== campusId ? c : { ...c, blocos: c.blocos.map((b) => (b.id === blocoId ? { ...b, mapaId } : b)) },
      ),
    })),
  );
  return true;
}
