import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { CampoSelecao } from '@/components/campos/CampoTexto';
import { GraficoBarras } from '@/components/graficos/GraficoBarras';
import { TelaParceiro } from '@/components/telas/TelaParceiro';
import { porcentagem, useLocaisParceiro, useParceiroLogado } from '@/dados/areaParceiro';
import { ocupacaoDoBloco, useOcupacaoAoVivo, useOcupacaoReal } from '@/dados/ocupacaoAoVivo';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import { cores, espaco, larguras, tipografia } from '@/theme';

// Análises da área do parceiro ("Dados" no Figma). No celular segue o Figma; no desktop o select vai ao
// lado do título e, a partir de 1024px, os gráficos ficam lado a lado.
export default function TelaDados() {
  const locais = useLocaisParceiro();
  const { parceiro } = useParceiroLogado();
  const telaPequena = useTelaPequena();
  const { width } = useWindowDimensions();
  const ladoALado = width >= larguras.lg;
  const [localId, setLocalId] = useState<string | null>(null);
  // Ocupação real dos blocos, atualizada enquanto a tela está aberta
  useOcupacaoAoVivo();
  useOcupacaoReal(locais.flatMap((l) => l.blocos));

  // Abre no primeiro local; se o escolhido for removido, volta para o primeiro
  const local = locais.find((l) => l.id === localId) ?? locais[0];

  const selecao = local && (
    <CampoSelecao
      opcoes={locais.map((l) => ({ rotulo: l.nome, valor: l.id }))}
      valor={local.id}
      onChange={setLocalId}
      placeholder="Local"
      style={!telaPequena && styles.selecaoDesktop}
    />
  );

  // Só os blocos ativos que já têm análise da IA entram no gráfico
  const blocosAtivos = (local?.blocos ?? []).filter((bloco) => bloco.ativo);
  const barras = blocosAtivos.flatMap((bloco) => {
    const atual = ocupacaoDoBloco(bloco);
    return atual.semDados ? [] : [{ rotulo: bloco.nome, valor: porcentagem(atual.vagasOcupadas, atual.vagasTotais) }];
  });

  const graficoHorario = (
    <View style={[styles.secaoHorario, ladoALado && styles.coluna]}>
      <Text style={styles.tituloSecao}>Ocupação por horário</Text>
      {/* O backend guarda só a última análise de cada mapa, sem histórico ao longo do dia */}
      <Text style={styles.vazio}>Sem histórico: o servidor ainda não guarda a ocupação ao longo do dia.</Text>
    </View>
  );

  const graficoBlocos = (
    <View style={[styles.secaoBlocos, ladoALado && styles.coluna]}>
      <Text style={styles.tituloSecao}>Ocupação por bloco (em tempo real)</Text>
      {barras.length > 0 ? (
        <GraficoBarras
          itens={barras}
          descricao={`Ocupação atual por bloco: ${barras.map((b) => `${b.rotulo} ${b.valor}%`).join(', ')}.`}
        />
      ) : (
        <Text style={styles.vazio}>
          {blocosAtivos.length === 0 ? 'Nenhum bloco ativo neste local.' : 'Aguardando a análise das câmeras dos blocos.'}
        </Text>
      )}
    </View>
  );

  return (
    <TelaParceiro
      secao="dados"
      tituloAba="Dados"
      titulo={parceiro?.nome ?? 'Dados'}
      subtitulo="Ocupação ao vivo dos blocos"
      acao={!telaPequena && selecao}
      espacoTitulo={ESPACO_TITULO_CELULAR}
    >
      {!local ? (
        <Text style={styles.vazio}>Nenhum local cadastrado ainda.</Text>
      ) : (
        <>
          {telaPequena && (
            <>
              <View style={celular.campo}>
                <Text style={styles.tituloSecao}>Local</Text>
                {selecao}
              </View>
              <View style={celular.divisor} />
            </>
          )}

          <View style={ladoALado ? styles.colunas : styles.pilha}>
            {graficoHorario}
            {graficoBlocos}
          </View>
        </>
      )}
    </TelaParceiro>
  );
}

const styles = StyleSheet.create({
  selecaoDesktop: {
    width: larguras.padrao
  },
  // Figma: 40px entre os gráficos
  pilha: {
    gap: espaco[10],
  },
  // Desktop largo: duas colunas iguais, alinhadas pelo topo (mesmo espaçamento do FormularioLocal)
  colunas: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: espaco[12],
  },
  // Só lado a lado: empilhadas, flex: 1 faria as duas dividirem a altura da tela
  coluna: {
    flex: 1,
  },
  // Figma: 10px do título até o gráfico de linha e 17px até o de barras
  secaoHorario: {
    gap: 10,
  },
  secaoBlocos: {
    gap: 17,
  },
  tituloSecao: {
    ...tipografia.h6,
    color: cores.primaria,
  },
  vazio: {
    ...tipografia.corpo,
    color: cores.textoSuave,
  },
});

// Valores do Figma ("Dados", 393px)
const ESPACO_TITULO_CELULAR = 32;
const ESPACO_DIVISOR_CELULAR = 42;

const celular = StyleSheet.create({
  campo: {
    gap: espaco[2],
  },
  divisor: {
    alignSelf: 'center',
    width: 150,
    height: 2,
    backgroundColor: cores.primaria,
    marginVertical: ESPACO_DIVISOR_CELULAR,
    
  },
});
