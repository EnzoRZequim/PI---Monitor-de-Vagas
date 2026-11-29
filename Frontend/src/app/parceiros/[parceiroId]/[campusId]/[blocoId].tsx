import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { LocalNaoEncontrado } from '@/components/telas/LocalNaoEncontrado';
import { TelaMapa } from '@/components/telas/TelaMapa';
import { useCameras } from '@/dados/camerasAoVivo';
import { plantaDoMapa, type Planta } from '@/dados/mapaVagas';
import { useMapaDoBackend } from '@/dados/mapaReal';
import { SEM_CONEXAO, useOcupacaoDoMapa, useOcupacaoReal, useOcupacaoWebSocket } from '@/dados/ocupacaoAoVivo';
import { blocosDoCampus, buscarCampus, buscarParceiro, useParceiros, type Bloco, type Campus } from '@/dados/parceiros';
import { rotaDoCampus } from '@/rotas';

const PLANTA_VAZIA: Planta = { Largura: 101, Altura: 101, Vagas: [] };

export default function TelaBloco() {
  const { parceiroId, campusId, blocoId } = useLocalSearchParams<{
    parceiroId: string;
    campusId: string;
    blocoId: string;
  }>();
  // Relê o catálogo quando a área do parceiro muda um local ou bloco
  useParceiros();
  const parceiro = buscarParceiro(parceiroId);
  const campus = buscarCampus(parceiro, campusId);
  const bloco = blocosDoCampus(campus).find((b) => b.id === blocoId);

  if (!parceiro || !campus || !bloco) return <LocalNaoEncontrado />;

  return <MapaDoBloco parceiroId={parceiro.id} campus={campus} bloco={bloco} />;
}

// Separado da rota para os hooks só rodarem quando o bloco existe
function MapaDoBloco({ parceiroId, campus, bloco }: { parceiroId: string; campus: Campus; bloco: Bloco }) {
  useOcupacaoReal(blocosDoCampus(campus));
  // Câmera ligada no mapa do bloco: cada análise dela chega pelo WebSocket
  const { cameras } = useCameras();
  const camera = bloco.mapaId ? cameras?.find((c) => c.MapaID === bloco.mapaId && c.Ativa) : undefined;
  useOcupacaoWebSocket(bloco.mapaId, camera?.ID);
  const { ocupadas, semOcupacao } = useOcupacaoDoMapa(bloco.mapaId);

  // Planta com as vagas reais do mapa do backend. Sem mapa (ou sem servidor), a planta fica vazia e o
  // motivo aparece no lugar da legenda.
  const { mapa, falhou } = useMapaDoBackend(bloco.mapaId);
  const planta = useMemo(() => (mapa ? plantaDoMapa(mapa) : PLANTA_VAZIA), [mapa]);
  if (bloco.mapaId && !mapa && !falhou) return null;

  return (
    <TelaMapa
      titulo={bloco.nome}
      subtitulo={campus.nome}
      planta={planta}
      ocupadas={ocupadas}
      semOcupacao={falhou ? SEM_CONEXAO : semOcupacao}
      voltarPara={rotaDoCampus(parceiroId, campus.id)}
    />
  );
}
