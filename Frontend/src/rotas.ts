import { router, type Href } from 'expo-router';
import { Linking } from 'react-native';

import type { Parceiro } from '@/dados/parceiros';

const URL_PAINEL_IA =
  process.env.EXPO_PUBLIC_PAINEL_IA_URL ||
  'http://localhost:5173';

// Botões "Voltar": usa o histórico e,
// sem ele, vai para a rota informada.
export function voltar(rota: Href) {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(rota);
  }
}

// Estacionamento de um parceiro
export function rotaDoCampus(
  parceiroId: string,
  campusId: string
): Href {
  return {
    pathname: '/parceiros/[parceiroId]/[campusId]',
    params: {
      parceiroId,
      campusId,
    },
  };
}

// Mapa de vagas de um bloco
export function rotaDoBloco(
  parceiroId: string,
  campusId: string,
  blocoId: string
): Href {
  return {
    pathname: '/parceiros/[parceiroId]/[campusId]/[blocoId]',
    params: {
      parceiroId,
      campusId,
      blocoId,
    },
  };
}

// Edição de um local na área do parceiro
export function rotaDoLocalParceiro(
  localId: string
): Href {
  return {
    pathname: '/area-parceiro/locais/[localId]',
    params: {
      localId,
    },
  };
}

// Lista de locais do parceiro.
// Aparece sempre, mesmo com um único local.
export function rotaDoParceiro(
  parceiro: Parceiro
): Href {
  return {
    pathname: '/parceiros/[parceiroId]',
    params: {
      parceiroId: parceiro.id,
    },
  };
}

// Abre o painel administrativo de inteligência artificial
export async function abrirPainelIA() {
  await Linking.openURL(URL_PAINEL_IA);
}