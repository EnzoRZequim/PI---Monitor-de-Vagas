import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { CaixaGradiente } from '@/components/base/CaixaGradiente';
import { DialogoConfirmacao } from '@/components/base/DialogoConfirmacao';
import { BotaoIcone } from '@/components/botoes/BotaoIcone';
import { CampoSelecao, CampoTexto } from '@/components/campos/CampoTexto';
import { Interruptor } from '@/components/campos/Interruptor';
import { IndicadorStatusCamera } from '@/components/cartoes/IndicadorStatusCamera';
import type { ResumoMapaDoBackend } from '@/dados/api';
import {
  mapaDoBlocoDoLocal,
  mapasDeOutrosBlocos,
  useLocaisParceiro,
  vincularMapaAoBlocoDoLocal,
} from '@/dados/areaParceiro';
import {
  atualizarCamera,
  AVISO_ARQUIVO_DE_VIDEO,
  AVISO_MAPA_EM_USO,
  cameraDoMesmoMapa,
  criarCamera,
  descreverErroDaCamera,
  ehArquivoDeVideo,
  INTERVALO_MAXIMO,
  INTERVALO_MINIMO,
  INTERVALO_PADRAO,
  iniciarCamera,
  pararCamera,
  reiniciarCamera,
  removerCamera,
  type CameraComStatus,
} from '@/dados/cameras';
import { useCameras } from '@/dados/camerasAoVivo';
import { criarComIdLivre } from '@/dados/identificadores';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import { cores, espaco, fontes, gradientes, larguras, raio, tipografia } from '@/theme';

const FORMATO_URL = /^(https?|rtsp):\/\/\S+$/i;

type Formulario = {
  nome: string;
  mapaId: string | null;
  url: string;
  intervalo: string;
  usarMascara: boolean;
  otimizarMovimento: boolean;
  // Só no cadastro: já liga a câmera ao salvar
  iniciar: boolean;
};

const FORMULARIO_VAZIO: Formulario = {
  nome: '',
  mapaId: null,
  url: '',
  intervalo: String(INTERVALO_PADRAO),
  usarMascara: true,
  // Desligado: com foto fixa ou cena parada, ligado nunca dispara a análise
  otimizarMovimento: false,
  iniciar: true,
};

function textoDoErro(erro: unknown) {
  return erro instanceof Error ? erro.message : 'Ocorreu um erro inesperado.';
}

const horaDaAnalise = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('pt-BR') : null);

// Bloco que abriu esta tela (ícone de mapa do bloco). Com ele, a aba mostra só as câmeras do bloco.
export type BlocoDaTela = { localId: string; blocoId: string; nome: string };

type Props = {
  mapas: ResumoMapaDoBackend[];
  bloco?: BlocoDaTela;
};

// Aba "Câmeras": câmeras cadastradas no backend (URL de vídeo ou stream RTSP). O backend as mantém
// rodando em segundo plano e religa as ativas quando reinicia; aqui se cadastra, liga, desliga e remove.
export function PainelCameras({ mapas, bloco }: Props) {
  const telaPequena = useTelaPequena();
  const { cameras, erro: erroServidor, recarregar } = useCameras();
  // Todas as câmeras do backend servem para a trava de mapa e os IDs; `lista` é só o que a tela mostra
  const todas = cameras ?? [];
  useLocaisParceiro();

  // Com um bloco de origem, vale o mapa dele: só as câmeras desse mapa aparecem, e o mapa do cadastro é ele
  // (ou, se o bloco ainda não tem mapa, um dos mapas que nenhum outro bloco usa)
  const mapaDoBloco = bloco ? mapaDoBlocoDoLocal(bloco.localId, bloco.blocoId) : undefined;
  const mapasEmUso = bloco ? mapasDeOutrosBlocos(bloco.localId, bloco.blocoId) : new Set<string>();
  const mapasDisponiveis = bloco ? mapas.filter((mapa) => !mapasEmUso.has(mapa.ID)) : mapas;
  // Bloco ainda sem mapa: mostra as câmeras de mapas livres, para ligar o bloco a uma que já existe
  const escolhendo = bloco !== undefined && mapaDoBloco === undefined;
  let lista = todas;
  if (bloco) {
    lista = escolhendo
      ? todas.filter((camera) => !mapasEmUso.has(camera.MapaID))
      : todas.filter((camera) => camera.MapaID === mapaDoBloco);
  }

  const [formulario, setFormulario] = useState<Formulario>(FORMULARIO_VAZIO);
  const [editando, setEditando] = useState<CameraComStatus | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [removendo, setRemovendo] = useState<CameraComStatus | null>(null);

  const nomeDoMapa = (id: string) => mapas.find((mapa) => mapa.ID === id)?.Nome ?? id;
  const alterar = (campos: Partial<Formulario>) => setFormulario((atual) => ({ ...atual, ...campos }));
  // Bloco que já tem mapa: o mapa da câmera é o dele e não se escolhe
  const mapaEscolhido = mapaDoBloco ?? formulario.mapaId;

  function limparFormulario() {
    setFormulario(FORMULARIO_VAZIO);
    setEditando(null);
  }

  function editar(camera: CameraComStatus) {
    setEditando(camera);
    setFormulario({
      nome: camera.Nome,
      mapaId: camera.MapaID,
      url: camera.URL,
      intervalo: String(camera.IntervaloSegundos),
      usarMascara: camera.UsarMascara,
      otimizarMovimento: camera.OtimizarMovimento,
      iniciar: false,
    });
    setErro('');
    setMensagem('');
  }

  // Devolve o que está errado no formulário, ou null se pode salvar
  function validar(): string | null {
    if (!formulario.nome.trim()) return 'Informe o nome da câmera.';
    if (!mapaEscolhido) return 'Selecione o mapa que esta câmera filma.';
    if (!FORMATO_URL.test(formulario.url.trim())) return 'Informe a URL do vídeo, começando com http://, https:// ou rtsp://.';
    const segundos = Number(formulario.intervalo);
    if (!Number.isInteger(segundos) || segundos < INTERVALO_MINIMO || segundos > INTERVALO_MAXIMO) {
      return `O intervalo deve ser um número inteiro de ${INTERVALO_MINIMO} a ${INTERVALO_MAXIMO} segundos.`;
    }
    const vaiFicarAtiva = editando ? editando.Ativa : formulario.iniciar;
    const outra = vaiFicarAtiva ? cameraDoMesmoMapa(todas, mapaEscolhido, editando?.ID) : undefined;
    if (outra) return `${AVISO_MAPA_EM_USO} (${outra.Nome})`;
    return null;
  }

  async function salvar() {
    if (ocupado) return;
    const problema = validar();
    if (problema) {
      setErro(problema);
      setMensagem('');
      return;
    }

    const dados = {
      Nome: formulario.nome.trim(),
      MapaID: mapaEscolhido as string,
      URL: formulario.url.trim(),
      IntervaloSegundos: Number(formulario.intervalo),
      UsarMascara: formulario.usarMascara,
      OtimizarMovimento: formulario.otimizarMovimento,
    };

    setOcupado(true);
    setErro('');
    setMensagem('');
    try {
      if (editando) {
        await atualizarCamera(editando.ID, dados);
        // A mudança de URL, mapa ou opções só vale depois de reconectar
        if (editando.Ativa) await reiniciarCamera(editando.ID);
        setMensagem(`Câmera "${dados.Nome}" atualizada.`);
      } else {
        await criarComIdLivre(
          dados.Nome,
          todas.map((camera) => camera.ID),
          (ID) => criarCamera({ ID, ...dados, Ativa: formulario.iniciar }),
          'camera-',
        );
        setMensagem(`Câmera "${dados.Nome}" cadastrada${formulario.iniciar ? ' e ligada' : ''}.`);
        // Bloco sem mapa: passa a usar o mapa desta câmera (e a receber a ocupação dela)
        if (bloco && !mapaDoBloco) {
          await vincularMapaAoBlocoDoLocal(bloco.localId, bloco.blocoId, dados.MapaID).catch((falha: unknown) =>
            setErro(`O ${bloco.nome} não foi ligado ao mapa da câmera: ${textoDoErro(falha)}`),
          );
        }
      }
      limparFormulario();
      await recarregar();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  // Executa uma ação sobre a câmera e atualiza a lista
  async function executar(acao: () => Promise<unknown>, sucesso: string) {
    if (ocupado) return;
    setOcupado(true);
    setErro('');
    setMensagem('');
    try {
      await acao();
      setMensagem(sucesso);
      await recarregar();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  // Ligar (ou reiniciar uma câmera parada) ocupa o mapa: só uma câmera por mapa
  function ligar(camera: CameraComStatus, acao: (id: string) => Promise<unknown>, sucesso: string) {
    const outra = camera.Ativa ? undefined : cameraDoMesmoMapa(todas, camera.MapaID, camera.ID);
    if (outra) {
      setMensagem('');
      setErro(`${AVISO_MAPA_EM_USO} (${outra.Nome})`);
      return;
    }
    void executar(() => acao(camera.ID), sucesso);
  }

  function aoRemover() {
    const camera = removendo;
    setRemovendo(null);
    if (!camera) return;
    if (editando?.ID === camera.ID) limparFormulario();
    void executar(() => removerCamera(camera.ID), `Câmera "${camera.Nome}" removida.`);
  }

  let areaLista;
  if (cameras === null && erroServidor === '') {
    areaLista = <ActivityIndicator color={cores.primaria} />;
  } else if (lista.length === 0) {
    areaLista = (
      <Text style={styles.vazio}>
        {bloco
          ? `O ${bloco.nome} ainda não tem câmera. Cadastre uma no formulário.`
          : 'Nenhuma câmera cadastrada. Cadastre a primeira no formulário.'}
      </Text>
    );
  } else {
    areaLista = lista.map((camera) => {
      const analise = horaDaAnalise(camera.UltimaAnalise);
      const queda = camera.UltimoErro && camera.Status !== 'RODANDO' ? descreverErroDaCamera(camera.UltimoErro) : null;
      const dicaDeArquivo = ehArquivoDeVideo(camera.URL) && (camera.Status === 'RECONECTANDO' || camera.Status === 'ERRO');
      return (
        <CaixaGradiente
          key={camera.ID}
          borda={gradientes.neutro.borda}
          fundo={cores.superficie}
          raio={raio.cartao}
          style={styles.cartao}
          estiloConteudo={styles.cartaoConteudo}
        >
          <View style={styles.cabecalho}>
            <Text style={styles.nome} numberOfLines={1}>
              {camera.Nome}
            </Text>
            <IndicadorStatusCamera status={camera.Status} />
          </View>

          <View style={styles.detalhes}>
            <Text style={styles.detalhe}>Mapa: {nomeDoMapa(camera.MapaID)}</Text>
            <Text style={styles.detalhe} numberOfLines={1}>
              {camera.URL}
            </Text>
            <Text style={styles.detalhe}>
              Análise a cada {camera.IntervaloSegundos}s{analise ? ` · última às ${analise}` : ''}
            </Text>
            {queda ? <Text style={queda.grave ? styles.erroCamera : styles.avisoCamera}>{queda.texto}</Text> : null}
            {dicaDeArquivo ? <Text style={styles.avisoCamera}>{AVISO_ARQUIVO_DE_VIDEO}</Text> : null}
          </View>

          <View style={styles.acoes}>
            {camera.Ativa ? (
              <BotaoIcone titulo="Parar" icone="square" onPress={() => void executar(() => pararCamera(camera.ID), `Câmera "${camera.Nome}" parada.`)} />
            ) : (
              <BotaoIcone titulo="Iniciar" icone="play" onPress={() => ligar(camera, iniciarCamera, `Câmera "${camera.Nome}" iniciada.`)} />
            )}
            <BotaoIcone tipo="secundario" titulo="Reiniciar" icone="refresh-cw" onPress={() => ligar(camera, reiniciarCamera, `Câmera "${camera.Nome}" reiniciada.`)} />
            <BotaoIcone tipo="secundario" titulo="Editar" icone="edit-2" onPress={() => editar(camera)} />
            <BotaoIcone tipo="secundario" titulo="Remover" icone="trash-2" onPress={() => setRemovendo(camera)} />
            {escolhendo && bloco && (
              <BotaoIcone
                titulo={`Usar no ${bloco.nome}`}
                icone="link"
                onPress={async () => {
                  setErro('');
                  setMensagem('');
                  try {
                    await vincularMapaAoBlocoDoLocal(bloco.localId, bloco.blocoId, camera.MapaID);
                    setMensagem(`${bloco.nome} ligado à câmera "${camera.Nome}".`);
                  } catch (falha) {
                    setErro(textoDoErro(falha));
                  }
                }}
              />
            )}
          </View>
        </CaixaGradiente>
      );
    });
  }

  return (
    <View style={[styles.corpo, telaPequena && celular.corpo]}>
      <View style={[styles.painel, telaPequena && celular.painel]}>
        <Text style={styles.titulo}>{editando ? 'Editar câmera' : 'Nova câmera'}</Text>

        <View style={styles.campo}>
          <Text style={styles.rotulo}>Nome</Text>
          <CampoTexto
            value={formulario.nome}
            onChangeText={(nome) => alterar({ nome })}
            placeholder="Nome (ex.: Câmera Norte)"
            accessibilityLabel="Nome da câmera"
          />
        </View>

        <View style={styles.campo}>
          <Text style={styles.rotulo}>Mapa</Text>
          {mapaDoBloco ? (
            <Text style={styles.textoOpcao}>{nomeDoMapa(mapaDoBloco)}</Text>
          ) : (
            <CampoSelecao
              opcoes={mapasDisponiveis.map((mapa) => ({ rotulo: `${mapa.Nome} (${mapa.QuantidadeVagas} vagas)`, valor: mapa.ID }))}
              valor={formulario.mapaId}
              onChange={(mapaId) => alterar({ mapaId })}
              placeholder={mapasDisponiveis.length ? 'Selecione um mapa' : 'Nenhum mapa livre: crie um no Editor de mapas'}
              style={styles.selecao}
            />
          )}
        </View>

        <View style={styles.campo}>
          <Text style={styles.rotulo}>URL do vídeo</Text>
          <CampoTexto
            value={formulario.url}
            onChangeText={(url) => alterar({ url })}
            placeholder="rtsp://… ou http://…"
            accessibilityLabel="URL do vídeo"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
        </View>

        <View style={styles.campo}>
          <Text style={styles.rotulo}>Intervalo entre análises (s)</Text>
          <CampoTexto
            value={formulario.intervalo}
            onChangeText={(intervalo) => alterar({ intervalo: intervalo.replace(/\D/g, '') })}
            placeholder={String(INTERVALO_PADRAO)}
            accessibilityLabel="Intervalo entre análises em segundos"
            keyboardType="number-pad"
          />
        </View>

        <View style={styles.opcao}>
          <Text style={styles.textoOpcao}>Usar máscara das vagas</Text>
          <Interruptor ativo={formulario.usarMascara} onChange={(usarMascara) => alterar({ usarMascara })} rotulo="Usar máscara das vagas" />
        </View>
        <View style={styles.opcao}>
          <Text style={styles.textoOpcao}>Otimizar por movimento</Text>
          <Interruptor
            ativo={formulario.otimizarMovimento}
            onChange={(otimizarMovimento) => alterar({ otimizarMovimento })}
            rotulo="Otimizar por movimento"
          />
        </View>
        {formulario.otimizarMovimento && (
          <Text style={styles.dica}>
            Só analisa quando algo se mexe na imagem. Com foto fixa ou estacionamento parado, a câmera fica sem análise: deixe
            desligado.
          </Text>
        )}
        {!editando && (
          <View style={styles.opcao}>
            <Text style={styles.textoOpcao}>Ligar ao cadastrar</Text>
            <Interruptor ativo={formulario.iniciar} onChange={(iniciar) => alterar({ iniciar })} rotulo="Ligar ao cadastrar" />
          </View>
        )}

        <View style={styles.acoes}>
          <BotaoIcone
            titulo={ocupado ? 'Salvando...' : editando ? 'Salvar' : 'Cadastrar'}
            icone={editando ? 'save' : 'plus'}
            onPress={() => void salvar()}
          />
          {editando && <BotaoIcone tipo="secundario" titulo="Cancelar" icone="x" onPress={limparFormulario} />}
        </View>

        {erro !== '' && (
          <Text style={styles.erro} accessibilityRole="alert">
            {erro}
          </Text>
        )}
        {mensagem !== '' && <Text style={styles.mensagem}>{mensagem}</Text>}
      </View>

      <View style={styles.lista}>
        <Text style={styles.tituloLista}>
          {escolhendo ? `Câmeras disponíveis para o ${bloco?.nome}` : bloco ? `Câmeras do ${bloco.nome}` : 'Todas as câmeras'}
        </Text>
        {erroServidor !== '' && (
          <Text style={styles.erro} accessibilityRole="alert">
            {erroServidor}
          </Text>
        )}
        {areaLista}
      </View>

      <DialogoConfirmacao
        visivel={removendo !== null}
        titulo="Remover câmera?"
        mensagem={`"${removendo?.Nome ?? ''}" será parada e removida do servidor.`}
        acao="Remover"
        onConfirmar={aoRemover}
        onCancelar={() => setRemovendo(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  corpo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: espaco[8],
  },
  painel: {
    width: larguras.padrao,
    gap: espaco[5],
    // A lista aberta do CampoSelecao fica por cima das câmeras ao lado
    zIndex: 1,
  },
  titulo: {
    ...tipografia.h5,
    color: cores.texto,
  },
  campo: {
    gap: espaco[3],
  },
  rotulo: {
    ...tipografia.h6,
    color: cores.primaria,
  },
  selecao: {
    alignSelf: 'stretch',
  },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: espaco[4],
  },
  textoOpcao: {
    ...tipografia.corpo,
    color: cores.texto,
    flexShrink: 1,
  },
  acoes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: espaco[3],
  },
  erro: {
    ...tipografia.corpo,
    fontFamily: fontes.inter.medio,
    color: cores.perigo,
  },
  mensagem: {
    ...tipografia.corpo,
    color: cores.primaria,
  },
  lista: {
    flex: 1,
    alignSelf: 'stretch',
    gap: espaco[4],
  },
  tituloLista: {
    ...tipografia.h5,
    color: cores.texto,
  },
  cartao: {
    alignSelf: 'stretch',
  },
  cartaoConteudo: {
    padding: espaco[4],
    gap: espaco[4],
  },
  cabecalho: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: espaco[3],
  },
  nome: {
    ...tipografia.h6,
    color: cores.texto,
    flexShrink: 1,
  },
  detalhes: {
    gap: espaco[1],
  },
  detalhe: {
    ...tipografia.pequeno,
    color: cores.textoSecundario,
  },
  erroCamera: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
    color: cores.perigo,
  },
  // Queda esperada (o vídeo acabou, a câmera vai reconectar): sem vermelho, para não parecer defeito
  dica: {
    ...tipografia.pequeno,
    color: cores.textoSuave,
  },
  avisoCamera: {
    ...tipografia.pequeno,
    color: cores.textoSuave,
  },
  vazio: {
    ...tipografia.corpo,
    color: cores.textoSuave,
    textAlign: 'center',
    paddingVertical: espaco[16],
  },
});

const celular = StyleSheet.create({
  corpo: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  painel: {
    width: 'auto',
  },
});
