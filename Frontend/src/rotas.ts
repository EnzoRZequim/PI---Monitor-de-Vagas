
import { router, type Href } from 'expo-router';
import { Linking } from 'react-native';

import type { Parceiro } from '@/dados/parceiros';

const URL_PAINEL_IA =
  process.env.EXPO_PUBLIC_PAINEL_IA_URL ||
  'http://localhost:5173';

// Botões "Voltar": usa o histórico e, sem ele, vai para a rota
export function voltar(rota: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(rota);
}

export function rotaDoCampus(parceiroId: string, campusId: string): Href {
  return {
    pathname: '/parceiros/[parceiroId]/[campusId]',
    params: { parceiroId, campusId },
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
    params: { parceiroId, campusId, blocoId },
  };
}

// Edição de um local na área do parceiro
export function rotaDoLocalParceiro(localId: string): Href {
  return {
    pathname: '/area-parceiro/locais/[localId]',
    params: { localId },
  };
}

// Parceiro com um único campus pula a lista de locais
export function rotaDoParceiro(parceiro: Parceiro): Href {
  if (parceiro.campi.length === 1) {
    return rotaDoCampus(parceiro.id, parceiro.campi[0].id);
  }

  return {
    pathname: '/parceiros/[parceiroId]',
    params: { parceiroId: parceiro.id },
  };
}

// Abre o painel administrativo de inteligência artificial
export async function abrirPainelIA() {
  await Linking.openURL(URL_PAINEL_IA);
}
