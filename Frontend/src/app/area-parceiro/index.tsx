import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { CartaoDado } from '@/components/cartoes/CartaoDado';
import { CartaoDetalhes } from '@/components/cartoes/CartaoDetalhes';
import { IndicadorOcupacao } from '@/components/cartoes/IndicadorOcupacao';
import { LinkAcao } from '@/components/botoes/LinkAcao';
import { Botao } from '@/components/botoes/Botao';
import { SeletorParceiro } from '@/components/navegacao/SeletorParceiro';
import { TelaParceiro } from '@/components/telas/TelaParceiro';

import {
  ocupacaoDoLocal,
  porcentagem,
  resumoDosLocais,
  useLocaisParceiro,
  SEM_PARCEIRO_APROVADO,
  useParceiroLogado,
} from '@/dados/areaParceiro';

import { useCameras } from '@/dados/camerasAoVivo';

import {
  SEM_CONEXAO,
  useOcupacaoAoVivo,
  useOcupacaoReal,
} from '@/dados/ocupacaoAoVivo';

import { useTelaPequena } from '@/hooks/useTelaPequena';
import { abrirPainelIA, rotaDoLocalParceiro } from '@/rotas';
import { cores, espaco, tipografia } from '@/theme';

// Painel inicial da área do parceiro
export default function TelaPainelParceiro() {
  const locais = useLocaisParceiro();
  const { perfil, parceiro, carregando } = useParceiroLogado();
  const telaPequena = useTelaPequena();

  const [erroPainelIA, setErroPainelIA] = useState('');

  // Ocupação e câmeras reais do backend
  useOcupacaoAoVivo();
  useOcupacaoReal(locais.flatMap((local) => local.blocos));

  const { cameras } = useCameras();
  const resumo = resumoDosLocais(locais, cameras);
  const { ocupacao } = resumo;

  const semCameras =
    resumo.camerasAtivas === null ||
    resumo.camerasTotais === null;

  // Acesso ao painel administrativo externo
  async function acessarPainelIA() {
    setErroPainelIA('');

    try {
      await abrirPainelIA();
    } catch {
      setErroPainelIA(
        'Não foi possível abrir o painel de IA.'
      );
    }
  }

  // No desktop os quatro cartões dividem a linha;
  // no celular ficam dois por linha.
  const estiloDado = telaPequena
    ? undefined
    : styles.dado;

  // O administrador vê o nome do parceiro escolhido no seletor; o parceiro, uma saudação
  let titulo = 'Área do parceiro';
  if (parceiro) titulo = perfil === 'admin' ? parceiro.nome : `Olá, ${parceiro.nome}.`;

  let semLocais = 'Nenhum local cadastrado ainda.';
  if (carregando) semLocais = 'Carregando...';
  else if (!parceiro) {
    semLocais = perfil === 'admin'
      ? SEM_PARCEIRO_APROVADO
      : 'Não encontramos o seu cadastro de parceiro. Fale com o administrador.';
  }

  const divisor = telaPequena && (
    <View style={celular.divisor} />
  );

  return (
    <TelaParceiro
      secao="inicio"
      tituloAba="Área do parceiro"
      titulo={titulo}
      subtitulo={`${resumo.locaisAtivos} estacionamento(s) ativo(s)`}
      espacoTitulo={ESPACO_SECOES_CELULAR}
    >
      <SeletorParceiro />

      {divisor}

      <View style={[styles.dados, telaPequena && celular.dados]}>
        <CartaoDado
          titulo="Vagas Monitoradas"
          valor={String(resumo.vagasMonitoradas)}
          legenda={`${resumo.blocosAtivos} blocos`}
          style={estiloDado}
        />

        <CartaoDado
          titulo="Ocupação média"
          valor={
            ocupacao.semDados
              ? '—'
              : `${porcentagem(
                  ocupacao.vagasOcupadas,
                  ocupacao.vagasTotais
                )}%`
          }
          legenda={
            ocupacao.semDados ??
            (telaPequena
              ? undefined
              : `${ocupacao.vagasOcupadas} vagas ocupadas`)
          }
          style={estiloDado}
        />

        <CartaoDado
          titulo="Câmeras ativas"
          valor={
            semCameras
              ? '—'
              : `${resumo.camerasAtivas}/${resumo.camerasTotais}`
          }
          legenda={
            semCameras
              ? SEM_CONEXAO
              : `${porcentagem(
                  resumo.camerasAtivas ?? 0,
                  resumo.camerasTotais ?? 0
                )}% ao vivo`
          }
          style={estiloDado}
          onPress={() =>
            router.push('/area-parceiro/mapas?aba=cameras')
          }
        />

        <CartaoDado
          titulo="Locais Registrados"
          valor={String(locais.length)}
          style={estiloDado}
        />
      </View>

      {divisor}

      {Platform.OS === 'web' && (
        <View style={styles.painelIA}>
          <Text style={styles.tituloSecao}>
            Gerenciamento por IA
          </Text>

          <Text style={styles.descricaoIA}>
            Configure mapas e monitore a ocupação das vagas
            com inteligência artificial.
          </Text>

          <View style={styles.botaoIA}>
            <Botao
              titulo="Acessar painel de IA"
              onPress={acessarPainelIA}
            />
          </View>

          {erroPainelIA ? (
            <Text
              accessibilityRole="alert"
              style={styles.erroIA}
            >
              {erroPainelIA}
            </Text>
          ) : null}
        </View>
      )}

      <View style={[styles.secao, telaPequena && celular.secao]}>
        <Text style={styles.tituloSecao}>
          Seus locais
        </Text>

        {parceiro ? (
          <LinkAcao
            titulo="Adicionar local"
            onPress={() =>
              router.push('/area-parceiro/locais/novo')
            }
          />
        ) : perfil === 'admin' && !carregando ? (
          <LinkAcao titulo="Ver solicitações" onPress={() => router.push('/admin/solicitacoes')} />
        ) : null}
      </View>

      {locais.length > 0 ? (
        <View style={styles.grade}>
          {locais.map((local) => {
            const {
              vagasOcupadas,
              vagasTotais,
              semDados,
            } = ocupacaoDoLocal(local);

            const blocos = local.blocos.filter(
              (bloco) => bloco.ativo
            ).length;

            return (
              <View
                key={local.id}
                style={[
                  styles.celula,
                  !telaPequena && styles.celulaDesktop,
                ]}
              >
                <CartaoDetalhes
                  titulo={local.nome}
                  detalhes={[
                    `${blocos} ${blocos === 1 ? 'Bloco' : 'Blocos'}`,
                    semDados
                      ? `${vagasTotais} Vagas`
                      : `${vagasTotais - vagasOcupadas}/${vagasTotais} Vagas livres`,
                  ]}
                  onPress={() =>
                    router.push(
                      rotaDoLocalParceiro(local.id)
                    )
                  }
                >
                  <IndicadorOcupacao
                    ocupadas={vagasOcupadas}
                    total={vagasTotais}
                    porcentagemLivre
                    semDados={semDados}
                  />
                </CartaoDetalhes>
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={styles.vazio}>
          {semLocais}
        </Text>
      )}
    </TelaParceiro>
  );
}

const styles = StyleSheet.create({
  dados: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: espaco[6],
    marginBottom: espaco[12],
  },

  dado: {
    flex: 1,
    minWidth: 180,
  },

  secao: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: espaco[4],
    marginBottom: espaco[6],
  },

  tituloSecao: {
    ...tipografia.h5,
    color: cores.primaria,
  },

  grade: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    margin: -espaco[2],
  },

  celula: {
    width: '100%',
    padding: espaco[2],
  },

  celulaDesktop: {
    width: '50%',
  },

  vazio: {
    ...tipografia.corpo,
    color: cores.textoSuave,
  },

  painelIA: {
    backgroundColor: cores.fundo,
    borderWidth: 1,
    borderColor: cores.primaria,
    borderRadius: 15,
    padding: espaco[6],
    gap: espaco[3],
    marginBottom: espaco[12],
  },

  descricaoIA: {
    ...tipografia.corpo,
    color: cores.textoSuave,
  },

  botaoIA: {
    alignSelf: 'flex-start',
    marginTop: espaco[2],
  },

  erroIA: {
    ...tipografia.pequeno,
    color: cores.perigo,
  },
});

// Valores do Figma ("Dashboard", 393px)
const ESPACO_SECOES_CELULAR = 40;

const celular = StyleSheet.create({
  divisor: {
    alignSelf: 'center',
    width: 150,
    height: 2,
    backgroundColor: cores.primaria,
    marginBottom: ESPACO_SECOES_CELULAR,
  },

  dados: {
    justifyContent: 'center',
    marginBottom: ESPACO_SECOES_CELULAR,
  },

  secao: {
    marginBottom: 22,
  },
});