import { StyleSheet, Text } from 'react-native';

import { CaixaGradiente, type Cores } from '@/components/base/CaixaGradiente';
import { NOME_STATUS_CAMERA, type StatusCamera } from '@/dados/cameras';
import { cores, espaco, fontes, gradientes, ocupacao, raio, tipografia } from '@/theme';

// O Figma não tem um selo de status de câmera: reaproveita o badge de ocupação (mesmo formato e
// mesmas cores): verde = ao vivo, amarelo = conectando, vermelho = erro, neutro = parada.
const VISUAIS: Record<StatusCamera, { borda: Cores; fundo: Cores | string; texto: string }> = {
  RODANDO: ocupacao.livre,
  CONECTANDO: ocupacao.moderado,
  RECONECTANDO: ocupacao.moderado,
  ERRO: ocupacao.cheio,
  PARADA: { borda: gradientes.neutro.borda, fundo: cores.superficie, texto: cores.textoSuave },
};

type Props = { status: StatusCamera };

export function IndicadorStatusCamera({ status }: Props) {
  const visual = VISUAIS[status];
  const nome = NOME_STATUS_CAMERA[status];

  return (
    <CaixaGradiente
      borda={visual.borda}
      fundo={visual.fundo}
      raio={raio.pilula}
      espessura={1}
      estiloConteudo={styles.conteudo}
    >
      <Text style={[styles.texto, { color: visual.texto }]} accessibilityLabel={`Câmera: ${nome}`}>
        {nome}
      </Text>
    </CaixaGradiente>
  );
}

const styles = StyleSheet.create({
  conteudo: {
    alignItems: 'center',
    paddingHorizontal: espaco[2],
    paddingVertical: 6,
  },
  texto: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
  },
});
